from __future__ import annotations

import html
import json
import re
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Any

from app.models.schemas import JobResponse, JobType, MistakeItem, Pose3DArtifact, TimelinePoint


def _joint_label(joint: str) -> str:
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", joint).replace("_", " ").replace("-", " ").capitalize()


def _completed_time(raw: str | None) -> str:
    if not raw:
        return ""
    try:
        timestamp = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return html.escape(raw)
    label = timestamp.strftime("%d %b %Y, %H:%M:%S %Z").strip()
    escaped_raw = html.escape(raw)
    return f'<time datetime="{escaped_raw}" title="{escaped_raw}">{html.escape(label)}</time>'


def _build_timeline_svg(timeline: list[TimelinePoint], mistakes: list[MistakeItem]) -> str:
    if not timeline:
        return '<p class="muted">No timeline samples available for this job.</p>'

    width = 760
    height = 200
    pad_left = 44
    pad_right = 32
    pad_top = 16
    pad_bottom = 28
    plot_w = width - pad_left - pad_right
    plot_h = height - pad_top - pad_bottom

    windows = [mistake for mistake in mistakes if mistake.startMs < mistake.endMs]
    end_ms = max(max(pt.timeMs for pt in timeline), max((m.endMs for m in windows), default=0))
    scale_ms = end_ms or 1
    bands = []
    for mistake in windows:
        x = pad_left + mistake.startMs / scale_ms * plot_w
        band_width = (mistake.endMs - mistake.startMs) / scale_ms * plot_w
        label = html.escape(
            f"{_joint_label(mistake.joint)}: {mistake.startMs / 1000:.2f}s–"
            f"{mistake.endMs / 1000:.2f}s ({mistake.severity.value})"
        )
        bands.append(
            f'<rect class="window-{html.escape(mistake.severity.value)}" x="{x:.1f}" y="{pad_top}" '
            f'width="{band_width:.2f}" height="{plot_h}"><title>{label}</title></rect>'
        )
    tick_labels = []
    for tick in (range(5) if end_ms else (0,)):
        fraction = tick / 4
        x = pad_left + fraction * plot_w
        label = f"{end_ms * fraction / 1000:.2f}".rstrip("0").rstrip(".")
        tick_labels.append(
            f'<path d="M{x:.1f} {height - pad_bottom}v5" stroke="var(--muted)" stroke-width="1" />'
            f'<text x="{x:.1f}" y="{height - 6}" text-anchor="middle" '
            f'font-size="13" fill="var(--muted)">{label}s</text>'
        )
    points: list[str] = []
    dots: list[str] = []
    for pt in timeline:
        x = pad_left + (pt.timeMs / scale_ms) * plot_w
        y = pad_top + (1.0 - max(0.0, min(100.0, pt.score)) / 100.0) * plot_h
        points.append(f"{x:.1f},{y:.1f}")
        title = html.escape(
            f"Time: {pt.timeMs / 1000:g}s | Score: {pt.score:g}/100"
            + (f" | worst={_joint_label(pt.worstJoint)} ({pt.worstJoint})" if pt.worstJoint else "")
        )
        dots.append(
            f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3.5" fill="var(--primary)">'
            f"<title>{title}</title></circle>"
        )

    grid_lines = []
    for pct in (0, 25, 50, 75, 100):
        y = pad_top + (1.0 - pct / 100.0) * plot_h
        grid_lines.append(
            f'<line x1="{pad_left}" y1="{y:.1f}" x2="{width - pad_right}" y2="{y:.1f}" '
            f'stroke="var(--border)" stroke-width="1" />'
            f'<text x="{pad_left - 8}" y="{y + 4:.1f}" text-anchor="end" '
            f'font-size="13" fill="var(--muted)">{pct}</text>'
        )

    polyline = " ".join(points)
    return (
        f'<svg viewBox="0 0 {width} {height}" role="img" '
        'aria-label="Score timeline chart, time in seconds" style="width:100%;height:auto;">'
        + "".join(bands)
        + "".join(grid_lines)
        + f'<polyline fill="none" stroke="var(--primary)" stroke-width="2.5" points="{polyline}" />'
        + "".join(dots)
        + "".join(tick_labels)
        + "</svg>"
    )


def render_self_contained_html(
    *,
    job: JobResponse,
    metadata: dict[str, str],
    pose3d: Pose3DArtifact,
    scoring_config: dict[str, Any],
) -> str:
    """Render an offline-safe, XSS-escaped self-contained HTML report."""
    is_grading = job.jobType == JobType.GRADING
    title_raw = metadata.get("exerciseTitle") or (
        "Dance Skill Report" if is_grading else "Reference Analysis"
    )
    title = html.escape(title_raw)
    author_raw = (metadata.get("authorName") or "").strip()
    author = html.escape(author_raw) if author_raw else "N/A"
    author_byline_html = f'<span>Author: <strong>{author}</strong></span>' if author_raw else ""
    post_id = html.escape(metadata.get("postId") or "N/A")
    course_id = html.escape(metadata.get("courseId") or "N/A")
    exercise_id = html.escape(metadata.get("exerciseId") or "N/A")
    job_id = html.escape(job.jobId)
    job_type = html.escape(job.jobType.value)
    completed_at = _completed_time(job.completedAt)

    score_block = (
        '<div class="score-badge">'
        '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" />'
        f'<circle cx="20" cy="20" r="16" pathLength="100" stroke-dasharray="{min(100, max(0, job.score))} 100" /></svg>'
        f'<div><strong>{job.score:.1f}</strong><span class="score-denom">/ 100</span></div></div>'
        if is_grading and job.score is not None
        else ''
    )
    overview_heading = "Performance summary" if is_grading else "Reference processing summary"
    summary_fallback = (
        "Assessment summary is unavailable."
        if is_grading
        else "Reference processing summary is unavailable."
    )
    summary_html = (
        f'<p class="summary">{html.escape(job.summaryComment)}</p>'
        if job.summaryComment
        else f'<p class="summary muted">{summary_fallback}</p>'
    )

    severity_counts = {"high": 0, "medium": 0, "low": 0}
    for m in job.mistakes:
        sev_key = m.severity.value
        if sev_key in severity_counts:
            severity_counts[sev_key] += 1

    overview_counts_html = ""
    if is_grading:
        total_mistakes = len(job.mistakes)
        count_pills = [f'<span class="pill pill-neutral">Mistakes: {total_mistakes}</span>']
        if total_mistakes > 0:
            for sev_key in ("high", "medium", "low"):
                if severity_counts[sev_key] > 0:
                    count_pills.append(
                        f'<span class="pill sev-{sev_key}">{sev_key.title()}: {severity_counts[sev_key]}</span>'
                    )
        overview_counts_html = f'<div class="overview-counts">{"".join(count_pills)}</div>'

    if job.mistakes:
        rows = []
        for m in job.mistakes:
            sev = html.escape(m.severity.value)
            rows.append(
                "<tr>"
                f'<td title="{html.escape(m.joint)}">{html.escape(_joint_label(m.joint))}</td>'
                f"<td>{m.startMs / 1000:.2f}s &ndash; {m.endMs / 1000:.2f}s</td>"
                f"<td>{m.deviation:.1f} {html.escape(m.unit.value)}</td>"
                f"<td><span class=\"pill sev-{sev}\">{sev.title()}</span></td>"
                f"<td>{html.escape(m.message)}</td>"
                "</tr>"
            )
        mistakes_section = (
            "<table><thead><tr>"
            "<th>Joint</th><th>Time window</th><th>Deviation</th><th>Severity</th><th>Details</th>"
            "</tr></thead><tbody>"
            + "".join(rows)
            + "</tbody></table>"
        )
    elif job.jobType == JobType.GRADING and job.score is not None:
        mistakes_section = '<p class="muted">No significant movement mistakes detected.</p>'
    elif job.jobType != JobType.GRADING:
        mistakes_section = '<p class="muted">Reference extraction job does not produce grading mistakes.</p>'
    else:
        mistakes_section = '<p class="muted">Detected mistake data is unavailable.</p>'

    timeline_svg = _build_timeline_svg(job.timeline, job.mistakes)
    window_severities = sorted({m.severity.value for m in job.mistakes if m.startMs < m.endMs})
    timeline_legend = ""
    if job.timeline and window_severities:
        legend_items = "".join(
            f'<span class="pill window-{html.escape(severity)}">{html.escape(severity.title())}</span>'
            for severity in window_severities
        )
        timeline_legend = f'<p class="muted timeline-legend">Shaded mistake windows: {legend_items}</p>'
    pose_fields = {
        "Skeleton": pose3d.skeleton,
        "Pose type": pose3d.poseType.value,
        "Source view": pose3d.sourceView.value,
        "Frame count": str(len(pose3d.frames)),
        "Frame rate": f"{pose3d.fps:.1f} fps",
        "Duration": f"{pose3d.durationMs / 1000:.2f}s",
    }
    pose_summary = "".join(
        f"<div><dt>{label}</dt><dd>{html.escape(value)}</dd></div>"
        for label, value in pose_fields.items()
    )
    config_pretty = html.escape(json.dumps(scoring_config, indent=2, ensure_ascii=False))

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{title} — Dance Skill Report</title>
  <style>
    :root {{
      --bg: #f6f7fa; --card: #ffffff; --text: #171927; --muted: #596174;
      --border: #e5e7eb; --primary: #6255df; --tint: #eef2ff; --ink: #4338ca;
      --low-window: #d4efdf; --medium-window: #fae6b9; --high-window: #f6d3d8;
      --low-ink: #1b6e2d; --medium-ink: #804200; --high-ink: #991b1b;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0; padding: clamp(12px, 3vw, 24px); background: var(--bg); color: var(--text);
      font-family: Inter, system-ui, sans-serif;
      line-height: 1.5;
    }}
    .container {{ max-width: 900px; margin: 0 auto; display: grid; gap: 18px; }}
    .card {{
      background: var(--card); border: 1px solid var(--border);
      border-radius: 16px; padding: clamp(14px, 3vw, 24px);
    }}
    .report-byline {{ display: flex; flex-wrap: wrap; gap: 4px 16px; }}
    h1 {{ margin: 0 0 6px; font-size: 1.45rem; }}
    h2 {{ margin: 0 0 12px; font-size: 1.1rem; }}
    .muted {{ color: var(--muted); font-size: 0.92rem; }}
    .meta-grid {{
      display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
      gap: 8px 16px; margin-top: 12px; font-size: 0.9rem;
    }}
    .pose-grid dt {{ color: var(--muted); }}
    .pose-grid dd {{ margin: 2px 0 0; font-weight: 600; }}
    .technical-details h2 {{ margin-top: 16px; }}
    .report-brand {{ display: flex; align-items: center; justify-content: space-between; gap: 12px; }}
    .assessment {{ display: flex; align-items: center; flex-wrap: wrap; gap: 16px; margin-top: 16px; padding: 16px; background: var(--tint); border-radius: 12px; }}
    .assessment-copy {{ flex: 1 1 160px; min-width: 0; }}
    .assessment-copy h2, .summary {{ margin: 0; }}
    .summary {{ white-space: pre-wrap; }}
    .score-badge {{ position: relative; display: grid; place-items: center; width: 118px; height: 118px; padding: 16px; color: var(--ink); flex-shrink: 0; }}
    .score-badge svg {{ position: absolute; inset: 0; width: 100%; fill: none; stroke: var(--border); stroke-width: 3; }}
    .score-badge circle + circle {{ stroke: var(--primary); stroke-linecap: round; transform: rotate(-90deg); transform-origin: center; }}
    .score-badge div {{ text-align: center; line-height: 1.05; }}
    .score-badge strong {{ display: block; font-size: 1.7rem; }}
    .score-badge .score-denom {{ display: block; margin-top: 3px; font-size: .78rem; font-weight: 600; color: var(--muted); }}
    .window-low {{ fill: var(--low-window); }}
    .window-medium {{ fill: var(--medium-window); }}
    .window-high {{ fill: var(--high-window); }}
    .timeline-legend {{ margin-top: 0; }}
    .timeline-legend span {{ margin-inline-end: 8px; }}
    .card {{ min-width: 0; overflow-wrap: anywhere; }}
    .table-scroll {{ overflow-x: auto; }}
    details > summary {{ cursor: pointer; color: var(--ink); font-weight: 700; }}
    details > summary:focus-visible {{ outline: 2px solid var(--primary); outline-offset: 4px; }}
    table {{ width: 100%; border-collapse: collapse; font-size: 0.92rem; }}
    th, td {{ text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); }}
    th {{ color: var(--muted); font-weight: 600; font-size: 0.82rem; }}
    th, td {{ vertical-align: top; }}
    .pill {{ display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.75rem; font-weight: 700; }}
    .pill-neutral {{ background: #e2e8f0; color: #334155; }}
    .overview-counts {{ display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }}
    .sev-low, .pill.window-low {{ background: var(--low-window); color: var(--low-ink); }}
    .sev-medium, .pill.window-medium {{ background: var(--medium-window); color: var(--medium-ink); }}
    .sev-high, .pill.window-high {{ background: var(--high-window); color: var(--high-ink); }}
    pre {{
      background: #f1f5f9; padding: 12px; border-radius: 8px;
      overflow-x: auto; font-size: 0.82rem; margin: 0;
    }}
  </style>
</head>
<body>
  <main class="container">
    <header class="report-brand"><strong>SkillSocial</strong><span class="muted">AI Movement Report</span></header>
    <section class="card">
      <h1>{title}</h1>
      <div class="muted report-byline">
        {author_byline_html}
        <span>Type: <strong>{job_type}</strong></span>
        {f'<span>Completed: {completed_at}</span>' if completed_at else ''}
      </div>
      <div class="assessment">
        {score_block}
        <div class="assessment-copy"><h2>{overview_heading}</h2>{summary_html}{overview_counts_html}</div>
      </div>
    </section>

    {f'''<section class="card">
      <h2>Score Timeline</h2>
      {timeline_legend}
      {timeline_svg}
    </section>

    <section class="card">
      <h2>Detected Mistakes</h2>
      <div class="table-scroll">{mistakes_section}</div>
    </section>''' if is_grading else ''}

    <details class="card technical-details">
      <summary>Technical Details</summary>
      <div class="meta-grid">
        <div><span class="muted">Job ID:</span> <code>{job_id}</code></div>
        <div><span class="muted">Author:</span> <code>{author}</code></div>
        <div><span class="muted">Post ID:</span> <code>{post_id}</code></div>
        <div><span class="muted">Course ID:</span> <code>{course_id}</code></div>
        <div><span class="muted">Exercise ID:</span> <code>{exercise_id}</code></div>
      </div>
      <h2>Canonical Pose</h2>
      <dl class="meta-grid pose-grid">{pose_summary}</dl>
      <details><summary>Scoring configuration (JSON)</summary><pre>{config_pretty}</pre></details>
    </details>
  </main>
</body>
</html>
"""


def write_job_artifacts(
    *,
    artifact_dir: Path,
    job: JobResponse,
    metadata: dict[str, str],
    pose3d: Pose3DArtifact,
    scoring_config: dict[str, Any],
    generate_report: bool,
) -> None:
    """Write pose3d.json, and when enabled report.html + report.zip."""
    artifact_dir.mkdir(parents=True, exist_ok=True)
    pose_path = artifact_dir / "pose3d.json"
    pose_json = json.dumps(pose3d.model_dump(mode="json"), indent=2, ensure_ascii=False)
    pose_path.write_text(pose_json, encoding="utf-8")

    if not generate_report:
        return

    html_content = render_self_contained_html(
        job=job,
        metadata=metadata,
        pose3d=pose3d,
        scoring_config=scoring_config,
    )
    html_path = artifact_dir / "report.html"
    html_path.write_text(html_content, encoding="utf-8")

    result_payload = {
        **job.model_dump(mode="json"),
        "metadata": metadata,
        "scoringConfig": scoring_config,
    }
    result_json = json.dumps(result_payload, indent=2, ensure_ascii=False)

    zip_path = artifact_dir / "report.zip"
    with zipfile.ZipFile(zip_path, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("report.html", html_content.encode("utf-8"))
        zf.writestr("result.json", result_json.encode("utf-8"))
        zf.writestr("pose3d.json", pose_json.encode("utf-8"))
