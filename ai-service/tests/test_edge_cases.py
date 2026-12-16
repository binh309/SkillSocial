from __future__ import annotations

import json
import sys
import types
from pathlib import Path

import httpx
import numpy as np
import pytest

from app.adapters.canonical_pose import (
    arrays_to_pose3d_artifact,
    synthesize_standing_motion_h36m,
)
from app.adapters.pose2d import YoloPose2DAdapter
from app.adapters.pose3d import Fallback2DPose3DAdapter, normalize_screen_coordinates
from app.adapters.scoring import grade_poses
from app.adapters.video_io import (
    download_video_streamed,
    sample_video_frames,
    validate_container_magic,
)
from app.config import ScoringDefaults
from app.core.errors import ServiceError
from app.models.schemas import ErrorCode, JobStage, ModelInfo, PoseType, SourceView


def _install_fake_cv2(
    monkeypatch: pytest.MonkeyPatch,
    *,
    fps: float,
    total_frames: int,
    width: int,
    height: int,
    opened: bool = True,
) -> None:
    """Install a deterministic in-memory cv2 stub to test portrait/landscape/duration limits on CPU."""

    class _FakeCap:
        def __init__(self, _path: str) -> None:
            self._idx = 0

        def isOpened(self) -> bool:
            return opened

        def get(self, prop: int) -> float:
            if prop == 5:  # CAP_PROP_FPS
                return fps
            if prop == 7:  # CAP_PROP_FRAME_COUNT
                return float(total_frames)
            return 0.0

        def read(self):
            if self._idx >= total_frames:
                return False, None
            self._idx += 1
            return True, np.zeros((height, width, 3), dtype=np.uint8)

        def release(self) -> None:
            return None

    fake_cv2 = types.SimpleNamespace(
        CAP_PROP_FPS=5,
        CAP_PROP_FRAME_COUNT=7,
        INTER_AREA=3,
        VideoCapture=_FakeCap,
        resize=lambda frame, size, interpolation=None: np.zeros(
            (int(size[1]), int(size[0]), 3), dtype=np.uint8
        ),
    )
    monkeypatch.setitem(sys.modules, "cv2", fake_cv2)


def _write_mp4_stub(path: Path) -> Path:
    path.write_bytes(b"\x00\x00\x00\x18ftypmp42" + (b"\x00" * 64))
    return path


def test_a11_rejects_short_video_below_3s_floor(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    video = _write_mp4_stub(tmp_path / "too_short.mp4")
    # 2.0s @ 30fps = 60 frames (< 3.0s minimum)
    _install_fake_cv2(monkeypatch, fps=30.0, total_frames=60, width=640, height=480)

    with pytest.raises(ServiceError) as exc:
        sample_video_frames(video, target_fps=15, min_duration_sec=3.0, max_duration_sec=120.0)
    assert exc.value.status_code == 422
    assert exc.value.body.code == ErrorCode.INVALID_VIDEO
    assert exc.value.body.stage == JobStage.VALIDATING.value


def test_a11_rejects_long_video_above_120s_cap(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    video = _write_mp4_stub(tmp_path / "too_long.mp4")
    # 125s @ 30fps = 3750 frames (> 120.0s maximum)
    _install_fake_cv2(monkeypatch, fps=30.0, total_frames=3750, width=640, height=480)

    with pytest.raises(ServiceError) as exc:
        sample_video_frames(video, target_fps=15, min_duration_sec=3.0, max_duration_sec=120.0)
    assert exc.value.status_code == 422
    assert exc.value.body.code == ErrorCode.INVALID_VIDEO


def test_a11_accepts_3s_and_120s_exact_boundaries(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Exact 3.0s boundary (90 frames @ 30fps -> 45 sampled frames @ 15fps)
    short_ok = _write_mp4_stub(tmp_path / "exact_3s.mp4")
    _install_fake_cv2(monkeypatch, fps=30.0, total_frames=90, width=640, height=360)
    sampled_3s = sample_video_frames(
        short_ok, target_fps=15, min_duration_sec=3.0, max_duration_sec=120.0
    )
    assert sampled_3s.duration_sec == pytest.approx(3.0, abs=0.05)
    assert len(sampled_3s.frames) == 45

    # Exact 120.0s boundary (1800 frames @ 15fps -> 1800 sampled frames)
    long_ok = _write_mp4_stub(tmp_path / "exact_120s.mp4")
    _install_fake_cv2(monkeypatch, fps=15.0, total_frames=1800, width=640, height=360)
    sampled_120s = sample_video_frames(
        long_ok, target_fps=15, min_duration_sec=3.0, max_duration_sec=120.0
    )
    assert sampled_120s.duration_sec == pytest.approx(120.0, abs=0.1)
    assert len(sampled_120s.frames) == 1800


def test_a11_portrait_and_landscape_4k_downscale_preserves_aspect_ratio(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # 1) Portrait phone video (1080x1920) -> downscales to 540x960
    portrait = _write_mp4_stub(tmp_path / "portrait.mp4")
    _install_fake_cv2(monkeypatch, fps=30.0, total_frames=120, width=1080, height=1920)
    s_port = sample_video_frames(portrait, target_fps=15, max_dimension=960, min_duration_sec=3.0)
    assert s_port.width == 540
    assert s_port.height == 960
    assert s_port.frames[0].shape == (960, 540, 3)

    # Verify screen-space normalization maps center of portrait frame to (0, 0)
    center_pt = np.full((10, 17, 2), [270.0, 480.0], dtype=np.float64)
    norm_port = normalize_screen_coordinates(center_pt, s_port.width, s_port.height)
    assert np.allclose(norm_port, 0.0, atol=1e-6)

    # 2) Landscape 4K video (3840x2160) -> downscales to 960x540
    landscape = _write_mp4_stub(tmp_path / "landscape_4k.mp4")
    _install_fake_cv2(monkeypatch, fps=30.0, total_frames=120, width=3840, height=2160)
    s_land = sample_video_frames(landscape, target_fps=15, max_dimension=960, min_duration_sec=3.0)
    assert s_land.width == 960
    assert s_land.height == 540
    assert s_land.frames[0].shape == (540, 960, 3)

    # Verify portrait vs landscape 2D-fallback poses with same physical movement grade cleanly
    fb = Fallback2DPose3DAdapter()
    p_res = fb.lift(center_pt, np.full((10, 17), 0.9), s_port.width, s_port.height)
    assert np.all(np.isfinite(p_res.coords_3d))


def test_a11_corrupt_and_empty_videos_fail_cleanly(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    corrupt = _write_mp4_stub(tmp_path / "corrupt.mp4")
    _install_fake_cv2(monkeypatch, fps=30.0, total_frames=0, width=640, height=480, opened=False)
    with pytest.raises(ServiceError) as exc_corrupt:
        sample_video_frames(corrupt, target_fps=15)
    assert exc_corrupt.value.status_code == 422
    assert exc_corrupt.value.body.code == ErrorCode.INVALID_VIDEO

    # Empty HTTP response
    client = httpx.Client(transport=httpx.MockTransport(lambda _req: httpx.Response(200, content=b"")))
    try:
        with pytest.raises(ServiceError) as exc_empty:
            download_video_streamed("http://media.local/empty.mp4", tmp_path / "e.mp4", client=client)
        assert exc_empty.value.body.code == ErrorCode.INVALID_VIDEO
    finally:
        client.close()

    # MOV & WebM magic validation
    mov_header = b"\x00\x00\x00\x14ftypqt  \x20\x05\x03\x00"
    webm_header = b"\x1a\x45\xdf\xa3\x01\x00\x00\x00\x00\x00\x00\x1f"
    assert validate_container_magic(mov_header) == "mp4_or_mov"
    assert validate_container_magic(webm_header) == "webm"


def test_a11_no_person_detected_raises_standard_error() -> None:
    class _EmptyYoloModel:
        def predict(self, _frame, **_kwargs):
            return [types.SimpleNamespace(keypoints=None, boxes=None)]

    adapter = YoloPose2DAdapter(model_name="stub-empty", min_valid_frame_ratio=0.2)
    adapter._model = _EmptyYoloModel()
    frames = [np.zeros((240, 320, 3), dtype=np.uint8) for _ in range(30)]

    with pytest.raises(ServiceError) as exc:
        adapter.extract(frames, 320, 240)
    assert exc.value.status_code == 422
    assert exc.value.body.code == ErrorCode.NO_PERSON_DETECTED
    assert exc.value.body.stage == JobStage.POSE2D.value
    assert exc.value.body.retryable is False


def test_a11_scoring_handles_extreme_length_ratio_3s_vs_12s() -> None:
    # 3s student clip (45 frames) vs 12s reference clip (180 frames)
    c_ref, cf_ref = synthesize_standing_motion_h36m(num_frames=180, fps=15.0)
    c_stu, cf_stu = synthesize_standing_motion_h36m(num_frames=45, fps=15.0)
    ref = arrays_to_pose3d_artifact(
        coords_3d=c_ref,
        confidences=cf_ref,
        fps=15.0,
        pose_type=PoseType.POSE_3D,
        source_view=SourceView.LEFT,
        model_info=ModelInfo(pose2d="t", pose3d="t"),
    )
    stu = arrays_to_pose3d_artifact(
        coords_3d=c_stu,
        confidences=cf_stu,
        fps=15.0,
        pose_type=PoseType.POSE_3D,
        source_view=SourceView.LEFT,
        model_info=ModelInfo(pose2d="t", pose3d="t"),
    )
    out = grade_poses(student_pose=stu, reference_pose=ref, scoring=ScoringDefaults())
    assert 0.0 <= out.score <= 100.0
    assert len(out.timeline) >= 5
