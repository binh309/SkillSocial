import { Fragment, useEffect, useRef, useState } from 'react';
import { ApiError, getComments, latestAiJob, likePost } from '../api';
import {
  SYSTEM_BOT_USER_ID,
  type AiJobStatus,
  type CommentItem,
  type PostItem,
  type Session,
} from '../types';
import { VALIDATION_MESSAGES } from '../utils/validation';
import { CommentSection } from './CommentSection';
import { DualVideoPlayer } from './DualVideoPlayer';
import { UserAvatar } from './UserAvatar';

const DESCRIPTION_TRUNCATE_LIMIT = 200;

interface PostCardProps {
  session: Session;
  post: PostItem;
  onEdit?: () => void;
  onDelete?: () => void;
  onSubmitAssignment?: () => void;
  hasSubmittedAttempt?: boolean;
  onReport?: () => void;
  onBlockAuthor?: () => void;
  onInspectScore?: (result?: AiJobStatus) => void;
  onOpenProfile?: (userId: string) => void;
  onMessageAuthor?: () => void;
}

function formatTimestamp(raw?: string): string {
  if (!raw) return 'Just now';
  const asNum = Number(raw);
  const date = Number.isFinite(asNum) && asNum > 0 ? new Date(asNum * 1000) : new Date(raw);
  if (Number.isNaN(date.getTime())) return 'Recently';

  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderTextWithHashtags(text: string) {
  const parts = text.split(/(#[\p{L}\p{N}_]+)/gu);
  return parts.map((part, index) => {
    if (/^#[\p{L}\p{N}_]+$/u.test(part)) {
      return (
        <span key={index} className="inline-hashtag">
          {part}
        </span>
      );
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

function findBotScore(comments: CommentItem[]): number | null {
  const botComment = comments.find(
    (c) =>
      c.poster.id === SYSTEM_BOT_USER_ID ||
      (c.score !== null && c.score !== undefined && c.score !== ''),
  );
  if (!botComment || !botComment.score) return null;
  const parsed = Number(botComment.score);
  return Number.isFinite(parsed) ? parsed : null;
}

export function PostCard({
  session,
  post,
  onEdit,
  onDelete,
  onSubmitAssignment,
  hasSubmittedAttempt = false,
  onReport,
  onBlockAuthor,
  onInspectScore,
  onOpenProfile,
  onMessageAuthor,
}: PostCardProps) {
  const isTeacherLesson = post.author.role === 'GV' && !post.exercise_id;
  const isStudentSubmission = Boolean(post.exercise_id) || post.author.role === 'HV';

  // Slide 30: Expand-only "See more" — permanently expands, never shows "See less"
  const [expanded, setExpanded] = useState(false);

  // Slide 28: Like toggle + total count only (never show who liked)
  const [isLiked, setIsLiked] = useState(post.is_liked === '1');
  const [likeCount, setLikeCount] = useState(() => Number(post.like || 0) || 0);
  const [liking, setLiking] = useState(false);
  const [actionError, setActionError] = useState('');

  // Comments & Inline AI Score hydration for Student submissions
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [prefetchedComments, setPrefetchedComments] = useState<CommentItem[] | null>(null);
  const [commentCount, setCommentCount] = useState(() => Number(post.comment || 0) || 0);
  const [aiJob, setAiJob] = useState<AiJobStatus | null>(null);
  const [botScore, setBotScore] = useState<number | null>(null);

  // Overflow ••• menu
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setIsLiked(post.is_liked === '1');
    setLikeCount(Number(post.like || 0) || 0);
    setCommentCount(Number(post.comment || 0) || 0);
  }, [post.comment, post.is_liked, post.like, post.post_id]);

  // Hydrate Student submission AI score while keeping the feed thread collapsed.
  useEffect(() => {
    if (!isStudentSubmission) return;
    let cancelled = false;
    let pollTimer: number | undefined;

    async function hydrateSubmissionAi() {
      try {
        const [commentsResult, jobResult] = await Promise.all([
          getComments(session.token, post.post_id).catch(() => null),
          latestAiJob(session.token, post.post_id).catch(() => null),
        ]);
        if (cancelled) return;

        if (jobResult) {
          setAiJob(jobResult);
        }

        if (commentsResult) {
          setPrefetchedComments(commentsResult);
          setCommentCount(commentsResult.length);
          const detectedScore = findBotScore(commentsResult);
          if (detectedScore !== null) {
            setBotScore(detectedScore);
          }
        }

        if (jobResult && (jobResult.status === 'queued' || jobResult.status === 'processing')) {
          pollTimer = window.setTimeout(() => void hydrateSubmissionAi(), 3000);
        }
      } catch {
        // Non-blocking hydration
      }
    }

    void hydrateSubmissionAi();
    return () => {
      cancelled = true;
      if (pollTimer) window.clearTimeout(pollTimer);
    };
  }, [isStudentSubmission, post.post_id, session.token]);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const rawText = (post.described || '').trim() || 'Movement video clip';
  const needsTruncate = !expanded && rawText.length > DESCRIPTION_TRUNCATE_LIMIT;
  const visibleText = needsTruncate
    ? `${rawText.slice(0, DESCRIPTION_TRUNCATE_LIMIT).trimEnd()}…`
    : rawText;

  const isOwner = post.author.id === session.id;
  const canEdit = Boolean(onEdit && isOwner && session.role === 'HV' && !isTeacherLesson);
  const canDelete = Boolean(onDelete && isOwner && session.role === 'HV' && !isTeacherLesson);
  const hasMenuItems = Boolean(
    canEdit || canDelete || (!isOwner && (onMessageAuthor || onReport || onBlockAuthor)),
  );

  const completedResult = aiJob?.completedResult ?? (aiJob?.status === 'completed' ? aiJob : undefined);
  const resolvedScore = completedResult ? completedResult.score : botScore;
  const isGradingActive = !completedResult && resolvedScore === null &&
    (aiJob?.status === 'queued' || aiJob?.status === 'processing');
  const isGradingFailed = aiJob?.status === 'failed' && resolvedScore === null;

  async function handleLikeToggle() {
    setActionError('');
    if (!navigator.onLine) {
      setActionError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    if (liking) return;

    const prevLiked = isLiked;
    const prevCount = likeCount;
    setIsLiked(!prevLiked);
    setLikeCount(Math.max(0, prevCount + (prevLiked ? -1 : 1)));
    setLiking(true);

    try {
      const updated = await likePost(session.token, post.post_id);
      setIsLiked(updated.is_liked === '1');
      setLikeCount(Number(updated.like || 0) || 0);
    } catch (cause) {
      setIsLiked(prevLiked);
      setLikeCount(prevCount);
      setActionError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to update like status.',
      );
    } finally {
      setLiking(false);
    }
  }

  return (
    <article className="fb-post-card">
      {/* Top Header: Clickable Circular Avatar + Name + Role Badge + Timestamp + ••• Menu */}
      <header className="fb-post-header">
        <div className="fb-post-author-row">
          <button
            type="button"
            className="avatar-btn-wrap"
            onClick={() => onOpenProfile?.(post.author.id)}
            title={`View ${post.author.username || 'user'}'s profile`}
          >
            <UserAvatar
              name={post.author.username}
              avatar={post.author.avatar}
              role={post.author.role}
              size="md"
            />
          </button>

          <div className="fb-post-author-meta">
            <div className="fb-post-name-line">
              <button
                type="button"
                className="author-link-btn"
                onClick={() => onOpenProfile?.(post.author.id)}
              >
                {post.author.username || 'SkillSocial User'}
              </button>
              <span className={`author-role-tag role-${post.author.role.toLowerCase()}`}>
                {post.author.role === 'GV' ? 'Teacher' : 'Student'}
              </span>
              <span className={`post-kind-label ${isTeacherLesson ? 'reference-kind' : 'practice-kind'}`}>
                {isTeacherLesson ? 'Teacher Reference' : 'Student Submission'}
              </span>
              {isTeacherLesson && hasSubmittedAttempt && (
                <span className="pill-badge" title="You have already submitted a practice attempt">
                  Practiced
                </span>
              )}
            </div>
            <div className="fb-post-subline">
              <span>{formatTimestamp(post.created)}</span>
            </div>
          </div>
        </div>

        <div className="fb-post-header-right">
          {hasMenuItems && (
            <div className="fb-post-menu-wrap" ref={menuRef}>
              <button
                type="button"
                className="fb-more-btn"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label="Post options"
                onClick={() => setMenuOpen((prev) => !prev)}
              >
                •••
              </button>

              {menuOpen && (
                <div className="fb-dropdown-menu" role="menu">
                  {!isOwner && onMessageAuthor && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onMessageAuthor();
                      }}
                    >
                      Message {post.author.username || 'User'}
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onEdit?.();
                      }}
                    >
                      Edit Post
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setMenuOpen(false);
                        onDelete?.();
                      }}
                    >
                      Delete Post
                    </button>
                  )}
                  {!isOwner && onReport && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onReport();
                      }}
                    >
                      Report Post
                    </button>
                  )}
                  {!isOwner && onBlockAuthor && (
                    <button
                      type="button"
                      role="menuitem"
                      className="danger"
                      onClick={() => {
                        setMenuOpen(false);
                        onBlockAuthor();
                      }}
                    >
                      Block {post.author.username || 'User'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Middle Text: Highlighted #hashtags + Expand-Only "See more" */}
      <div className="fb-post-body">
        <p className="post-description">
          {renderTextWithHashtags(visibleText)}
          {needsTruncate && (
            <>
              {' '}
              <button
                type="button"
                className="see-more-btn"
                onClick={() => setExpanded(true)}
              >
                See more
              </button>
            </>
          )}
        </p>
      </div>

      {/* Media Area: Full-Width DualVideoPlayer */}
      <div className="fb-post-media">
        <DualVideoPlayer post={post} />
      </div>

      {/* Bottom Summary Row + Divider + Clean 3-Button Action Bar */}
      <div className="fb-post-footer">
        {actionError && <p className="error-text small-error">{actionError}</p>}

        <div className="fb-stats-row">
          <span className="post-like-total">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 10v10H3V10zm0 0 5-7 2 1v5h5a2 2 0 0 1 2 2l-2 8a1 1 0 0 1-1 1H7" />
            </svg>
            {likeCount} {likeCount === 1 ? 'Like' : 'Likes'}
          </span>
          <button
            type="button"
            className="fb-stats-link"
            onClick={() => setCommentsOpen((prev) => !prev)}
          >
            {commentCount} {commentCount === 1 ? 'Comment' : 'Comments'}
          </button>
        </div>

        <div className="fb-action-row">
          <button
            type="button"
            className={`fb-action-btn ${isLiked ? 'active-like' : ''}`}
            aria-pressed={isLiked}
            disabled={liking}
            onClick={() => void handleLikeToggle()}
          >
            <svg viewBox="0 0 24 24" role="img" aria-label="👍">
              <path d="M7 10v10H3V10zm0 0 5-7 2 1v5h5a2 2 0 0 1 2 2l-2 8a1 1 0 0 1-1 1H7" />
            </svg>
            <span>{isLiked ? 'Liked' : 'Like'}</span>
          </button>

          <button
            type="button"
            className={`fb-action-btn ${commentsOpen ? 'active-tab' : ''}`}
            onClick={() => setCommentsOpen((prev) => !prev)}
          >
            <svg viewBox="0 0 24 24" role="img" aria-label="💬">
              <path d="M4 5h16v12H9l-5 3z" />
            </svg>
            <span>Comment</span>
          </button>

          {isTeacherLesson && onSubmitAssignment ? (
            <button
              type="button"
              className="fb-action-btn primary-action"
              onClick={onSubmitAssignment}
              title={
                hasSubmittedAttempt
                  ? 'Submit another practice video for this teacher reference'
                  : 'Submit your practice video for this teacher reference'
              }
            >
              <svg viewBox="0 0 24 24" role="img" aria-label="↗">
                <path d="M6 18 18 6M8 6h10v10" />
              </svg>
              <span>{hasSubmittedAttempt ? 'Practice Again' : 'Submit Practice'}</span>
            </button>
          ) : isStudentSubmission ? (
            <button
              type="button"
              className={`fb-action-btn ${
                isGradingFailed ? 'danger-action' : isGradingActive ? 'pending-action' : 'score-action'
              }`}
              onClick={() => {
                setCommentsOpen(true);
                if (completedResult || botScore === null) onInspectScore?.(completedResult);
              }}
              title={
                isGradingActive
                  ? `AI grading in progress (${aiJob?.progress ?? 0}%)`
                  : 'View AI grading score, HTML report, and SystemBot feedback'
              }
            >
              {isGradingActive ? (
                <>
                  <span>⏳</span>
                  <span>Grading…</span>
                </>
              ) : resolvedScore !== null ? (
                <>
                  <span>★</span>
                  <span>AI Score: {resolvedScore.toFixed(1)}/100</span>
                </>
              ) : isGradingFailed ? (
                <>
                  <span>⚠</span>
                  <span>Grading Failed</span>
                </>
              ) : (
                <>
                  <span>★</span>
                  <span>AI Score</span>
                </>
              )}
            </button>
          ) : null}
        </div>

        <CommentSection
          session={session}
          postId={post.post_id}
          initialComments={prefetchedComments}
          onCommentCountChange={setCommentCount}
          onOpenProfile={onOpenProfile}
          collapsed={!commentsOpen}
        />
      </div>
    </article>
  );
}
