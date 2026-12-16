import { FormEvent, useMemo, useRef, useState } from 'react';
import { ApiError, createPost } from '../api';
import type { PostItem, Session } from '../types';
import {
  MAX_WORDS,
  VALIDATION_MESSAGES,
  countWords,
  validateVideoFile,
  validateVideoMetadata,
  validateWordLimit,
} from '../utils/validation';
import { EmoticonBar } from './EmoticonBar';
import { VideoFields } from './VideoFields';

interface SubmitAssignmentModalProps {
  session: Session;
  referencePost: PostItem;
  onClose: () => void;
  onSubmitted: (newPostId: string) => void;
}

function sanitizeTagToken(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_]+/gu, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 32) || 'lesson';
}

function buildAutoHashtagPreview(referencePost: PostItem): string[] {
  const tags: string[] = [];
  const existingTags = (referencePost.described || '').match(/#[\p{L}\p{N}_]+/gu) || [];
  for (const tag of existingTags.slice(0, 3)) {
    const normalized = tag.toLowerCase();
    if (!tags.includes(normalized)) tags.push(normalized);
  }

  const courseTag = `#course_${sanitizeTagToken(
    referencePost.author.username || referencePost.author.id.slice(0, 8),
  )}`;
  const exTag = `#ex_${sanitizeTagToken(referencePost.post_id.slice(0, 8))}`;

  if (!tags.some((t) => t.startsWith('#course_'))) {
    tags.unshift(courseTag);
  }
  if (existingTags.length === 0 && !tags.includes(exTag)) {
    tags.push(exTag);
  }
  return tags;
}

export function SubmitAssignmentModal({
  session,
  referencePost,
  onClose,
  onSubmitted,
}: SubmitAssignmentModalProps) {
  const [description, setDescription] = useState('');
  const [left, setLeft] = useState<File | null>(null);
  const [right, setRight] = useState<File | null>(null);
  const [leftMetaErr, setLeftMetaErr] = useState<string | null>(null);
  const [rightMetaErr, setRightMetaErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState('');

  const autoHashtags = useMemo(() => buildAutoHashtagPreview(referencePost), [referencePost]);
  const combinedPreviewCount = useMemo(
    () => countWords(`${autoHashtags.join(' ')} ${description}`),
    [autoHashtags, description],
  );
  const noteWordCount = countWords(description);
  const isOverLimit = combinedPreviewCount > MAX_WORDS;
  const leftSizeErr = validateVideoFile(left) || leftMetaErr;
  const rightSizeErr = validateVideoFile(right) || rightMetaErr;

  function handleLeftChange(file: File | null) {
    setLeft(file);
    setLeftMetaErr(null);
    if (file) {
      void validateVideoMetadata(file).then((msg) => {
        setLeftMetaErr(msg);
      });
    }
  }

  function handleRightChange(file: File | null) {
    setRight(file);
    setRightMetaErr(null);
    if (file) {
      void validateVideoMetadata(file).then((msg) => {
        setRightMetaErr(msg);
      });
    }
  }

  function friendlySubmitError(cause: unknown): string {
    if (cause instanceof ApiError || cause instanceof Error) {
      if (/fetch failed|failed to fetch/i.test(cause.message)) {
        return 'Unable to upload your practice video right now. Please check your connection and try again.';
      }
      return cause.message;
    }
    return 'Unable to submit practice video. Please try again.';
  }

  function insertEmoticon(emo: string) {
    setDescription((prev) => (prev.trimEnd() ? `${prev.trimEnd()} ${emo} ` : `${emo} `));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting || submittingRef.current) return;
    setError('');

    const wordError = validateWordLimit(`${autoHashtags.join(' ')} ${description}`);
    if (wordError) {
      setError(wordError);
      return;
    }

    if (!left && !right) {
      setError('Please choose at least one practice video (Left View or Right View).');
      return;
    }

    if (leftSizeErr || rightSizeErr) {
      setError(leftSizeErr || rightSizeErr || VALIDATION_MESSAGES.VIDEO_TOO_LARGE);
      return;
    }

    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const result = await createPost({
        token: session.token,
        described: description.trim() || 'Student practice submission',
        left,
        right,
        courseId: referencePost.author.id,
        exerciseId: referencePost.post_id,
        referencePostId: referencePost.post_id,
      });
      onSubmitted(result.id);
    } catch (cause) {
      setError(friendlySubmitError(cause));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Submit Practice"
      onClick={onClose}
    >
      <div className="modal-card submit-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">Submit Practice · AI 3D Grading</p>
            <h3>Reference by {referencePost.author.username || 'Teacher'}</h3>
          </div>
          <button type="button" className="fb-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <p className="helper modal-ref-excerpt">
          {referencePost.described.slice(0, 140)}
          {referencePost.described.length > 140 ? '…' : ''}
        </p>

        <details className="camera-tips-banner">
          <summary>Camera &amp; Recording Tips</summary>
          <ul>
            <li>Keep your full body visible inside the frame.</li>
            <li>Use a steady tripod and clear front lighting.</li>
            <li>Record 10–120 seconds (MP4/MOV/WebM, max 100 MB).</li>
            <li>Add Left + Right angles for dual-view sync and higher accuracy.</li>
          </ul>
        </details>

        <div className="auto-hashtag-box" aria-label="Auto-attached course and exercise hashtags">
          <span className="helper">Auto-attached course &amp; exercise hashtags (read-only):</span>
          <div className="hashtag-chip-row">
            {autoHashtags.map((tag) => (
              <span key={tag} className="hashtag-chip">
                {tag}
              </span>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <VideoFields
            left={left}
            right={right}
            uploading={submitting}
            leftError={leftSizeErr}
            rightError={rightSizeErr}
            onLeft={handleLeftChange}
            onRight={handleRightChange}
          />

          <label>
            <span className="label-row">
              <span>Practice notes (optional)</span>
              <span className={`word-counter ${isOverLimit ? 'over' : ''}`}>
                {noteWordCount}/{MAX_WORDS} words (total with tags: {combinedPreviewCount}/{MAX_WORDS})
              </span>
            </span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Share what you focused on during this practice attempt…"
            />
          </label>

          <EmoticonBar onInsert={insertEmoticon} />

          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}

          <div className="button-row modal-actions">
            <button type="button" className="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="primary" disabled={submitting || isOverLimit}>
              {submitting ? 'Uploading & Grading…' : 'Submit Practice for AI Grading'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
