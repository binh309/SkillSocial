import type { AiJobStatus } from '../types';

const STAGE_LABELS: Record<string, string> = {
  queued: 'Waiting in queue',
  downloading: 'Loading video files',
  validating: 'Validating video duration & format',
  pose2d: 'Detecting 2D keypoints (YOLO-Pose)',
  pose3d: 'Lifting 3D skeleton (TCPFormer)',
  alignment: 'Aligning movement timing (DTW)',
  scoring: 'Calculating movement score & joint errors',
  reporting: 'Generating HTML & ZIP report',
  completed: 'Analysis complete',
  failed: 'Analysis failed',
};

export function JobProgress({ job }: { job: AiJobStatus | null }) {
  const progress = job?.progress ?? 3;
  return (
    <section className="progress-card">
      <div className="progress-head">
        <div>
          <p className="eyebrow">AI Processing</p>
          <h3>{job ? STAGE_LABELS[job.stage] || job.stage : 'Initializing AI job'}</h3>
        </div>
        <strong>{progress}%</strong>
      </div>
      <div className="progress-track">
        <span style={{ width: `${Math.max(progress, 3)}%` }} />
      </div>
      <p className="helper">
        Progress is saved on the server—you can keep browsing your feed while analysis runs.
      </p>
    </section>
  );
}
