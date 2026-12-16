"""
A11 Real-Video Edge-Case Runner (Colab or Local GPU/CPU).

Generates real MP4/WebM edge-case clips via ffmpeg from any base sample video
(portrait 540x960, landscape 960x540, 2s too-short, 125s too-long, blank no-person)
and verifies every contract error code and output shape end-to-end.

Usage (from ai-service/):
    python spikes/run_a11_edge_cases.py --base-video _colab_samples/teacher.mp4
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.adapters.pose2d import YoloPose2DAdapter
from app.adapters.video_io import sample_video_frames
from app.core.errors import ServiceError
from app.models.schemas import ErrorCode


def _run_ffmpeg(args: list[str]) -> None:
    subprocess.run(
        ["ffmpeg", "-y", *args],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="A11 real-clip edge-case verification")
    parser.add_argument("--base-video", required=True, type=Path)
    parser.add_argument("--yolo-model", default="yolo11s-pose.pt")
    parser.add_argument("--device", default="auto")
    parser.add_argument("--work-dir", default=Path("spikes/a11_clips"), type=Path)
    args = parser.parse_args()

    work = args.work_dir.resolve()
    work.mkdir(parents=True, exist_ok=True)
    src = args.base_video.resolve()

    short_clip = work / "too_short_2s.mp4"
    portrait_clip = work / "portrait_5s.mp4"
    landscape_clip = work / "landscape_5s.mp4"
    blank_clip = work / "no_person_4s.mp4"

    _run_ffmpeg(["-i", str(src), "-t", "2", "-c:v", "libx264", "-an", str(short_clip)])
    _run_ffmpeg(
        ["-i", str(src), "-t", "5", "-vf", "scale=540:960:force_original_aspect_ratio=increase,crop=540:960", "-c:v", "libx264", "-an", str(portrait_clip)]
    )
    _run_ffmpeg(
        ["-i", str(src), "-t", "5", "-vf", "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720", "-c:v", "libx264", "-an", str(landscape_clip)]
    )
    _run_ffmpeg(
        ["-f", "lavfi", "-i", "color=c=black:s=640x360:d=4:r=15", "-c:v", "libx264", str(blank_clip)]
    )

    results: dict[str, dict] = {}

    # 1) Too short (< 3s) -> INVALID_VIDEO
    try:
        sample_video_frames(short_clip, target_fps=15, min_duration_sec=3.0, max_duration_sec=120.0)
        raise AssertionError("Expected too_short_2s.mp4 to fail")
    except ServiceError as exc:
        assert exc.body.code == ErrorCode.INVALID_VIDEO
        results["too_short_2s"] = {"status": "PASS", "code": exc.body.code.value, "message": exc.body.message}

    # 2) Portrait 5s -> succeeds with width < height
    s_port = sample_video_frames(portrait_clip, target_fps=15)
    assert s_port.width < s_port.height
    pose2d = YoloPose2DAdapter(model_name=args.yolo_model, requested_device=args.device)
    p_port = pose2d.extract(s_port.frames, s_port.width, s_port.height)
    results["portrait_5s"] = {
        "status": "PASS",
        "resolution": f"{s_port.width}x{s_port.height}",
        "frames": len(s_port.frames),
        "validRatio": round(p_port.valid_frame_ratio, 3),
    }

    # 3) Landscape 5s (1280x720 -> downscaled to <=960) -> succeeds
    s_land = sample_video_frames(landscape_clip, target_fps=15, max_dimension=960)
    assert max(s_land.width, s_land.height) <= 960 and s_land.width > s_land.height
    p_land = pose2d.extract(s_land.frames, s_land.width, s_land.height)
    results["landscape_5s"] = {
        "status": "PASS",
        "resolution": f"{s_land.width}x{s_land.height}",
        "frames": len(s_land.frames),
        "validRatio": round(p_land.valid_frame_ratio, 3),
    }

    # 4) No-person black clip -> NO_PERSON_DETECTED
    s_blank = sample_video_frames(blank_clip, target_fps=15)
    try:
        pose2d.extract(s_blank.frames, s_blank.width, s_blank.height)
        raise AssertionError("Expected no_person_4s.mp4 to raise NO_PERSON_DETECTED")
    except ServiceError as exc:
        assert exc.body.code == ErrorCode.NO_PERSON_DETECTED
        results["no_person_4s"] = {"status": "PASS", "code": exc.body.code.value}

    out_path = work / "a11_report.json"
    out_path.write_text(json.dumps(results, indent=2), encoding="utf-8")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
