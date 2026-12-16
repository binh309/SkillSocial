from __future__ import annotations

import json
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

from pydantic import ValidationError

from app.adapters.report_renderer import write_job_artifacts
from app.models.schemas import (
    ALLOWED_METADATA_KEYS,
    ArtifactsInfo,
    DeviationUnit,
    H36M_17_JOINTS,
    JobResponse,
    JobStage,
    JobStatus,
    JobType,
    ModelInfo,
    NormalizationInfo,
    Pose3DArtifact,
    PoseFrame,
    PoseJoint,
    PoseType,
    SourceView,
)

LEGACY_SKELETON_ALIASES: dict[str, str] = {
    "h36m17": "h36m_17",
    "h36m_17": "h36m_17",
}

LEGACY_JOINT_NAME_ALIASES: dict[str, str] = {
    "hip": "pelvis",
}

LEGACY_UNIT_ALIASES: dict[str, str] = {
    "°": DeviationUnit.DEG.value,
    "deg": DeviationUnit.DEG.value,
    "ms": DeviationUnit.MS.value,
    "norm": DeviationUnit.NORM.value,
}


class UnsupportedArtifactError(ValueError):
    """Raised when a legacy artifact cannot be safely normalized without fabricating data."""


@dataclass
class RegenerationResult:
    job_id: str
    status: str  # "ok" | "unsupported"
    normalizations: list[str] = field(default_factory=list)
    reason: Optional[str] = None
    output_dir: Optional[Path] = None


def _normalize_legacy_pose3d(raw: dict[str, Any]) -> tuple[Pose3DArtifact, list[str]]:
    notes: list[str] = []

    raw_skeleton = raw.get("skeleton")
    if not isinstance(raw_skeleton, str) or raw_skeleton not in LEGACY_SKELETON_ALIASES:
        raise UnsupportedArtifactError(f"Unsupported pose skeleton: {raw_skeleton!r}")
    skeleton = LEGACY_SKELETON_ALIASES[raw_skeleton]
    if raw_skeleton != skeleton:
        notes.append(f"skeleton:{raw_skeleton}->{skeleton}")

    fps = raw.get("fps")
    if not isinstance(fps, (int, float)) or isinstance(fps, bool) or fps <= 0:
        raise UnsupportedArtifactError(f"Invalid or missing pose fps: {fps!r}")
    fps_val = float(fps)

    raw_frames = raw.get("frames")
    if not isinstance(raw_frames, list) or len(raw_frames) == 0:
        raise UnsupportedArtifactError("Pose artifact contains zero frames.")

    raw_joint_names = raw.get("joints")
    if isinstance(raw_joint_names, list):
        if len(raw_joint_names) != len(H36M_17_JOINTS):
            raise UnsupportedArtifactError(
                f"Expected {len(H36M_17_JOINTS)} joints in legacy pose, got {len(raw_joint_names)}."
            )
        mapped_names = tuple(
            LEGACY_JOINT_NAME_ALIASES.get(str(name), str(name)) for name in raw_joint_names
        )
        if mapped_names != H36M_17_JOINTS:
            raise UnsupportedArtifactError(
                f"Legacy joint order does not match canonical H36M-17: {mapped_names!r}"
            )
        if tuple(str(n) for n in raw_joint_names) != H36M_17_JOINTS:
            notes.append("joint[0]:hip->pelvis")
    else:
        mapped_names = H36M_17_JOINTS

    frames: list[PoseFrame] = []
    converted_legacy_frames = False
    for expected_idx, item in enumerate(raw_frames):
        if not isinstance(item, dict):
            raise UnsupportedArtifactError(f"Frame {expected_idx} is not an object.")

        if "joints" in item and isinstance(item["joints"], list):
            index = item.get("index", item.get("frameIndex"))
            time_ms = item.get("timeMs", item.get("timestampMs"))
            if not isinstance(index, int) or isinstance(index, bool) or index < 0:
                raise UnsupportedArtifactError(f"Frame {expected_idx} has invalid index: {index!r}")
            if not isinstance(time_ms, int) or isinstance(time_ms, bool) or time_ms < 0:
                raise UnsupportedArtifactError(f"Frame {expected_idx} has invalid timeMs: {time_ms!r}")
            joints_out: list[PoseJoint] = []
            for j_idx, j_raw in enumerate(item["joints"]):
                if not isinstance(j_raw, dict):
                    raise UnsupportedArtifactError(
                        f"Frame {expected_idx} joint {j_idx} is not an object."
                    )
                j_name = LEGACY_JOINT_NAME_ALIASES.get(str(j_raw.get("name", "")), str(j_raw.get("name", "")))
                joints_out.append(
                    PoseJoint(
                        name=j_name,
                        x=float(j_raw["x"]),
                        y=float(j_raw["y"]),
                        z=float(j_raw["z"]),
                        confidence=float(j_raw["confidence"]),
                    )
                )
            frames.append(PoseFrame(index=index, timeMs=time_ms, joints=joints_out))
        elif "keypoints" in item and isinstance(item["keypoints"], list):
            converted_legacy_frames = True
            index = item.get("frameIndex", item.get("index"))
            time_ms = item.get("timestampMs", item.get("timeMs"))
            if not isinstance(index, int) or isinstance(index, bool) or index < 0:
                raise UnsupportedArtifactError(f"Legacy frame {expected_idx} missing valid frameIndex.")
            if not isinstance(time_ms, int) or isinstance(time_ms, bool) or time_ms < 0:
                raise UnsupportedArtifactError(f"Legacy frame {expected_idx} missing valid timestampMs.")
            keypoints = item["keypoints"]
            if len(keypoints) != len(H36M_17_JOINTS):
                raise UnsupportedArtifactError(
                    f"Legacy frame {expected_idx} has {len(keypoints)} keypoints; expected 17."
                )
            joints_out = []
            for j_idx, kp in enumerate(keypoints):
                if not isinstance(kp, (list, tuple)) or len(kp) != 4:
                    raise UnsupportedArtifactError(
                        f"Legacy frame {expected_idx} keypoint {j_idx} must be [x, y, z, conf]."
                    )
                x, y, z, conf = kp
                joints_out.append(
                    PoseJoint(
                        name=mapped_names[j_idx],
                        x=float(x),
                        y=float(y),
                        z=float(z),
                        confidence=float(conf),
                    )
                )
            frames.append(PoseFrame(index=index, timeMs=time_ms, joints=joints_out))
        else:
            raise UnsupportedArtifactError(
                f"Frame {expected_idx} missing both canonical 'joints' and legacy 'keypoints'."
            )

    if converted_legacy_frames:
        notes.append("frames:legacy_keypoints->canonical_joints")

    raw_duration = raw.get("durationMs")
    if isinstance(raw_duration, int) and not isinstance(raw_duration, bool) and raw_duration >= 0:
        duration_ms = raw_duration
    else:
        duration_ms = int(round((len(frames) / fps_val) * 1000.0))
        notes.append(f"durationMs:derived({duration_ms})")

    raw_model_info = raw.get("modelInfo")
    if isinstance(raw_model_info, dict) and raw_model_info.get("pose2d") and raw_model_info.get("pose3d"):
        model_info = ModelInfo(
            pose2d=str(raw_model_info["pose2d"]),
            pose3d=str(raw_model_info["pose3d"]),
        )
    else:
        model_info = ModelInfo(pose2d="seed-legacy", pose3d="seed-legacy")
        notes.append("modelInfo:defaulted(seed-legacy)")

    raw_pose_type = raw.get("poseType", PoseType.POSE_3D.value)
    try:
        pose_type = PoseType(raw_pose_type)
    except ValueError as exc:
        raise UnsupportedArtifactError(f"Unsupported poseType: {raw_pose_type!r}") from exc

    raw_source_view = raw.get("sourceView", SourceView.UNKNOWN.value)
    try:
        source_view = SourceView(raw_source_view)
    except ValueError as exc:
        raise UnsupportedArtifactError(f"Unsupported sourceView: {raw_source_view!r}") from exc

    raw_norm = raw.get("normalization")
    normalization = (
        NormalizationInfo.model_validate(raw_norm)
        if isinstance(raw_norm, dict)
        else NormalizationInfo()
    )

    try:
        artifact = Pose3DArtifact(
            schemaVersion=str(raw.get("schemaVersion", "1.0")),
            skeleton=skeleton,
            poseType=pose_type,
            sourceView=source_view,
            coordinateSystem=str(raw.get("coordinateSystem", "root_relative_right_handed")),
            units=str(raw.get("units", "normalized")),
            normalization=normalization,
            modelInfo=model_info,
            fps=fps_val,
            durationMs=duration_ms,
            frames=frames,
            views=None,
        )
    except ValidationError as exc:
        raise UnsupportedArtifactError(f"Normalized pose failed schema validation: {exc}") from exc

    return artifact, notes


def normalize_pose3d_payload(raw: Any) -> tuple[Pose3DArtifact, list[str]]:
    """
    Validate a canonical Pose3DArtifact or safely normalize a known legacy seed pose.
    Never fabricates joint coordinates or frames.
    """
    if not isinstance(raw, dict):
        raise UnsupportedArtifactError("Pose payload must be a JSON object.")

    try:
        artifact = Pose3DArtifact.model_validate(raw)
        if artifact.skeleton == "h36m_17" and len(artifact.frames) > 0:
            return artifact, []
    except ValidationError:
        pass

    return _normalize_legacy_pose3d(raw)


def _sanitize_metadata(raw_metadata: Any) -> dict[str, str]:
    if not isinstance(raw_metadata, dict):
        return {}
    sanitized: dict[str, str] = {}
    for key in ALLOWED_METADATA_KEYS:
        value = raw_metadata.get(key)
        if value is not None:
            sanitized[key] = str(value).strip()[:200]
    return sanitized


def normalize_job_result_payload(
    raw: Any,
    *,
    default_job_id: Optional[str] = None,
) -> tuple[JobResponse, dict[str, str], dict[str, Any], list[str]]:
    """
    Validate a canonical JobResponse result payload or safely normalize a known legacy
    seed result payload without fabricating scores, feedback, timings, or timestamps.
    """
    if not isinstance(raw, dict):
        raise UnsupportedArtifactError("Result payload must be a JSON object.")

    notes: list[str] = []

    job_id = raw.get("jobId") or default_job_id
    if not isinstance(job_id, str) or not job_id.strip():
        raise UnsupportedArtifactError("Result payload is missing jobId.")
    job_id = job_id.strip()

    raw_job_type = raw.get("jobType")
    try:
        job_type = JobType(raw_job_type)
    except ValueError as exc:
        raise UnsupportedArtifactError(f"Unsupported or missing jobType: {raw_job_type!r}") from exc

    raw_status = raw.get("status")
    try:
        status = JobStatus(raw_status)
    except ValueError as exc:
        raise UnsupportedArtifactError(f"Unsupported or missing status: {raw_status!r}") from exc

    if status != JobStatus.COMPLETED:
        raise UnsupportedArtifactError(
            f"Only completed jobs can be regenerated; found status='{status.value}'."
        )

    raw_stage = raw.get("stage")
    if raw_stage is None:
        stage = JobStage.COMPLETED
        notes.append("stage:defaulted(completed)")
    else:
        try:
            stage = JobStage(raw_stage)
        except ValueError as exc:
            raise UnsupportedArtifactError(f"Unsupported stage: {raw_stage!r}") from exc

    raw_progress = raw.get("progress")
    if raw_progress is None:
        progress = 100
        notes.append("progress:defaulted(100)")
    elif isinstance(raw_progress, int) and not isinstance(raw_progress, bool) and 0 <= raw_progress <= 100:
        progress = raw_progress
    else:
        raise UnsupportedArtifactError(f"Invalid progress value: {raw_progress!r}")

    created_at = raw.get("createdAt")
    if not isinstance(created_at, str) or not created_at.strip():
        legacy_generated = raw.get("generatedAt")
        if isinstance(legacy_generated, str) and legacy_generated.strip():
            created_at = legacy_generated.strip()
            notes.append("createdAt:mapped_from(generatedAt)")
        else:
            raise UnsupportedArtifactError("Result payload is missing createdAt/generatedAt.")
    else:
        created_at = created_at.strip()

    started_at = raw.get("startedAt")
    if started_at is not None and not isinstance(started_at, str):
        raise UnsupportedArtifactError(f"Invalid startedAt: {started_at!r}")

    completed_at = raw.get("completedAt")
    if completed_at is None:
        completed_at = created_at
        notes.append("completedAt:mapped_from(createdAt)")
    elif not isinstance(completed_at, str):
        raise UnsupportedArtifactError(f"Invalid completedAt: {completed_at!r}")

    raw_score = raw.get("score")
    if job_type == JobType.REFERENCE:
        if raw_score is not None:
            notes.append(f"reference.score:{raw_score}->null")
        score: Optional[float] = None
    else:
        if raw_score is None:
            score = None
        elif isinstance(raw_score, (int, float)) and not isinstance(raw_score, bool):
            score = float(raw_score)
        else:
            raise UnsupportedArtifactError(f"Invalid grading score: {raw_score!r}")

    raw_mistakes = raw.get("mistakes")
    if raw_mistakes is None:
        raw_mistakes = []
    if not isinstance(raw_mistakes, list):
        raise UnsupportedArtifactError("mistakes must be a list.")

    normalized_mistakes: list[dict[str, Any]] = []
    unit_normalized = False
    for idx, mistake in enumerate(raw_mistakes):
        if not isinstance(mistake, dict):
            raise UnsupportedArtifactError(f"Mistake {idx} is not an object.")
        copied = dict(mistake)
        raw_unit = copied.get("unit")
        if isinstance(raw_unit, str) and raw_unit in LEGACY_UNIT_ALIASES:
            mapped_unit = LEGACY_UNIT_ALIASES[raw_unit]
            if mapped_unit != raw_unit:
                unit_normalized = True
            copied["unit"] = mapped_unit
        else:
            raise UnsupportedArtifactError(
                f"Mistake {idx} has unsupported deviation unit: {raw_unit!r}"
            )
        normalized_mistakes.append(copied)

    if unit_normalized:
        notes.append("mistakes.unit:°->deg")

    raw_timeline = raw.get("timeline")
    if raw_timeline is None:
        raw_timeline = []
    if not isinstance(raw_timeline, list):
        raise UnsupportedArtifactError("timeline must be a list.")

    raw_artifacts = raw.get("artifacts")
    if isinstance(raw_artifacts, dict) and raw_artifacts.get("pose3dUrl"):
        artifacts = ArtifactsInfo.model_validate(raw_artifacts)
    else:
        artifacts = ArtifactsInfo(
            pose3dUrl=f"/it4788/ai-artifacts/jobs/{job_id}/pose3d.json",
            reportHtmlUrl=f"/it4788/ai-artifacts/jobs/{job_id}/report.html",
            reportZipUrl=f"/it4788/ai-artifacts/jobs/{job_id}/report.zip",
        )
        notes.append("artifacts:canonical_urls")

    try:
        job = JobResponse.model_validate(
            {
                "jobId": job_id,
                "jobType": job_type.value,
                "status": status.value,
                "stage": stage.value,
                "progress": progress,
                "score": score,
                "summaryComment": raw.get("summaryComment"),
                "mistakes": normalized_mistakes,
                "timeline": raw_timeline,
                "artifacts": artifacts.model_dump(mode="json"),
                "error": raw.get("error"),
                "createdAt": created_at,
                "startedAt": started_at,
                "completedAt": completed_at,
            }
        )
    except ValidationError as exc:
        raise UnsupportedArtifactError(f"Normalized result failed JobResponse validation: {exc}") from exc

    metadata = _sanitize_metadata(raw.get("metadata"))
    raw_scoring_cfg = raw.get("scoringConfig")
    scoring_config = raw_scoring_cfg if isinstance(raw_scoring_cfg, dict) else {}

    return job, metadata, scoring_config, notes


def _load_stored_result_json(source_dir: Path) -> dict[str, Any]:
    standalone = source_dir / "result.json"
    if standalone.is_file():
        return json.loads(standalone.read_text(encoding="utf-8"))

    zip_path = source_dir / "report.zip"
    if zip_path.is_file():
        with zipfile.ZipFile(zip_path, mode="r") as zf:
            if "result.json" in zf.namelist():
                return json.loads(zf.read("result.json").decode("utf-8"))

    raise UnsupportedArtifactError(
        f"No result.json found in '{source_dir}' or inside '{zip_path.name}'."
    )


def regenerate_artifact_dir(
    source_dir: Path,
    output_dir: Path,
    *,
    allow_in_place: bool = False,
) -> RegenerationResult:
    """
    Safely normalize a single stored artifact directory and regenerate canonical
    pose3d.json, report.html, and report.zip via the shared report renderer without
    rerunning AI inference. Refuses overwriting source_dir unless allow_in_place=True.
    """
    src = source_dir.resolve()
    dst = output_dir.resolve()
    job_id = src.name

    if not allow_in_place and src == dst:
        raise ValueError("Refusing to overwrite source artifact directory; pass a separate output_dir.")

    pose_path = src / "pose3d.json"
    if not pose_path.is_file():
        return RegenerationResult(
            job_id=job_id,
            status="unsupported",
            reason="Missing pose3d.json",
        )

    try:
        raw_pose = json.loads(pose_path.read_text(encoding="utf-8"))
        pose3d, pose_notes = normalize_pose3d_payload(raw_pose)

        raw_result = _load_stored_result_json(src)
        job, metadata, scoring_config, result_notes = normalize_job_result_payload(
            raw_result,
            default_job_id=job_id,
        )
    except (json.JSONDecodeError, zipfile.BadZipFile, UnicodeDecodeError, UnsupportedArtifactError) as exc:
        return RegenerationResult(
            job_id=job_id,
            status="unsupported",
            reason=str(exc),
        )

    write_job_artifacts(
        artifact_dir=dst,
        job=job,
        metadata=metadata,
        pose3d=pose3d,
        scoring_config=scoring_config,
        generate_report=True,
    )
    return RegenerationResult(
        job_id=job.jobId,
        status="ok",
        normalizations=[*pose_notes, *result_notes],
        output_dir=dst,
    )


def regenerate_artifacts_batch(
    source_root: Path,
    preview_root: Path,
    *,
    allow_in_place: bool = False,
) -> list[RegenerationResult]:
    """
    Normalize and regenerate all job artifact subdirectories under source_root into
    preview_root/<jobId>/ without touching originals.
    """
    src_root = source_root.resolve()
    dst_root = preview_root.resolve()
    if not allow_in_place and src_root == dst_root:
        raise ValueError("Refusing to overwrite source root directory; pass a separate preview_root.")

    results: list[RegenerationResult] = []
    if not src_root.is_dir():
        return results

    for child in sorted(src_root.iterdir()):
        if not child.is_dir():
            continue
        results.append(
            regenerate_artifact_dir(
                child,
                dst_root / child.name,
                allow_in_place=allow_in_place,
            )
        )
    return results
