import { useState } from 'react';
import { ApiError, fetchReport } from '../api';
import type { AiJobStatus, Session } from '../types';

interface ResultPanelProps {
  session: Session;
  job: AiJobStatus;
  onRetry: () => void;
  onDismiss?: () => void;
}

function humanError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

export function ResultPanel({ session, job, onRetry, onDismiss }: ResultPanelProps) {
  const [reportError, setReportError] = useState('');

  async function openReport(kind: 'html' | 'zip') {
    setReportError('');
    try {
      const blob = await fetchReport(session.token, job.id, kind);
      const url = URL.createObjectURL(blob);
      if (kind === 'html') {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'skillsocial-ai-report.zip';
        anchor.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (cause) {
      setReportError(humanError(cause));
    }
  }

  if (job.status === 'failed') {
    const rawError = job.error?.message?.trim() || '';
    const isAiOffline = /fetch failed|failed to fetch|unreachable|econnrefused|connection refused|offline/i.test(
      rawError,
    );
    const friendlyTitle = isAiOffline
      ? 'Your video upload is saved, but the AI service is currently offline.'
      : 'Your video upload is saved, but AI analysis could not finish.';
    const friendlyDetail = isAiOffline
      ? 'You do not need to re-upload your video. Once the AI service is back online, click Retry Analysis.'
      : 'You do not need to re-upload your video—click Retry Analysis to run grading again on your saved submission.';

    return (
      <section className="result-shell failure">
        <div className="modal-head">
          <div>
            <p className="eyebrow">Upload Saved · Analysis Failed</p>
            <h2>{friendlyTitle}</h2>
          </div>
          {onDismiss && (
            <button type="button" className="secondary small-btn" onClick={onDismiss}>
              Dismiss
            </button>
          )}
        </div>
        <p className="helper failure-guidance">{friendlyDetail}</p>
        {rawError && (
          <details className="tech-error-details">
            <summary>Technical details</summary>
            <code>
              {job.error?.code ? `[${job.error.code}] ` : ''}
              {rawError}
            </code>
          </details>
        )}
        <div className="button-row">
          <button type="button" className="primary small-btn" onClick={onRetry}>
            Retry Analysis
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="result-shell">
      <div className="modal-head">
        <p className="eyebrow">
          {job.jobType === 'reference' ? 'Teacher Reference Ready' : 'AI Movement Score'}
        </p>
        {onDismiss && (
          <button type="button" className="secondary small-btn" onClick={onDismiss}>
            Close
          </button>
        )}
      </div>

      <div className="score-hero">
        <div className="score-ring">
          <strong>{job.score !== null ? job.score.toFixed(1) : 'OK'}</strong>
          <span>{job.score !== null ? '/100' : '3D Pose'}</span>
        </div>
        <div>
          <h2>{job.summaryComment || 'Your AI analysis is complete.'}</h2>
          <div className="button-row">
            {job.hasReportHtml && (
              <button
                type="button"
                className="primary small-btn"
                onClick={() => void openReport('html')}
              >
                Open Visual Report (HTML)
              </button>
            )}
            {job.hasReportZip && (
              <button
                type="button"
                className="secondary small-btn"
                onClick={() => void openReport('zip')}
              >
                Download ZIP
              </button>
            )}
          </div>
          {reportError && <p className="error-text small-error">{reportError}</p>}
        </div>
      </div>

      {(job.mistakes.length > 0 || job.timeline.length > 0) && (
        <div className="result-grid">
          <div className="result-card">
            <p className="eyebrow">Key Improvements</p>
            {job.mistakes.length === 0 ? (
              <p className="helper">No sustained major deviation was detected.</p>
            ) : (
              job.mistakes.map((mistake, index) => (
                <div className="mistake" key={`${mistake.code}-${index}`}>
                  <span className={`severity ${mistake.severity || 'low'}`}>
                    {mistake.severity || 'note'}
                  </span>
                  <div>
                    <strong>{mistake.joint?.replaceAll('_', ' ')}</strong>
                    <p>{mistake.message || mistake.code}</p>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="result-card">
            <p className="eyebrow">Score Timeline</p>
            <div className="timeline-list">
              {job.timeline.slice(0, 8).map((point) => (
                <div className="timeline-row" key={point.timeMs}>
                  <span>{(point.timeMs / 1000).toFixed(1)}s</span>
                  <div>
                    <i style={{ width: `${point.score}%` }} />
                  </div>
                  <strong>{point.score.toFixed(0)}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
