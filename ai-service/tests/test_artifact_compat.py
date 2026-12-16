from __future__ import annotations

import json
import subprocess
import zipfile
from pathlib import Path

import httpx
import pytest

from app.adapters.artifact_compat import (
    UnsupportedArtifactError,
    normalize_job_result_payload,
    normalize_pose3d_payload,
    regenerate_artifact_dir,
    regenerate_artifacts_batch,
)
from app.adapters.canonical_pose import (
    arrays_to_pose3d_artifact,
    synthesize_standing_motion_h36m,
)
from app.adapters.scoring import grade_poses
from app.adapters.video_io import download_reference_pose
from app.config import ScoringDefaults
from app.models.schemas import (
    DeviationUnit,
    H36M_17_JOINTS,
    JobResponse,
    JobStage,
    JobStatus,
    JobType,
    ModelInfo,
    Pose3DArtifact,
    PoseType,
    SourceView,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
SEED_ARTIFACTS_JS = REPO_ROOT / "backend" / "prisma" / "seed-artifacts.js"


def _legacy_seed_pose_dict() -> dict:
    return {
        "schemaVersion": "1.0",
        "skeleton": "h36m17",
        "poseType": "3d",
        "fps": 15,
        "frameCount": 2,
        "joints": [
            "hip",
            "right_hip",
            "right_knee",
            "right_ankle",
            "left_hip",
            "left_knee",
            "left_ankle",
            "spine",
            "thorax",
            "neck",
            "head",
            "left_shoulder",
            "left_elbow",
            "left_wrist",
            "right_shoulder",
            "right_elbow",
            "right_wrist",
        ],
        "frames": [
            {"frameIndex": 0, "timestampMs": 0, "keypoints": [[0, 0, 0, 0.98]] * 17},
            {"frameIndex": 1, "timestampMs": 67, "keypoints": [[0.01, 0.02, 0, 0.97]] * 17},
        ],
    }


def _legacy_seed_result_dict(job_id: str = "seed-job-1", job_type: str = "grading") -> dict:
    return {
        "jobId": job_id,
        "jobType": job_type,
        "status": "completed",
        "score": 95.4 if job_type == "grading" else 100,
        "summaryComment": "Score: 95.4/100. Excellent alignment and graceful arm-wave timing.",
        "mistakes": (
            [
                {
                    "code": "MINOR_WRIST_LAG",
                    "joint": "left_wrist",
                    "startMs": 4200,
                    "endMs": 5100,
                    "severity": "low",
                    "deviation": 7.4,
                    "unit": "°",
                    "message": "Slight wrist extension delay at 4.2s–5.1s (7.4° off reference).",
                }
            ]
            if job_type == "grading"
            else []
        ),
        "timeline": (
            [
                {"timeMs": 1000, "score": 97.9, "worstJoint": None},
                {"timeMs": 3000, "score": 95.4, "worstJoint": "left_wrist"},
                {"timeMs": 5000, "score": 93.4, "worstJoint": "left_wrist"},
            ]
            if job_type == "grading"
            else []
        ),
        "generatedAt": "2026-12-14T12:00:00.000Z",
    }


def test_canonical_seed_pose_and_result_builders_validate_against_authoritative_schemas() -> None:
    script = (
        f"const m = require({json.dumps(str(SEED_ARTIFACTS_JS))});"
        "const pose = m.buildCanonicalSeedPose3d({ sourceView: 'fused', fps: 15 });"
        "const refRes = m.buildCanonicalSeedResult('job-ref-1', {"
        "  jobType: 'reference', score: null, summaryComment: 'Ref ready.',"
        "  mistakes: [], timeline: [], createdAt: '2026-12-14T12:00:00.000Z',"
        "  metadata: { postId: 'p1', courseId: 'c1', exerciseTitle: 'Swan Lake', authorName: 'Ms. Minh Anh' }"
        "});"
        "const gradeRes = m.buildCanonicalSeedResult('job-grade-1', {"
        "  jobType: 'grading', score: 84.0, summaryComment: 'Solid bounce.',"
        "  mistakes: [{ code: 'ELBOW_ANGLE_DRIFT', joint: 'right_elbow', startMs: 3100, endMs: 4600,"
        "    severity: 'medium', deviation: 18.5, unit: 'deg', message: 'Elbow dropped.' }],"
        "  timeline: [{ timeMs: 1000, score: 86.5, worstJoint: null }],"
        "  createdAt: '2026-12-14T12:00:00.000Z',"
        "  metadata: { postId: 'p2', courseId: 'c1', exerciseId: 'p1', exerciseTitle: 'Groove', authorName: 'Khoi' }"
        "});"
        "console.log(JSON.stringify({ pose, refRes, gradeRes }));"
    )
    proc = subprocess.run(["node", "-e", script], capture_output=True, text=True, check=True)
    data = json.loads(proc.stdout)

    pose = Pose3DArtifact.model_validate(data["pose"])
    assert pose.skeleton == "h36m_17"
    assert pose.poseType == PoseType.POSE_3D
    assert pose.sourceView == SourceView.FUSED
    assert pose.durationMs == 133
    assert tuple(j.name for j in pose.frames[0].joints) == H36M_17_JOINTS
    assert pose.frames[0].joints[0].name == "pelvis"

    ref_job = JobResponse.model_validate(data["refRes"])
    assert ref_job.jobType == JobType.REFERENCE
    assert ref_job.status == JobStatus.COMPLETED
    assert ref_job.stage == JobStage.COMPLETED
    assert ref_job.progress == 100
    assert ref_job.score is None

    grade_job = JobResponse.model_validate(data["gradeRes"])
    assert grade_job.jobType == JobType.GRADING
    assert grade_job.score == 84.0
    assert grade_job.mistakes[0].unit == DeviationUnit.DEG
    assert grade_job.artifacts is not None
    assert grade_job.artifacts.reportHtmlUrl == "/it4788/ai-artifacts/jobs/job-grade-1/report.html"


def test_legacy_pose_and_result_normalization_preserves_exact_values() -> None:
    pose, pose_notes = normalize_pose3d_payload(_legacy_seed_pose_dict())
    assert pose.skeleton == "h36m_17"
    assert pose.durationMs == 133
    assert pose.modelInfo.pose2d == "seed-legacy"
    assert len(pose.frames) == 2
    assert pose.frames[0].index == 0
    assert pose.frames[0].timeMs == 0
    assert pose.frames[0].joints[0].name == "pelvis"
    assert pose.frames[0].joints[0].confidence == 0.98
    assert pose.frames[1].index == 1
    assert pose.frames[1].timeMs == 67
    assert pose.frames[1].joints[5].x == 0.01
    assert pose.frames[1].joints[5].y == 0.02
    assert pose.frames[1].joints[5].z == 0.0
    assert pose.frames[1].joints[5].confidence == 0.97
    assert "skeleton:h36m17->h36m_17" in pose_notes
    assert "joint[0]:hip->pelvis" in pose_notes

    job, _meta, _cfg, res_notes = normalize_job_result_payload(_legacy_seed_result_dict("job-abc", "grading"))
    assert job.jobId == "job-abc"
    assert job.score == 95.4
    assert job.summaryComment == "Score: 95.4/100. Excellent alignment and graceful arm-wave timing."
    assert len(job.mistakes) == 1
    assert job.mistakes[0].code == "MINOR_WRIST_LAG"
    assert job.mistakes[0].joint == "left_wrist"
    assert job.mistakes[0].startMs == 4200
    assert job.mistakes[0].endMs == 5100
    assert job.mistakes[0].deviation == 7.4
    assert job.mistakes[0].unit == DeviationUnit.DEG
    assert [t.timeMs for t in job.timeline] == [1000, 3000, 5000]
    assert [t.score for t in job.timeline] == [97.9, 95.4, 93.4]
    assert job.createdAt == "2026-12-14T12:00:00.000Z"
    assert "mistakes.unit:°->deg" in res_notes

    ref_job, _, _, ref_notes = normalize_job_result_payload(_legacy_seed_result_dict("job-ref", "reference"))
    assert ref_job.score is None
    assert "reference.score:100->null" in ref_notes


@pytest.mark.parametrize(
    "bad_pose",
    [
        {"skeleton": "coco17", "fps": 15, "frames": [{"frameIndex": 0, "timestampMs": 0, "keypoints": [[0, 0, 0, 1]] * 17}]},
        {"skeleton": "h36m17", "fps": 15, "frames": []},
        {"skeleton": "h36m17", "fps": 0, "frames": [{"frameIndex": 0, "timestampMs": 0, "keypoints": [[0, 0, 0, 1]] * 17}]},
        {"skeleton": "h36m17", "fps": 15, "frames": [{"frameIndex": 0, "timestampMs": 0, "keypoints": [[0, 0, 0, 1]] * 10}]},
    ],
)
def test_unsupported_pose_records_are_rejected_without_fabrication(bad_pose: dict) -> None:
    with pytest.raises(UnsupportedArtifactError):
        normalize_pose3d_payload(bad_pose)


@pytest.mark.parametrize(
    "bad_result",
    [
        {"jobId": "j1", "jobType": "grading", "status": "completed"},  # missing createdAt/generatedAt
        {"jobId": "j2", "jobType": "grading", "status": "failed", "createdAt": "2026-12-14T12:00:00Z"},
        {
            "jobId": "j3",
            "jobType": "grading",
            "status": "completed",
            "score": 70.0,
            "createdAt": "2026-12-14T12:00:00Z",
            "mistakes": [
                {
                    "code": "X",
                    "joint": "left_elbow",
                    "startMs": 0,
                    "endMs": 500,
                    "severity": "low",
                    "deviation": 10.0,
                    "unit": "radians",
                    "message": "bad unit",
                }
            ],
        },
    ],
)
def test_unsupported_result_records_are_rejected_without_fabrication(bad_result: dict) -> None:
    with pytest.raises(UnsupportedArtifactError):
        normalize_job_result_payload(bad_result)


def test_regenerate_artifact_dir_previews_separately_and_preserves_originals(tmp_path: Path) -> None:
    src_root = tmp_path / "originals"
    preview_root = tmp_path / "preview"

    good_dir = src_root / "job-legacy-95"
    good_dir.mkdir(parents=True)
    orig_pose = json.dumps(_legacy_seed_pose_dict(), indent=2)
    orig_result = json.dumps(_legacy_seed_result_dict("job-legacy-95", "grading"), indent=2)
    orig_html = "<html><body>OLD SEED HTML</body></html>"
    (good_dir / "pose3d.json").write_text(orig_pose, encoding="utf-8")
    (good_dir / "report.html").write_text(orig_html, encoding="utf-8")
    with zipfile.ZipFile(good_dir / "report.zip", "w") as zf:
        zf.writestr("report.html", orig_html)
        zf.writestr("result.json", orig_result)
        zf.writestr("pose3d.json", orig_pose)

    bad_dir = src_root / "job-corrupt"
    bad_dir.mkdir(parents=True)
    (bad_dir / "pose3d.json").write_text(json.dumps({"skeleton": "unknown", "frames": []}), encoding="utf-8")

    # Safety guard: refuses overwriting source directory by default
    with pytest.raises(ValueError, match="Refusing to overwrite"):
        regenerate_artifact_dir(good_dir, good_dir)

    batch = regenerate_artifacts_batch(src_root, preview_root)
    by_id = {r.job_id: r for r in batch}
    assert by_id["job-legacy-95"].status == "ok"
    assert by_id["job-corrupt"].status == "unsupported"
    assert by_id["job-corrupt"].reason

    # Originals remain untouched
    assert (good_dir / "report.html").read_text(encoding="utf-8") == orig_html
    assert (good_dir / "pose3d.json").read_text(encoding="utf-8") == orig_pose

    # Preview contains canonical pose3d.json, shared-renderer HTML, and canonical ZIP
    out_dir = preview_root / "job-legacy-95"
    regen_pose = Pose3DArtifact.model_validate_json((out_dir / "pose3d.json").read_text(encoding="utf-8"))
    assert regen_pose.skeleton == "h36m_17"

    regen_html = (out_dir / "report.html").read_text(encoding="utf-8")
    assert "SkillSocial" in regen_html
    assert "95.4" in regen_html
    assert "Score Timeline" in regen_html

    with zipfile.ZipFile(out_dir / "report.zip", "r") as zf:
        assert set(zf.namelist()) == {"report.html", "result.json", "pose3d.json"}
        regen_result = JobResponse.model_validate_json(zf.read("result.json").decode("utf-8"))
        assert regen_result.score == 95.4
        assert regen_result.mistakes[0].unit == DeviationUnit.DEG


def test_normalized_and_canonical_seed_reference_pose_passes_real_ai_validation() -> None:
    ref_pose, _ = normalize_pose3d_payload(_legacy_seed_pose_dict())
    ref_json = ref_pose.model_dump_json().encode("utf-8")

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=ref_json, headers={"Content-Type": "application/json"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        downloaded = download_reference_pose("http://127.0.0.1:3000/it4788/ai-artifacts/ref/pose3d.json", client=client)

    assert downloaded.skeleton == "h36m_17"
    assert downloaded.poseType == PoseType.POSE_3D

    coords, confs = synthesize_standing_motion_h36m(num_frames=30, fps=15.0)
    student_pose = arrays_to_pose3d_artifact(
        coords_3d=coords,
        confidences=confs,
        fps=15.0,
        pose_type=PoseType.POSE_3D,
        source_view=SourceView.LEFT,
        model_info=ModelInfo(pose2d="yolo11s-pose.pt", pose3d="tcpformer"),
    )
    grading = grade_poses(
        student_pose=student_pose,
        reference_pose=downloaded,
        scoring=ScoringDefaults(),
    )
    assert 0.0 <= grading.score <= 100.0
    assert len(grading.timeline) > 0
