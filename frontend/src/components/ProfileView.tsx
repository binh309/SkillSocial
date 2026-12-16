import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  changePassword,
  getUserInfo,
  listPosts,
  setBlockUser,
  updateUserProfile,
} from '../api';
import type { AiJobStatus, ChatPartner, PostItem, Session, UserProfileInfo } from '../types';
import { VALIDATION_MESSAGES, validatePassword } from '../utils/validation';
import { PostCard } from './PostCard';
import { UserAvatar, isDisplayableAvatarUrl } from './UserAvatar';

interface ProfileViewProps {
  mode?: 'modal' | 'page';
  session: Session;
  targetUserId: string;
  onClose: () => void;
  onProfileUpdated: (nextUsername?: string, nextAvatar?: string) => void;
  onBlockChanged?: () => void;
  onMessageUser?: (partner: ChatPartner) => void;
  onEditPost?: (post: PostItem) => void;
  onDeletePost?: (post: PostItem) => void;
  onSubmitAssignment?: (post: PostItem) => void;
  onReportPost?: (post: PostItem) => void;
  onInspectScore?: (post: PostItem, result?: AiJobStatus) => void;
  onOpenOtherProfile?: (userId: string) => void;
}

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    return 'Please select a JPEG, PNG, or WebP image.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'Image must be 5 MB or smaller.';
  }
  return null;
}

export function ProfileView({
  mode = 'modal',
  session,
  targetUserId,
  onClose,
  onProfileUpdated,
  onBlockChanged,
  onMessageUser,
  onEditPost,
  onDeletePost,
  onSubmitAssignment,
  onReportPost,
  onInspectScore,
  onOpenOtherProfile,
}: ProfileViewProps) {
  const isOwnProfile = targetUserId === session.id;

  const [profile, setProfile] = useState<UserProfileInfo | null>(null);
  const [userPosts, setUserPosts] = useState<PostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [unavailableReason, setUnavailableReason] = useState('');

  // Own profile inline editors
  const [editingProfile, setEditingProfile] = useState(false);
  const [username, setUsername] = useState('');
  const [description, setDescription] = useState('');
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [coverBroken, setCoverBroken] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [togglingBlock, setTogglingBlock] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadProfileData = useCallback(async () => {
    setLoading(true);
    setError('');
    setUnavailableReason('');
    try {
      const info = await getUserInfo(session.token, isOwnProfile ? undefined : targetUserId);
      setProfile(info);
      setUsername(info.username || '');
      setDescription(info.description || '');

      // Enforce block invisibility (Slide 26): do not load or show posts when blocked
      if (info.isBlocked === '1') {
        setUserPosts([]);
      } else {
        const postsRes = await listPosts(session.token, 0, 20, targetUserId).catch(() => ({
          posts: [],
          lastId: '',
          hasMore: false,
        }));
        setUserPosts(postsRes.posts);
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === '9994') {
        setUnavailableReason(
          'This profile is unavailable due to privacy or block settings.',
        );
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
    void loadProfileData();
  }, [loadProfileData]);

  useEffect(() => {
    if (!avatarFile) {
      setAvatarPreview(null);
      return;
    }
    const url = URL.createObjectURL(avatarFile);
    setAvatarPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [avatarFile]);

  useEffect(() => {
    if (!coverFile) {
      setCoverPreview(null);
      return;
    }
    const url = URL.createObjectURL(coverFile);
    setCoverPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [coverFile]);

  function handleSelectAvatar(file: File | null) {
    setError('');
    if (!file) {
      setAvatarFile(null);
      return;
    }
    const err = validateImageFile(file);
    if (err) {
      setError(`Avatar: ${err}`);
      return;
    }
    setAvatarFile(file);
  }

  function handleSelectCover(file: File | null) {
    setError('');
    if (!file) {
      setCoverFile(null);
      return;
    }
    const err = validateImageFile(file);
    if (err) {
      setError(`Cover image: ${err}`);
      return;
    }
    setCoverFile(file);
  }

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
        ...(avatarFile ? { avatar: avatarFile } : {}),
        ...(coverFile ? { coverImage: coverFile } : {}),
      });
      // set_user_info omits listing/followed counts (defaults to 0); preserve existing counts
      // immediately and refresh authoritative counts from get_user_info.
      setProfile((prev) => ({
        ...updated,
        listing: prev?.listing ?? updated.listing,
        followed: prev?.followed ?? updated.followed,
      }));
      setUserPosts((prev) =>
        prev.map((post) =>
          post.author.id === session.id
            ? {
                ...post,
                author: {
                  ...post.author,
                  username: updated.username || post.author.username,
                  avatar: updated.avatar ?? post.author.avatar,
                },
              }
            : post,
        ),
      );
      setUsername(updated.username || '');
      setDescription(updated.description || '');
      setAvatarFile(null);
      setCoverFile(null);
      setCoverBroken(false);
      setEditingProfile(false);
      setNotice('Profile updated successfully.');
      onProfileUpdated(
        nameChanged ? updated.username : undefined,
        avatarFile ? updated.avatar : undefined,
      );
      void getUserInfo(session.token)
        .then((fresh) => {
          setProfile((prev) => (prev ? { ...prev, ...fresh } : fresh));
        })
        .catch(() => {
          // Keep preserved counts if refresh fails transiently
        });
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
    if (newPassword !== confirmNewPassword) {
      setError('New password and confirmation do not match.');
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
      setConfirmNewPassword('');
      setShowCurrentPw(false);
      setShowNewPw(false);
      setShowConfirmPw(false);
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
      !window.confirm(
        `Block ${profile.username || 'this user'}? You will no longer see their posts or messages.`,
      )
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
      await loadProfileData();
      onBlockChanged?.();
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to update block status.',
      );
    } finally {
      setTogglingBlock(false);
    }
  }

  const isBlockedByViewer = profile?.isBlocked === '1';
  const displayAvatarUrl =
    avatarPreview || (isDisplayableAvatarUrl(profile?.avatar) ? profile!.avatar! : '');
  const displayCoverUrl =
    coverPreview || (isDisplayableAvatarUrl(profile?.coverImage) ? profile!.coverImage! : '');
  const showCoverImg = Boolean(displayCoverUrl) && !coverBroken;

  const profileInner = (
    <>
      <div
        className="profile-cover-banner"
        aria-label="Profile cover"
        style={
          showCoverImg
            ? {
                backgroundImage: `url(${displayCoverUrl})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }
            : undefined
        }
      >
        {showCoverImg && (
          <img
            src={displayCoverUrl}
            alt=""
            aria-hidden="true"
            className="profile-cover-img"
            onError={() => setCoverBroken(true)}
          />
        )}
        {mode === 'page' ? (
          <button
            type="button"
            className="secondary small-btn profile-back-btn"
            onClick={onClose}
            aria-label="Back"
          >
            ← Back
          </button>
        ) : (
          <button
            type="button"
            className="fb-close-btn profile-cover-close"
            onClick={onClose}
            aria-label="Close profile"
          >
            ×
          </button>
        )}
      </div>

      <div className="profile-view-body">
          {error && (
            <div className="alert error" role="alert">
              {error}
            </div>
          )}
          {notice && <div className="alert info">{notice}</div>}

          {loading ? (
            <div className="empty-state compact-empty">Loading profile…</div>
          ) : unavailableReason ? (
            <div className="empty-state compact-empty">
              <h3>Profile Unavailable</h3>
              <p className="helper">{unavailableReason}</p>
            </div>
          ) : profile ? (
            <>
              {/* Overlapping Avatar + Identity + Action Bar */}
              <div className="profile-identity-row">
                <div className="profile-identity-left">
                  <UserAvatar
                    name={profile.username}
                    avatar={displayAvatarUrl}
                    role={profile.role || 'HV'}
                    size="xl"
                    className="profile-overlap-avatar"
                    alt={`${profile.username || 'User'} avatar`}
                  />
                  <div className="profile-hero-meta">
                    <div className="fb-post-name-line">
                      <h2 className="profile-title">
                        {profile.username || 'SkillSocial User'}
                      </h2>
                      <span
                        className={`author-role-tag role-${(profile.role || 'HV').toLowerCase()}`}
                      >
                        {profile.role === 'GV' ? 'Teacher' : 'Student'}
                      </span>
                    </div>
                    {isOwnProfile && profile.phonenumber && (
                      <small className="helper profile-phone-note">
                        Phone: {profile.phonenumber}
                      </small>
                    )}
                  </div>
                </div>

                <div className="button-row">
                  {isOwnProfile ? (
                    <>
                      <button
                        type="button"
                        className="primary small-btn"
                        onClick={() => {
                          setEditingProfile((prev) => !prev);
                          setShowPasswordForm(false);
                          setError('');
                          setNotice('');
                        }}
                      >
                        {editingProfile ? 'Close Editor' : 'Edit Profile'}
                      </button>
                      <button
                        type="button"
                        className="secondary small-btn"
                        onClick={() => {
                          setShowPasswordForm((prev) => !prev);
                          setEditingProfile(false);
                          setError('');
                          setNotice('');
                        }}
                      >
                        {showPasswordForm ? 'Close Password' : 'Change Password'}
                      </button>
                    </>
                  ) : (
                    <>
                      {!isBlockedByViewer && onMessageUser && (
                        <button
                          type="button"
                          className="primary small-btn"
                          onClick={() => {
                            onMessageUser({
                              id: profile.id,
                              username: profile.username || 'SkillSocial User',
                              avatar: profile.avatar || '',
                              role: profile.role,
                            });
                            onClose();
                          }}
                        >
                          💬 Message
                        </button>
                      )}
                      <button
                        type="button"
                        className={isBlockedByViewer ? 'secondary small-btn' : 'danger-ghost small-btn'}
                        disabled={togglingBlock}
                        onClick={() => void handleToggleBlock()}
                      >
                        {togglingBlock
                          ? 'Updating…'
                          : isBlockedByViewer
                            ? 'Unblock User'
                            : 'Block User'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Compact Profile Stat Cards */}
              <div className="profile-stat-grid" aria-label="Profile statistics">
                <div className="profile-stat-card">
                  <strong>{profile.listing || String(userPosts.length)}</strong>
                  <span>Posts</span>
                </div>
                <div className="profile-stat-card">
                  <strong>{profile.followed || '0'}</strong>
                  <span>{profile.role === 'GV' ? 'Students' : 'Courses'}</span>
                </div>
              </div>

              {/* Bio Box */}
              <div className="profile-bio-box">
                <p className="eyebrow">About</p>
                <p className="post-description">
                  {profile.description?.trim() || 'No bio added yet.'}
                </p>
              </div>

              {/* Own Profile Inline Edit / Change Password Forms (No self-delete button per Slide 31) */}
              {isOwnProfile && editingProfile && (
                <form className="profile-password-box" onSubmit={handleSaveProfile} noValidate>
                  <h4>Edit Profile</h4>
                  <label>
                    Username
                    <input
                      type="text"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="e.g., Coach_Linh"
                    />
                    <small className="helper">
                      Letters and underscores only when changing (max 50 characters).
                    </small>
                  </label>
                  <label>
                    Bio / Course Introduction
                    <textarea
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      placeholder="Tell others about your movement style or course…"
                    />
                  </label>
                  <div className="profile-media-upload-grid">
                    <div className="profile-upload-card">
                      <div className="profile-upload-preview">
                        <UserAvatar
                          name={profile.username}
                          avatar={displayAvatarUrl}
                          role={profile.role || 'HV'}
                          size="lg"
                          ariaHidden
                        />
                        <div className="profile-upload-meta">
                          <strong>Profile Photo (Avatar)</strong>
                          <small className="helper" title={avatarFile?.name}>
                            {avatarFile ? avatarFile.name : 'JPEG, PNG, or WebP · max 5 MB'}
                          </small>
                        </div>
                      </div>
                      <div className="profile-upload-actions">
                        <label className="secondary small-btn profile-upload-trigger">
                          <span>{avatarFile ? 'Replace Photo' : 'Choose Photo'}</span>
                          <input
                            type="file"
                            className="sr-only"
                            aria-label="Profile Photo (Avatar)"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={savingProfile}
                            onChange={(event) => {
                              handleSelectAvatar(event.target.files?.[0] || null);
                              event.target.value = '';
                            }}
                          />
                        </label>
                        {avatarFile && (
                          <button
                            type="button"
                            className="file-remove-btn"
                            onClick={() => setAvatarFile(null)}
                            disabled={savingProfile}
                          >
                            Discard
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="profile-upload-card">
                      <div className="profile-upload-preview">
                        <div
                          className="profile-cover-thumb"
                          style={
                            showCoverImg
                              ? {
                                  backgroundImage: `url(${displayCoverUrl})`,
                                  backgroundSize: 'cover',
                                  backgroundPosition: 'center',
                                }
                              : undefined
                          }
                          aria-hidden="true"
                        />
                        <div className="profile-upload-meta">
                          <strong>Cover Image</strong>
                          <small className="helper" title={coverFile?.name}>
                            {coverFile ? coverFile.name : 'JPEG, PNG, or WebP · max 5 MB'}
                          </small>
                        </div>
                      </div>
                      <div className="profile-upload-actions">
                        <label className="secondary small-btn profile-upload-trigger">
                          <span>{coverFile ? 'Replace Cover' : 'Choose Cover'}</span>
                          <input
                            type="file"
                            className="sr-only"
                            aria-label="Cover Image"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={savingProfile}
                            onChange={(event) => {
                              handleSelectCover(event.target.files?.[0] || null);
                              event.target.value = '';
                            }}
                          />
                        </label>
                        {coverFile && (
                          <button
                            type="button"
                            className="file-remove-btn"
                            onClick={() => setCoverFile(null)}
                            disabled={savingProfile}
                          >
                            Discard
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="button-row profile-form-actions">
                    <button
                      type="button"
                      className="secondary small-btn"
                      onClick={() => {
                        setEditingProfile(false);
                        setAvatarFile(null);
                        setCoverFile(null);
                      }}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="primary small-btn" disabled={savingProfile}>
                      {savingProfile ? 'Saving…' : 'Save Profile'}
                    </button>
                  </div>
                </form>
              )}

              {isOwnProfile && showPasswordForm && (
                <form className="profile-password-box" onSubmit={handleChangePassword} noValidate>
                  <h4>Change Password</h4>
                  <label>
                    Current Password
                    <div className="pw-input-wrap">
                      <input
                        type={showCurrentPw ? 'text' : 'password'}
                        value={currentPassword}
                        onChange={(event) => setCurrentPassword(event.target.value)}
                        placeholder="6–10 alphanumeric characters"
                        autoComplete="current-password"
                      />
                      <button
                        type="button"
                        className="pw-toggle-btn"
                        aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                        onClick={() => setShowCurrentPw((v) => !v)}
                      >
                        {showCurrentPw ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </label>
                  <label>
                    New Password
                    <div className="pw-input-wrap">
                      <input
                        type={showNewPw ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                        placeholder="6–10 alphanumeric characters"
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        className="pw-toggle-btn"
                        aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                        onClick={() => setShowNewPw((v) => !v)}
                      >
                        {showNewPw ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <small className="helper">
                      Must be 6–10 letters/numbers and different from your current password.
                    </small>
                  </label>
                  <label>
                    Confirm New Password
                    <div className="pw-input-wrap">
                      <input
                        type={showConfirmPw ? 'text' : 'password'}
                        value={confirmNewPassword}
                        onChange={(event) => setConfirmNewPassword(event.target.value)}
                        placeholder="Re-enter your new password"
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        className="pw-toggle-btn"
                        aria-label={
                          showConfirmPw
                            ? 'Hide confirm new password'
                            : 'Show confirm new password'
                        }
                        onClick={() => setShowConfirmPw((v) => !v)}
                      >
                        {showConfirmPw ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </label>
                  <div className="button-row profile-form-actions">
                    <button
                      type="button"
                      className="secondary small-btn"
                      onClick={() => {
                        setShowPasswordForm(false);
                        setCurrentPassword('');
                        setNewPassword('');
                        setConfirmNewPassword('');
                      }}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="primary small-btn" disabled={savingPassword}>
                      {savingPassword ? 'Updating…' : 'Update Password'}
                    </button>
                  </div>
                </form>
              )}

              {isOwnProfile && (
                <p className="helper profile-policy-note">
                  Self-account deletion is disabled per course policy. Contact an administrator if
                  account removal is needed.
                </p>
              )}

              {/* User's Posts Section (hidden when blocked per Slide 26) */}
              <section className="profile-posts-section">
                <h3>Posts ({isBlockedByViewer ? 0 : userPosts.length})</h3>
                {isBlockedByViewer ? (
                  <div className="empty-state compact-empty">
                    You have blocked this user. Unblock them to view their posts or send messages.
                  </div>
                ) : userPosts.length === 0 ? (
                  <div className="empty-state compact-empty">No posts published yet.</div>
                ) : (
                  <div className="fb-feed-list">
                    {userPosts.map((post) => {
                      const isTeacherPost = post.author.role === 'GV' && !post.exercise_id;
                      const isPostOwner = post.author.id === session.id;
                      return (
                        <PostCard
                          key={post.post_id}
                          session={session}
                          post={post}
                          onEdit={
                            isPostOwner && onEditPost
                              ? () => {
                                  onClose();
                                  onEditPost(post);
                                }
                              : undefined
                          }
                          onDelete={
                            session.role === 'HV' && isPostOwner && onDeletePost
                              ? () => {
                                  onDeletePost(post);
                                  setUserPosts((prev) =>
                                    prev.filter((item) => item.post_id !== post.post_id),
                                  );
                                }
                              : undefined
                          }
                          onSubmitAssignment={
                            session.role === 'HV' && isTeacherPost && onSubmitAssignment
                              ? () => {
                                  onClose();
                                  onSubmitAssignment(post);
                                }
                              : undefined
                          }
                          onReport={
                            !isPostOwner && onReportPost
                              ? () => {
                                  onClose();
                                  onReportPost(post);
                                }
                              : undefined
                          }
                          onInspectScore={
                            Boolean(post.exercise_id) && onInspectScore
                              ? (result) => {
                                  onClose();
                                  onInspectScore(post, result);
                                }
                              : undefined
                          }
                          onOpenProfile={(nextId) => {
                            if (nextId !== targetUserId) {
                              onOpenOtherProfile?.(nextId);
                            }
                          }}
                          onMessageAuthor={
                            !isPostOwner && onMessageUser
                              ? () => {
                                  onMessageUser({
                                    id: post.author.id,
                                    username: post.author.username || 'SkillSocial User',
                                    avatar: post.author.avatar || '',
                                    role: post.author.role,
                                  });
                                  onClose();
                                }
                              : undefined
                          }
                        />
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          ) : null}
      </div>
    </>
  );

  if (mode === 'page') {
    return (
      <section className="profile-page-shell" aria-label="User Profile View">
        <div className="profile-page-card">{profileInner}</div>
      </section>
    );
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="User Profile View"
      onClick={onClose}
    >
      <div className="modal-card profile-view-modal" onClick={(event) => event.stopPropagation()}>
        {profileInner}
      </div>
    </div>
  );
}
