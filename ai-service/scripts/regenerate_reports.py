from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

AI_SERVICE_ROOT = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_ROOT))

from app.adapters.artifact_compat import (  # noqa: E402
    normalize_job_result_payload,
    normalize_pose3d_payload,
    regenerate_artifact_dir,
    regenerate_artifacts_batch,
)
from app.adapters.report_renderer import write_job_artifacts  # noqa: E402


def _render_from_stdin(output_dir: Path) -> int:
    payload = json.loads(sys.stdin.read())
    pose3d, _ = normalize_pose3d_payload(payload["pose3d"])
    job, metadata, scoring_config, _ = normalize_job_result_payload(payload["result"])
    write_job_artifacts(
        artifact_dir=output_dir,
        job=job,
        metadata=metadata,
        pose3d=pose3d,
        scoring_config=scoring_config,
        generate_report=True,
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Safely normalize compatible legacy AI artifacts and regenerate canonical "
            "pose3d.json, report.html, and report.zip without rerunning AI inference."
        )
    )
    parser.add_argument(
        "--source-dir",
        type=Path,
        help="Path to a single job artifact directory or a parent directory of job subdirectories.",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        required=True,
        help="Target preview directory. Must differ from --source-dir unless --allow-in-place is passed.",
    )
    parser.add_argument(
        "--allow-in-place",
        action="store_true",
        help="Explicitly allow overwriting --source-dir (disabled by default for safety).",
    )
    parser.add_argument(
        "--render-json-stdin",
        action="store_true",
        help="Read {pose3d, result} JSON from stdin and write canonical artifacts via report_renderer.",
    )
    args = parser.parse_args(argv)

    if args.render_json_stdin:
        return _render_from_stdin(args.output_dir)

    if not args.source_dir:
        parser.error("--source-dir is required unless --render-json-stdin is set.")

    source = args.source_dir.resolve()
    output = args.output_dir.resolve()

    if (source / "pose3d.json").is_file():
        results = [
            regenerate_artifact_dir(source, output, allow_in_place=args.allow_in_place)
        ]
    else:
        results = regenerate_artifacts_batch(source, output, allow_in_place=args.allow_in_place)

    summary = {
        "sourceDir": str(source),
        "outputDir": str(output),
        "total": len(results),
        "ok": sum(1 for r in results if r.status == "ok"),
        "normalized": sum(1 for r in results if r.status == "ok" and r.normalizations),
        "alreadyCanonical": sum(1 for r in results if r.status == "ok" and not r.normalizations),
        "unsupported": [
            {"jobId": r.job_id, "reason": r.reason}
            for r in results
            if r.status != "ok"
        ],
    }
    print(json.dumps(summary, indent=2, ensure_ascii=False))
    return 0 if not summary["unsupported"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
