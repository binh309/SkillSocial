import { FormEvent, useRef, useState } from 'react';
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

interface PostComposerModalProps {
  session: Session;
  availableReferences: PostItem[];
  onClose: () => void;
  onCreated: (postId: string) => void;
}

export function PostComposerModal({
  session,
  availableReferences,
  onClose,
  onCreated,
}: PostComposerModalProps) {
  const [description, setDescription] = useState('');
  const [selectedRefId, setSelectedRefId] = useState(
    session.role === 'HV' ? availableReferences[0]?.post_id || '' : '',
  );
  const [left, setLeft] = useState<File | null>(null);
  const [right, setRight] = useState<File | null>(null);
  const [leftMetaErr, setLeftMetaErr] = useState<string | null>(null);
  const [rightMetaErr, setRightMetaErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState('');

  const wordCount = countWords(description);
  const selectedRef = availableReferences.find((item) => item.post_id === selectedRefId) || null;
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

  function friendlySubmitError(cause: unknown, fallback: string): string {
    if (cause instanceof ApiError || cause instanceof Error) {
      if (/fetch failed|failed to fetch/i.test(cause.message)) {
        return 'Unable to upload your video right now. Please check your connection and try again.';
      }
      return cause.message;
    }
    return fallback;
  }

  function insertEmoticon(emo: string) {
    setDescription((prev) => (prev.trimEnd() ? `${prev.trimEnd()} ${emo} ` : `${emo} `));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting || submittingRef.current) return;
    setError('');

    const wordErr = validateWordLimit(description);
    if (wordErr) {
      setError(wordErr);
      return;
    }

    if (leftSizeErr || rightSizeErr) {
      setError(leftSizeErr || rightSizeErr || VALIDATION_MESSAGES.VIDEO_TOO_LARGE);
      return;
    }

    if (!left && !right) {
      setError('Please select at least one video file (Left View or Right View).');
      return;
    }

    if (session.role === 'HV' && !selectedRef) {
      setError('Please choose a Teacher Reference lesson to submit against.');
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
        described:
          description.trim() ||
          (session.role === 'GV' ? 'New teacher reference lesson' : 'Student practice submission'),
        left,
        right,
        courseId: session.role === 'GV' ? session.id : selectedRef?.author.id,
        exerciseId: session.role === 'HV' ? selectedRef?.post_id : undefined,
        referencePostId: session.role === 'HV' ? selectedRef?.post_id : undefined,
      });
      onCreated(result.id);
    } catch (cause) {
      setError(friendlySubmitError(cause, 'Unable to publish post.'));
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
      aria-label="Create Post"
      onClick={onClose}
    >
      <div className="modal-card submit-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">
              {session.role === 'GV' ? 'Teacher Reference' : 'Student Submission'}
            </p>
            <h3>
              {session.role === 'GV' ? 'Create Reference Lesson' : 'Submit Practice Video'}
            </h3>
          </div>
          <button type="button" className="fb-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <details className="camera-tips-banner">
          <summary>Camera &amp; Recording Tips</summary>
          <ul>
            <li>Keep your full body visible inside the frame.</li>
            <li>Use a steady tripod and clear front lighting.</li>
            <li>Record 10–120 seconds (MP4/MOV/WebM, max 100 MB).</li>
            <li>Add Left + Right angles for dual-view sync and higher accuracy.</li>
          </ul>
        </details>

        <form onSubmit={handleSubmit} noValidate>
          {session.role === 'HV' && (
            <div className="ref-selector-block">
              <label>
                Target Teacher Reference Lesson
                <select
                  value={selectedRefId}
                  onChange={(event) => setSelectedRefId(event.target.value)}
                  disabled={submitting}
                >
                  {availableReferences.length === 0 ? (
                    <option value="">No teacher reference lessons available yet</option>
                  ) : (
                    availableReferences.map((ref) => (
                      <option key={ref.post_id} value={ref.post_id}>
                        {ref.author.username || 'Teacher'} —{' '}
                        {(ref.described || 'Reference lesson').slice(0, 90)}
                        {(ref.described || '').length > 90 ? '…' : ''}
                      </option>
                    ))
                  )}
                </select>
              </label>
              {selectedRef && (
                <div className="ref-lesson-preview" aria-label="Selected reference lesson">
                  <strong>{selectedRef.author.username || 'Teacher'}</strong>
                  <p>{selectedRef.described || 'Reference lesson'}</p>
                </div>
              )}
            </div>
          )}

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
              <span>Description</span>
              <span className={`word-counter ${wordCount > MAX_WORDS ? 'over' : ''}`}>
                {wordCount}/{MAX_WORDS} words
              </span>
            </span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={
                session.role === 'GV'
                  ? 'Describe the routine or movement sequence (course #hashtags are auto-attached)…'
                  : 'Share notes about your practice attempt…'
              }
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
            <button
              type="submit"
              className="primary"
              disabled={submitting || wordCount > MAX_WORDS || (session.role === 'HV' && !selectedRef)}
            >
              {submitting
                ? 'Publishing…'
                : session.role === 'GV'
                  ? 'Publish Reference'
                  : 'Submit Practice'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
