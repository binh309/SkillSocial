import { FormEvent, useState } from 'react';
import { ApiError, editPost } from '../api';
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

interface EditPostModalProps {
  session: Session;
  post: PostItem;
  onClose: () => void;
  onSaved: (postId: string, videoChanged: boolean) => void;
}

export function EditPostModal({ session, post, onClose, onSaved }: EditPostModalProps) {
  const [description, setDescription] = useState(post.described || '');
  const [left, setLeft] = useState<File | null>(null);
  const [right, setRight] = useState<File | null>(null);
  const [leftMetaErr, setLeftMetaErr] = useState<string | null>(null);
  const [rightMetaErr, setRightMetaErr] = useState<string | null>(null);
  const [removeSide, setRemoveSide] = useState<'' | 'L' | 'R'>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const existingLeft = Boolean(post.left_video) || post.video.some((v) => v.side === 'left');
  const existingRight = Boolean(post.right_video) || post.video.some((v) => v.side === 'right');
  const wordCount = countWords(description);
  const leftErr = validateVideoFile(left) || leftMetaErr;
  const rightErr = validateVideoFile(right) || rightMetaErr;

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

  function insertEmoticon(emo: string) {
    setDescription((prev) => (prev.trimEnd() ? `${prev.trimEnd()} ${emo} ` : `${emo} `));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');

    const wordErr = validateWordLimit(description);
    if (wordErr) {
      setError(wordErr);
      return;
    }

    if (leftErr || rightErr) {
      setError(leftErr || rightErr || VALIDATION_MESSAGES.VIDEO_TOO_LARGE);
      return;
    }

    const nextL = Boolean(left) || (existingLeft && removeSide !== 'L');
    const nextR = Boolean(right) || (existingRight && removeSide !== 'R');
    if (!nextL && !nextR) {
      setError('A post must keep at least one video angle.');
      return;
    }

    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setSubmitting(true);
    try {
      const videoChanged = Boolean(left || right || removeSide);
      const result = await editPost({
        token: session.token,
        id: post.post_id,
        described: description,
        videoIndices: removeSide || undefined,
        left,
        right,
      });
      onSaved(result.id, videoChanged);
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to save post changes.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Post"
      onClick={onClose}
    >
      <div className="modal-card submit-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">
              {post.author.role === 'GV' ? 'Teacher Reference' : 'Student Submission'}
            </p>
            <h3>Edit Post</h3>
          </div>
          <button type="button" className="fb-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <VideoFields
            left={left}
            right={right}
            existingLeft={existingLeft}
            existingRight={existingRight}
            leftError={leftErr}
            rightError={rightErr}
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
              placeholder="Update your post description…"
            />
          </label>

          <EmoticonBar onInsert={insertEmoticon} />

          {existingLeft && existingRight && (
            <label>
              Remove an existing angle (optional)
              <select
                value={removeSide}
                onChange={(event) => setRemoveSide(event.target.value as '' | 'L' | 'R')}
              >
                <option value="">Keep both Left &amp; Right views</option>
                <option value="L">Remove Left View (keep Right)</option>
                <option value="R">Remove Right View (keep Left)</option>
              </select>
            </label>
          )}

          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}

          <div className="button-row modal-actions">
            <button type="button" className="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="primary" disabled={submitting || wordCount > MAX_WORDS}>
              {submitting ? 'Saving Changes…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
