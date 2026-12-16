import { useCallback, useEffect, useState } from 'react';
import { ApiError, getBlockedUsers, setBlockUser } from '../api';
import type { BlockedUserItem, Session } from '../types';
import { VALIDATION_MESSAGES } from '../utils/validation';
import { UserAvatar } from './UserAvatar';

interface BlockedUsersModalProps {
  session: Session;
  onClose: () => void;
  onChanged: () => void;
}

export function BlockedUsersModal({ session, onClose, onChanged }: BlockedUsersModalProps) {
  const [users, setUsers] = useState<BlockedUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const loadBlocked = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setUsers(await getBlockedUsers(session.token));
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to load blocked users.',
      );
    } finally {
      setLoading(false);
    }
  }, [session.token]);

  useEffect(() => {
    void loadBlocked();
  }, [loadBlocked]);

  async function handleUnblock(userId: string) {
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setUnblockingId(userId);
    setError('');
    try {
      await setBlockUser(session.token, userId, '1');
      setUsers((prev) => prev.filter((u) => u.id !== userId));
      onChanged();
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to unblock this user.',
      );
    } finally {
      setUnblockingId(null);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Blocked users"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <p className="eyebrow">Privacy</p>
            <h3>Blocked Users ({users.length})</h3>
          </div>
          <button type="button" className="fb-close-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}

        {loading ? (
          <p className="helper">Loading blocked users…</p>
        ) : users.length === 0 ? (
          <div className="empty-state compact-empty blocked-empty-state">
            <span className="blocked-empty-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <circle cx="12" cy="12" r="9" />
                <path d="m6.5 6.5 11 11" />
              </svg>
            </span>
            <strong>No blocked users</strong>
            <p className="helper">
              You haven&apos;t blocked anyone yet. Users you block will appear here.
            </p>
          </div>
        ) : (
          <ul className="roster-list">
            {users.map((user) => (
              <li key={user.id} className="roster-item blocked-user-row">
                <div className="course-person">
                  <UserAvatar name={user.name} avatar={user.avatar} size="sm" ariaHidden />
                  <strong>{user.name || 'SkillSocial User'}</strong>
                  <small>Blocked user</small>
                </div>
                <button
                  type="button"
                  className="secondary small-btn"
                  disabled={unblockingId === user.id}
                  onClick={() => void handleUnblock(user.id)}
                >
                  {unblockingId === user.id ? 'Unblocking…' : 'Unblock'}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
