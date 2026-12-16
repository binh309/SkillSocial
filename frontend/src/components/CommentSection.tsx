import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  fetchReport,
  getComments,
  setComment,
} from '../api';
import {
  SYSTEM_BOT_USER_ID,
  type CommentDetailMistakes,
  type CommentItem,
  type Session,
} from '../types';
import {
  MAX_WORDS,
  VALIDATION_MESSAGES,
  countWords,
  validateWordLimit,
} from '../utils/validation';
import { EmoticonBar } from './EmoticonBar';
import { UserAvatar } from './UserAvatar';

interface CommentSectionProps {
  session: Session;
  postId: string;
  initialComments?: CommentItem[] | null;
  onCommentCountChange?: (nextCount: number) => void;
  onOpenProfile?: (userId: string) => void;
  collapsed?: boolean;
}

function formatAnalysisJoint(joint: string): string {
  return joint.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ')
    .replace(/^./, (letter) => letter.toUpperCase());
}

function reportJobId(details: CommentDetailMistakes | null): string | undefined {
  if (details?.jobId) return details.jobId;
  const artifacts = details?.artifacts;
  const ids = new Set(
    [
      artifacts?.pose3dUrl,
      artifacts?.reportHtmlUrl,
      artifacts?.reportZipUrl,
      artifacts?.pose3dPath,
      artifacts?.reportHtmlPath,
      artifacts?.reportZipPath,
    ].flatMap((ref) => {
      const id = ref?.match(
        /[\\/]ai-artifacts[\\/](?:jobs[\\/])?([\w-]+)[\\/](?:pose3d\.json|report\.(?:html|zip))(?:[?#].*)?$/,
      )?.[1];
      return id ? [id] : [];
    }),
  );
  return ids.size === 1 ? ids.values().next().value : undefined;
}

function parseDetailMistakes(raw?: string | null): CommentDetailMistakes | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as CommentDetailMistakes;
  } catch {
    return null;
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Unable to process comment request.';
}

export function CommentSection({
  session,
  postId,
  initialComments,
  onCommentCountChange,
  onOpenProfile,
  collapsed = false,
}: CommentSectionProps) {
  const [comments, setComments] = useState<CommentItem[]>(() => initialComments || []);
  const [loading, setLoading] = useState(!initialComments);
  const [submitting, setSubmitting] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [expandedCommentIds, setExpandedCommentIds] = useState<string[]>([]);

  const [reportHtml, setReportHtml] = useState<string | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');

  const loadComments = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const items = await getComments(session.token, postId);
      setComments(items);
      onCommentCountChange?.(items.length);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [onCommentCountChange, postId, session.token]);

  useEffect(() => {
    if (initialComments) {
      setComments(initialComments);
      setLoading(false);
      return;
    }
    if (collapsed) {
      setLoading(false);
      return;
    }
    void loadComments();
  }, [collapsed, initialComments, loadComments]);

  function insertEmoticon(emo: string) {
    setText((prev) => (prev.trimEnd() ? `${prev.trimEnd()} ${emo} ` : `${emo} `));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');

    const trimmed = text.trim();
    if (!trimmed) {
      setError('Comment cannot be empty.');
      return;
    }

    const limitErr = validateWordLimit(trimmed);
    if (limitErr) {
      setError(limitErr);
      return;
    }

    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setSubmitting(true);
    try {
      const updated = await setComment(session.token, postId, trimmed);
      setComments(updated);
      setText('');
      onCommentCountChange?.(updated.length);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  async function openArtifact(kind: 'html' | 'zip', details: CommentDetailMistakes | null) {
    setReportLoading(true);
    setReportError('');
    try {
      const jobId = reportJobId(details);
      if (!jobId) {
        throw new Error('No saved report can be matched to this analysis.');
      }
      // Resolve through the current backend using the displayed result's identity.
      const blob = await fetchReport(session.token, jobId, kind);

      if (kind === 'html') {
        const htmlContent = await blob.text();
        setReportHtml(htmlContent);
      } else {
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `skillsocial-report-${postId.slice(0, 8)}.zip`;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (cause) {
      setReportError(errorMessage(cause));
    } finally {
      setReportLoading(false);
    }
  }

  function openReportInNewTab() {
    if (!reportHtml) return;
    const blob = new Blob([reportHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  const wordCount = countWords(text);
  const displayedComments = collapsed
    ? comments
        .filter(
          (item) =>
            item.poster.id === SYSTEM_BOT_USER_ID ||
            (item.score !== null && item.score !== undefined && item.score !== ''),
        )
        .slice(-1)
    : comments;

  if (collapsed && displayedComments.length === 0) {
    return null;
  }

  return (
    <div
      className={`comment-drawer ${collapsed ? 'collapsed' : ''}`}
      onClick={(event) => event.stopPropagation()}
    >
      {!collapsed && <form className="comment-form" onSubmit={handleSubmit} noValidate>
        <div className="comment-input-wrap">
          <textarea
            rows={2}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Write a comment (max 500 words)…"
          />
          <EmoticonBar compact onInsert={insertEmoticon} />
          <div className="comment-form-footer">
            <span className={`word-counter ${wordCount > MAX_WORDS ? 'over' : ''}`}>
              {wordCount}/{MAX_WORDS} words
            </span>
            <button
              type="submit"
              className="primary small-btn"
              disabled={submitting || wordCount > MAX_WORDS}
            >
              {submitting ? 'Posting…' : 'Post Comment'}
            </button>
          </div>
        </div>
      </form>}

      {!collapsed && error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {reportError && <div className="alert error" role="alert">{reportError}</div>}

      {!collapsed && loading ? (
        <p className="helper">Loading comments…</p>
      ) : !collapsed && displayedComments.length === 0 ? (
        <p className="helper">No comments yet. Be the first to share feedback.</p>
      ) : displayedComments.length > 0 ? (
        <div className={`comment-list ${collapsed ? 'collapsed-ai-summary' : ''}`}>
          {displayedComments.map((item) => {
            const isSystemBot =
              item.poster.id === SYSTEM_BOT_USER_ID ||
              (item.score !== null && item.score !== undefined && item.score !== '');
            const details = parseDetailMistakes(item.detail_mistakes);

            if (isSystemBot) {
              const numericScore = item.score?.trim() ? Number(item.score) : Number.NaN;
              const summaryText =
                item.comment ||
                details?.summaryComment ||
                'Movement feedback is unavailable.';
              const mistakes = Array.isArray(details?.mistakes) ? details.mistakes : [];

              return (
                <div key={item.id} className="bot-score-card">
                  <div className="bot-score-header">
                    <span className="bot-analysis-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path d="m10 3 2 6 6 2-6 2-2 6-2-6-6-2 6-2z M19 4v4m-2-2h4" /></svg>
                    </span>
                    <div>
                      <strong className="bot-analysis-title">AI Performance Analysis</strong>
                      <span className="bot-badge">SystemBot · Official AI Grading</span>
                      <small className="comment-time">
                        {new Date(item.created).toLocaleString('en-US')}
                      </small>
                    </div>
                  </div>
                  <div className="bot-analysis-overview">
                    {Number.isFinite(numericScore) && (
                      <div className="bot-score-indicator" aria-label={`Overall score ${numericScore.toFixed(1)} out of 100`}>
                        <svg className="bot-score-ring" viewBox="0 0 40 40" aria-hidden="true">
                          <circle cx="20" cy="20" r="16" />
                          <circle cx="20" cy="20" r="16" pathLength="100"
                            strokeDasharray={`${Math.min(100, Math.max(0, numericScore))} 100`} />
                        </svg>
                        <span className="bot-score-number" aria-hidden="true">
                          <strong>{numericScore.toFixed(1)}</strong>
                          <small>/100</small>
                        </span>
                      </div>
                    )}
                    <div>
                      <strong>Movement feedback</strong>
                      <p className="bot-summary">{summaryText}</p>
                    </div>
                  </div>

                  {mistakes.length > 0 && (
                    <div>
                      <div className="bot-mistake-heading"><strong>Areas to improve</strong><small>Detected mistakes: {mistakes.length}</small></div>
                      <ul className="bot-mistake-list">
                        {mistakes.map(({ code, joint, severity, startMs, endMs, deviation, unit, message }, index) => (
                          <li key={`${code}-${index}`} className={`bot-mistake-row ${severity || ''}`}>
                            <strong title={joint}>{formatAnalysisJoint(joint || code || '')}</strong>
                            {severity && <span className={`severity ${severity}`}>{severity}</span>}
                            {typeof startMs === 'number' && typeof endMs === 'number' && startMs <= endMs && (
                              <small>{(startMs / 1000).toFixed(2)}s – {(endMs / 1000).toFixed(2)}s</small>
                            )}
                            {typeof deviation === 'number' && Number.isFinite(deviation) && (
                              <span className="bot-deviation" title={unit}>{deviation}{unit === 'deg' ? '°' : unit && ` ${unit}`} deviation</span>
                            )}
                            {message && <p>{message}</p>}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="button-row bot-report-actions">
                    <button
                      type="button"
                      className="primary small-btn"
                      disabled={reportLoading}
                      onClick={() => void openArtifact('html', details)}
                    >
                      {reportLoading ? 'Loading…' : 'View Full Report'}
                    </button>
                    <button
                      type="button"
                      className="secondary small-btn"
                      disabled={reportLoading}
                      onClick={() => void openArtifact('zip', details)}
                    >
                      Download ZIP
                    </button>
                  </div>
                </div>
              );
            }

            const hasPreview = (item.comment || '').length > 240;
            const expanded = expandedCommentIds.includes(item.id);
            return (
              <div key={item.id} className="comment-item">
                <div className="comment-head">
                  <div className="comment-author-wrap">
                    <UserAvatar
                      name={item.poster.name}
                      avatar={item.poster.avatar}
                      size="xs"
                      ariaHidden
                    />
                    {onOpenProfile ? (
                      <button
                        type="button"
                        className="author-link-btn small"
                        onClick={() => onOpenProfile(item.poster.id)}
                      >
                        {item.poster.name || 'SkillSocial User'}
                      </button>
                    ) : (
                      <strong>{item.poster.name || 'SkillSocial User'}</strong>
                    )}
                  </div>
                  <small className="comment-time">
                    {new Date(item.created).toLocaleString('en-US')}
                  </small>
                </div>
                <p className={`comment-body${hasPreview && !expanded ? ' comment-preview' : ''}`}>{item.comment}</p>
                {hasPreview && (
                  <button type="button" className="fb-link-btn small-link" aria-expanded={expanded}
                    onClick={() => setExpandedCommentIds((ids) =>
                      expanded ? ids.filter((id) => id !== item.id) : [...ids, item.id],
                    )}>
                    {expanded ? 'Show less' : 'Read more'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      {reportHtml && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="AI HTML Report"
          onClick={() => setReportHtml(null)}
        >
          <div className="modal-card report-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="eyebrow">AI Visual Report</p>
                <h3>3D Pose Alignment &amp; Joint Error Breakdown</h3>
              </div>
              <div className="button-row">
                <button type="button" className="secondary small-btn" onClick={openReportInNewTab}>
                  Open in New Tab
                </button>
                <button
                  type="button"
                  className="fb-close-btn"
                  onClick={() => setReportHtml(null)}
                  aria-label="Close report"
                >
                  ✕
                </button>
              </div>
            </div>
            <iframe
              title="AI Grading HTML Report"
              className="report-iframe"
              srcDoc={reportHtml}
              sandbox="allow-scripts"
            />
          </div>
        </div>
      )}
    </div>
  );
}
