import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ApiError, changePassword, getUserInfo, setBlockUser, updateUserProfile } from '../api';
import type { Session, UserProfileInfo } from '../types';
import { VALIDATION_MESSAGES, validatePassword } from '../utils/validation';

interface ProfileModalProps {
  session: Session;
  targetUserId: string;
  onClose: () => void;
  onProfileUpdated: (nextUsername?: string) => void;
  onBlockChanged?: () => void;
}

function getInitials(name?: string): string {
  const cleaned = (name || 'U').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function ProfileModal({
  session,
  targetUserId,
  onClose,
  onProfileUpdated,
  onBlockChanged,
}: ProfileModalProps) {
  const isOwnProfile = targetUserId === session.id;

  const [profile, setProfile] = useState<UserProfileInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailableReason, setUnavailableReason] = useState('');

  // Edit profile form (own profile)
  const [username, setUsername] = useState('');
  const [description, setDescription] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password form (own profile)
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  // Block toggle (other user's profile)
  const [togglingBlock, setTogglingBlock] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    setUnavailableReason('');
    try {
      const info = await getUserInfo(session.token, isOwnProfile ? undefined : targetUserId);
      setProfile(info);
      setUsername(info.username || '');
      setDescription(info.description || '');
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === '9994') {
        setUnavailableReason('This profile is unavailable due to privacy or block settings.');
      } else {
        setError(
          cause instanceof ApiError || cause instanceof Error
            ? cause.message
            : 'Unable to load profile.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [isOwnProfile, session.token, targetUserId]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  async function handleSaveProfile(event: FormEvent) {
    event.preventDefault();
    setError('');
    setNotice('');

    const trimmedName = username.trim();
    const nameChanged = Boolean(profile && trimmedName !== (profile.username || '').trim());

    if (nameChanged) {
      if (!trimmedName) {
        setError('Username cannot be empty.');
        return;
      }
      if (!/^[a-zA-Z_][a-zA-Z_]*$/.test(trimmedName) || trimmedName.length > 50) {
        setError(
          'Username can only contain letters and underscores (no spaces or special characters) and must start with a letter or underscore.',
        );
        return;
      }
    }

    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setSavingProfile(true);
    try {
      const updated = await updateUserProfile(session.token, {
        ...(nameChanged ? { username: trimmedName } : {}),
        description,
      });
      setProfile(updated);
      setUsername(updated.username || '');
      setDescription(updated.description || '');
      setNotice('Profile updated successfully.');
      onProfileUpdated(nameChanged ? updated.username : undefined);
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to update profile.',
      );
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(event: FormEvent) {
    event.preventDefault();
    setError('');
    setNotice('');

    const oldErr = validatePassword(currentPassword, profile?.phonenumber);
    if (oldErr) {
      setError(`Current password: ${oldErr}`);
      return;
    }
    const newErr = validatePassword(newPassword, profile?.phonenumber);
    if (newErr) {
      setError(`New password: ${newErr}`);
      return;
    }
    if (currentPassword === newPassword) {
      setError('New password must be different from your current password.');
      return;
    }

    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setSavingPassword(true);
    try {
      await changePassword(session.token, currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setShowPasswordForm(false);
      setNotice('Password changed successfully.');
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to change password.',
      );
    } finally {
      setSavingPassword(false);
    }
  }

  async function handleToggleBlock() {
    if (!profile || isOwnProfile) return;
    const isCurrentlyBlocked = profile.isBlocked === '1';
    if (
      !isCurrentlyBlocked &&
      !window.confirm(`Block ${profile.username || 'this user'}? You will no longer see their posts.`)
    ) {
      return;
    }
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setTogglingBlock(true);
    setError('');
    setNotice('');
    try {
      await setBlockUser(session.token, profile.id, isCurrentlyBlocked ? '1' : '0');
      setNotice(isCurrentlyBlocked ? 'User unblocked.' : 'User blocked.');
      await loadProfile();
      onBlockChanged?.();
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to update block setting.',
      );
    } finally {
      setTogglingBlock(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="User Profile"
      onClick={onClose}
    >
      <div
        className="modal-card profile-modal profile-view-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div
          className="profile-cover-banner"
          aria-label="Profile cover"
          style={
            profile?.coverImage
              ? { backgroundImage: `url(${profile.coverImage})`, backgroundSize: 'cover', backgroundPosition: 'center' }
              : undefined
          }
        >
          <button
            type="button"
            className="fb-close-btn profile-cover-close"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="profile-view-body">

        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}
        {notice && <div className="alert info">{notice}</div>}

        {loading ? (
          <div className="empty-state compact-empty">Loading profile information…</div>
        ) : unavailableReason ? (
          <div className="empty-state compact-empty">{unavailableReason}</div>
        ) : profile ? (
          <>
            <div className="profile-hero-card profile-identity-row">
              <div
                className={`fb-avatar lg profile-overlap-avatar role-${(profile.role || 'HV').toLowerCase()}`}
              >
                {getInitials(profile.username)}
              </div>
              <div className="profile-hero-meta">
                <div className="fb-post-name-line">
                  <strong>{profile.username || 'SkillSocial User'}</strong>
                  <span className={`author-role-tag role-${(profile.role || 'HV').toLowerCase()}`}>
                    {profile.role === 'GV' ? 'Teacher' : 'Student'}
                  </span>
                </div>
                {profile.phonenumber && (
                  <small className="helper">Phone: {profile.phonenumber}</small>
                )}
                <div className="profile-stats-inline">
                  <span>
                    <strong>{profile.listing || '0'}</strong> Posts
                  </span>
                  <span>·</span>
                  <span>
                    <strong>{profile.followed || '0'}</strong>{' '}
                    {profile.role === 'GV' ? 'Students' : 'Courses'}
                  </span>
                  {!isOwnProfile && profile.isRelated === '1' && (
                    <>
                      <span>·</span>
                      <span className="status-pill enrolled">Connected in Course</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {isOwnProfile ? (
              <div className="profile-sections">
                <form onSubmit={handleSaveProfile} noValidate>
                  <label>
                    Username (letters &amp; underscores only if changing)
                    <input
                      type="text"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="e.g., Coach_Linh"
                    />
                  </label>
                  <label>
                    Bio / Course introduction
                    <textarea
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      placeholder="Tell others about your dance style or course…"
                    />
                  </label>
                  <div className="button-row">
                    <button type="submit" className="primary small-btn" disabled={savingProfile}>
                      {savingProfile ? 'Saving…' : 'Save Profile'}
                    </button>
                    <button
                      type="button"
                      className="secondary small-btn"
                      onClick={() => {
                        setShowPasswordForm((prev) => !prev);
                        setError('');
                        setNotice('');
                      }}
                    >
                      {showPasswordForm ? 'Hide Password Form' : 'Change Password'}
                    </button>
                  </div>
                </form>

                {showPasswordForm && (
                  <form className="profile-password-box" onSubmit={handleChangePassword} noValidate>
                    <h4>Change Password</h4>
                    <label>
                      Current password
                      <input
                        type="password"
                        value={currentPassword}
                        onChange={(event) => setCurrentPassword(event.target.value)}
                        placeholder="6–10 alphanumeric characters"
                        autoComplete="current-password"
                      />
                    </label>
                    <label>
                      New password
                      <input
                        type="password"
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        placeholder="6–10 alphanumeric characters"
                        autoComplete="new-password"
                      />
                    </label>
                    <button type="submit" className="primary small-btn" disabled={savingPassword}>
                      {savingPassword ? 'Updating…' : 'Update Password'}
                    </button>
                  </form>
                )}

                <p className="helper profile-policy-note">
                  Account deletion is disabled for self-service; contact your course administrator
                  for account changes.
                </p>
              </div>
            ) : (
              <div className="profile-sections">
                <div className="profile-bio-box">
                  <p className="eyebrow">About</p>
                  <p className="post-description">
                    {profile.description?.trim() || 'No bio added yet.'}
                  </p>
                </div>
                <div className="button-row">
                  <button
                    type="button"
                    className={profile.isBlocked === '1' ? 'secondary small-btn' : 'danger-ghost small-btn'}
                    disabled={togglingBlock}
                    onClick={() => void handleToggleBlock()}
                  >
                    {togglingBlock
                      ? 'Updating…'
                      : profile.isBlocked === '1'
                        ? 'Unblock User'
                        : 'Block User'}
                  </button>
                </div>
              </div>
            )}
          </>
        ) : null}
        </div>
      </div>
    </div>
  );
}
