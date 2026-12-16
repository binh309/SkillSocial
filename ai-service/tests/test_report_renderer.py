from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

from app.adapters.canonical_pose import arrays_to_pose3d_artifact, synthesize_standing_motion_h36m
from app.adapters.report_renderer import render_self_contained_html
from app.models.schemas import (
    DeviationUnit,
    JobResponse,
    JobStage,
    JobStatus,
    JobType,
    MistakeItem,
    ModelInfo,
    PoseType,
    Severity,
    SourceView,
    TimelinePoint,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
SEED_ARTIFACTS_JS = REPO_ROOT / "backend" / "prisma" / "seed-artifacts.js"


def _sample_pose():
    coords, confs = synthesize_standing_motion_h36m(num_frames=15, fps=15.0)
    return arrays_to_pose3d_artifact(
        coords_3d=coords,
        confidences=confs,
        fps=15.0,
        pose_type=PoseType.POSE_3D,
        source_view=SourceView.LEFT,
        model_info=ModelInfo(pose2d="yolo11s-pose.pt", pose3d="tcpformer"),
    )


def test_grading_report_applies_skillsocial_design_overview_timeline_mistakes_and_collapsed_details() -> None:
    pose = _sample_pose()
    job = JobResponse(
        jobId="job_test_889",
        jobType=JobType.GRADING,
        status=JobStatus.COMPLETED,
        stage=JobStage.COMPLETED,
        progress=100,
        score=88.9,
        summaryComment="Score: 88.9/100. Strong posture with two timing deviations.",
        mistakes=[
            MistakeItem(
                code="ELBOW_LAG",
                joint="left_elbow",
                startMs=1000,
                endMs=2200,
                severity=Severity.HIGH,
                deviation=24.5,
                unit=DeviationUnit.DEG,
                message="Left elbow lagged behind beat.",
            ),
            MistakeItem(
                code="HIP_TILT",
                joint="right_hip",
                startMs=3000,
                endMs=4000,
                severity=Severity.MEDIUM,
                deviation=14.0,
                unit=DeviationUnit.DEG,
                message="Right hip tilted slightly.",
            ),
        ],
        timeline=[
            TimelinePoint(timeMs=1000, score=86.0, worstJoint="left_elbow"),
            TimelinePoint(timeMs=2000, score=91.5, worstJoint=None),
            TimelinePoint(timeMs=4000, score=89.0, worstJoint="right_hip"),
        ],
        createdAt="2026-12-14T10:36:00Z",
        completedAt="2026-12-14T10:36:13Z",
    )

    html = render_self_contained_html(
        job=job,
        metadata={
            "exerciseTitle": "Swan Lake <script>alert(1)</script>",
            "authorName": "Demo Student <img src=x>",
            "postId": "post-1",
            "courseId": "course-1",
            "exerciseId": "ex-1",
        },
        pose3d=pose,
        scoring_config={"dtwBand": 0.35},
    )

    # 1. Design system & self-contained offline HTML
    assert "--primary: #6255df" in html
    assert "--bg: #f6f7fa" in html
    assert "Inter, system-ui, sans-serif" in html
    assert "<link" not in html.lower()
    assert "<script" not in html.lower()

    # 2. Performance overview + mistake/severity counts + XSS escaping
    assert "SkillSocial" in html
    assert '<strong>88.9</strong><span class="score-denom">/ 100</span>' in html
    assert "Performance summary" in html
    assert "Mistakes: 2" in html
    assert "High: 1" in html
    assert "Medium: 1" in html
    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html
    assert "Demo Student &lt;img src=x&gt;" in html
    assert 'datetime="2026-12-14T10:36:13Z"' in html

    # 3. Timeline & mistake windows
    assert "Score Timeline" in html
    assert "Time: 1s | Score: 86/100" in html
    assert "window-high" in html
    assert "window-medium" in html

    # 4. Detected mistakes with human-readable joints & preserved values
    assert "Left elbow" in html
    assert "Right hip" in html
    assert "1.00s &ndash; 2.20s" in html
    assert "24.5 deg" in html
    assert "Left elbow lagged behind beat." in html

    # 5. Collapsed technical details
    assert '<details class="card technical-details">' in html
    assert "<summary>Technical Details</summary>" in html
    assert "<summary>Scoring configuration (JSON)</summary>" in html
    assert "job_test_889" in html
    assert "&quot;dtwBand&quot;: 0.35" in html


def test_reference_report_omits_grading_score_and_handles_missing_data_gracefully() -> None:
    pose = _sample_pose()
    ref_job = JobResponse(
        jobId="job_ref_1",
        jobType=JobType.REFERENCE,
        status=JobStatus.COMPLETED,
        stage=JobStage.COMPLETED,
        progress=100,
        score=100.0,  # Even if unexpectedly present, reference must NOT render a grading score
        summaryComment=None,
        mistakes=[],
        timeline=[],
        createdAt="2026-12-14T12:00:00Z",
        completedAt=None,
    )

    html = render_self_contained_html(
        job=ref_job,
        metadata={},
        pose3d=pose,
        scoring_config={},
    )

    assert "Reference Analysis" in html
    assert "Reference processing summary" in html
    assert "Reference processing summary is unavailable." in html
    assert "Overall score" not in html
    assert '<div class="score-badge">' not in html
    assert "Mistakes:" not in html
    assert "Score Timeline" not in html
    assert "Detected Mistakes" not in html
    assert "Author: <strong>" not in html
    assert '<span class="muted">Author:</span> <code>N/A</code>' in html


def test_seed_artifacts_js_fails_loudly_when_python_renderer_is_unavailable(tmp_path: Path) -> None:
    script = (
        f"const m = require({json.dumps(str(SEED_ARTIFACTS_JS))});"
        f"m.writeCanonicalSeedArtifacts({json.dumps(str(tmp_path))}, 'job-no-py', {{"
        "  jobType: 'grading', score: 80, summaryComment: 'ok',"
        "  createdAt: '2026-12-14T12:00:00.000Z'"
        "}, null, { pythonExe: null });"
    )
    proc = subprocess.run(["node", "-e", script], capture_output=True, text=True)
    assert proc.returncode != 0
    assert "Shared Python report_renderer is required" in proc.stderr
    assert not (tmp_path / "job-no-py" / "report.html").exists()
