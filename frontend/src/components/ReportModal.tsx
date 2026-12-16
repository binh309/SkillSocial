import { FormEvent, useState } from 'react';
import { ApiError, reportPost } from '../api';
import type { PostItem, Session } from '../types';
import { VALIDATION_MESSAGES } from '../utils/validation';

interface ReportModalProps {
  session: Session;
  post: PostItem;
  onClose: () => void;
  onReported: () => void;
}

const REPORT_SUBJECTS = [
  'Inappropriate content',
  'Video is not a dance/movement practice clip',
  'Spam or misleading content',
  'Course community guideline violation',
];

export function ReportModal({ session, post, onClose, onReported }: ReportModalProps) {
  const [subject, setSubject] = useState(REPORT_SUBJECTS[0]);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');

    if (!subject.trim()) {
      setError('Please select a reason for reporting.');
      return;
    }
    if (!details.trim()) {
      setError('Please provide brief details about the issue.');
      return;
    }
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setSubmitting(true);
    try {
      await reportPost(session.token, post.post_id, subject, details);
      onReported();
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to submit report.',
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
      aria-label="Report post"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">Report Post</p>
            <h3>Report post by {post.author.username || 'User'}</h3>
          </div>
          <button type="button" className="fb-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <label>
            Reason
            <select value={subject} onChange={(event) => setSubject(event.target.value)}>
              {REPORT_SUBJECTS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>

          <label>
            Details
            <textarea
              value={details}
              onChange={(event) => setDetails(event.target.value)}
              placeholder="Briefly explain why you are reporting this post…"
            />
          </label>

          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}

          <div className="button-row modal-actions">
            <button type="submit" className="primary" disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit Report'}
            </button>
            <button type="button" className="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
