import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  createAdminUser,
  deleteAdminUser,
  deletePost,
  getListCourses,
  getListReports,
  getPostById,
  listAdminUsers,
  listPosts,
  updateAdminUser,
} from '../api';
import {
  SYSTEM_BOT_USER_ID,
  type AdminUserRecord,
  type CourseListingItem,
  type PostItem,
  type ReportRecord,
  type Role,
  type Session,
  type UserAccountStatus,
} from '../types';
import {
  VALIDATION_MESSAGES,
  validatePassword,
  validatePhone,
} from '../utils/validation';
import { DualVideoPlayer } from './DualVideoPlayer';
import { UserAvatar } from './UserAvatar';

interface AdminPanelProps {
  session: Session;
  onDataChanged?: () => void;
}

type AdminSection = 'reports' | 'users' | 'courses';

export type ReportTextStatus = 'PENDING' | 'RESOLVED' | null;

export interface ParsedReportMeta {
  status: ReportTextStatus;
  cleanSubject: string;
  cleanDetails: string;
}

export interface ReportSummaryCounts {
  total: number;
  pending: number;
  resolved: number;
  unclassified: number;
  hasExplicitStatus: boolean;
  needsAttentionCount: number;
}

export function formatUserRole(role: Role): 'Admin' | 'Teacher' | 'Student' {
  if (role === 'ADMIN') return 'Admin';
  if (role === 'GV') return 'Teacher';
  return 'Student';
}

export function roleSearchText(role: Role): string {
  if (role === 'ADMIN') return 'admin administrator';
  if (role === 'GV') return 'teacher gv';
  return 'student hv';
}

export function parseReportMeta(report: Pick<ReportRecord, 'subject' | 'details'>): ParsedReportMeta {
  const subject = (report.subject || '').trim();
  const details = (report.details || '').trim();

  let status: ReportTextStatus = null;
  if (/^\[pending\]/i.test(subject) || /^status:\s*pending\b/i.test(details)) {
    status = 'PENDING';
  } else if (/^\[resolved\]/i.test(subject) || /^status:\s*resolved\b/i.test(details)) {
    status = 'RESOLVED';
  }

  const cleanSubject = status
    ? subject.replace(/^\[(pending|resolved)\]\s*/i, '').trim() || subject
    : subject;
  const cleanDetails = status
    ? details.replace(/^status:\s*(pending|resolved)\s*[—–-]\s*/i, '').trim() || details
    : details;

  return { status, cleanSubject, cleanDetails };
}

export function summarizeReports(reports: Pick<ReportRecord, 'subject' | 'details'>[]): ReportSummaryCounts {
  let pending = 0;
  let resolved = 0;
  let unclassified = 0;

  for (const report of reports) {
    const { status } = parseReportMeta(report);
    if (status === 'PENDING') pending += 1;
    else if (status === 'RESOLVED') resolved += 1;
    else unclassified += 1;
  }

  const hasExplicitStatus = pending > 0 || resolved > 0;
  return {
    total: reports.length,
    pending,
    resolved,
    unclassified,
    hasExplicitStatus,
    needsAttentionCount: pending + unclassified,
  };
}

interface UserFormState {
  mode: 'create' | 'edit';
  context: 'user' | 'course';
  id?: string;
  username: string;
  phonenumber: string;
  password: string;
  role: Role;
  status: UserAccountStatus;
  description: string;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function AdminPanel({ session, onDataChanged }: AdminPanelProps) {
  const [section, setSection] = useState<AdminSection>('reports');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [reportsPermissionNote, setReportsPermissionNote] = useState('');

  // Core datasets
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [courseListings, setCourseListings] = useState<CourseListingItem[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);

  // Search filters
  const [userSearch, setUserSearch] = useState('');
  const [courseSearch, setCourseSearch] = useState('');

  // Inspect reported post modal
  const [inspectingReport, setInspectingReport] = useState<ReportRecord | null>(null);
  const [inspectedPost, setInspectedPost] = useState<PostItem | null>(null);
  const [loadingInspectedPost, setLoadingInspectedPost] = useState(false);

  // Create / Edit User or Course modal
  const [userModal, setUserModal] = useState<UserFormState | null>(null);
  const [savingForm, setSavingForm] = useState(false);
  const [formError, setFormError] = useState('');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    function handleOutsideClick(event: MouseEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setOpenMenuId(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpenMenuId(null);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuId]);

  useEffect(() => {
    if (!inspectingReport && !userModal) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      if (inspectingReport) {
        setInspectingReport(null);
        setInspectedPost(null);
      } else if (userModal && !savingForm) {
        setUserModal(null);
      }
    }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [inspectingReport, userModal, savingForm]);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError('');
    setReportsPermissionNote('');
    try {
      const [usersRes, postsRes, coursesRes, reportsRes] = await Promise.all([
        listAdminUsers(session.token),
        listPosts(session.token, 0, 100).catch(() => ({ posts: [], lastId: '', hasMore: false })),
        getListCourses(session.token, 0, 100).catch(() => []),
        getListReports(session.token, 0, 50).catch((cause) => {
          if (cause instanceof ApiError && cause.code === '1009') {
            setReportsPermissionNote(
              'Viewing reported posts requires an Admin account.',
            );
            return [];
          }
          throw cause;
        }),
      ]);

      setUsers(usersRes);
      setPosts(postsRes.posts);
      setCourseListings(coursesRes);
      setReports(reportsRes);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [session.token]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  // Derived metrics & filtered views
  const nonSystemUsers = useMemo(
    () => users.filter((u) => u.id !== SYSTEM_BOT_USER_ID),
    [users],
  );

  const teacherCourses = useMemo(() => {
    const lessonCountByTeacher = new Map<string, number>();
    for (const listing of courseListings) {
      lessonCountByTeacher.set(
        listing.course_id,
        (lessonCountByTeacher.get(listing.course_id) || 0) + 1,
      );
    }
    return nonSystemUsers
      .filter((u) => u.role === 'GV')
      .map((teacher) => ({
        ...teacher,
        lessonCount: lessonCountByTeacher.get(teacher.id) || 0,
      }));
  }, [courseListings, nonSystemUsers]);

  const activeCoursesCount = useMemo(
    () => teacherCourses.filter((c) => c.status === 'ACTIVE').length,
    [teacherCourses],
  );

  const adminCount = useMemo(
    () => nonSystemUsers.filter((u) => u.role === 'ADMIN').length,
    [nonSystemUsers],
  );
  const teacherCount = useMemo(
    () => nonSystemUsers.filter((u) => u.role === 'GV').length,
    [nonSystemUsers],
  );
  const studentCount = useMemo(
    () => nonSystemUsers.filter((u) => u.role === 'HV').length,
    [nonSystemUsers],
  );

  const reportSummary = useMemo(() => summarizeReports(reports), [reports]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return nonSystemUsers;
    return nonSystemUsers.filter((u) => {
      const roleLabel = roleSearchText(u.role);
      return (
        (u.username || '').toLowerCase().includes(q) ||
        u.phonenumber.toLowerCase().includes(q) ||
        roleLabel.includes(q) ||
        u.status.toLowerCase().includes(q)
      );
    });
  }, [nonSystemUsers, userSearch]);

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return teacherCourses;
    return teacherCourses.filter(
      (c) =>
        (c.username || '').toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q) ||
        c.phonenumber.toLowerCase().includes(q) ||
        c.status.toLowerCase().includes(q),
    );
  }, [courseSearch, teacherCourses]);

  // Actions
  async function handleInspectReport(report: ReportRecord) {
    setInspectingReport(report);
    setInspectedPost(null);
    setLoadingInspectedPost(true);
    try {
      const fullPost = await getPostById(session.token, report.post.id);
      if (fullPost) {
        setInspectedPost(fullPost);
      } else {
        setInspectedPost({
          post_id: report.post.id,
          described: report.post.content || '',
          video: report.post.media.map((url, idx) => ({
            url,
            thumb: '',
            side: idx === 0 ? 'left' : 'right',
          })),
          left_video: report.post.media[0] || null,
          right_video: report.post.media[1] || null,
          created: report.created,
          comment: '0',
          like: '0',
          exercise_id: '',
          author: {
            id: '',
            username: 'Post Author',
            avatar: '',
            role: 'HV',
          },
        });
      }
    } catch {
      setInspectedPost(null);
    } finally {
      setLoadingInspectedPost(false);
    }
  }

  async function handleDeleteReportedPost(postId: string) {
    if (!window.confirm('Delete this reported post permanently?')) return;
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setBusyId(postId);
    setError('');
    setNotice('');
    try {
      await deletePost(session.token, postId);
      setNotice('Reported post deleted successfully.');
      if (inspectingReport?.post.id === postId) {
        setInspectingReport(null);
        setInspectedPost(null);
      }
      await loadAdminData();
      onDataChanged?.();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  function openCreateModal(context: 'user' | 'course') {
    setFormError('');
    setUserModal({
      mode: 'create',
      context,
      username: '',
      phonenumber: '',
      password: '',
      role: context === 'course' ? 'GV' : 'HV',
      status: 'ACTIVE',
      description: '',
    });
  }

  function openEditModal(user: AdminUserRecord, context: 'user' | 'course') {
    setFormError('');
    setUserModal({
      mode: 'edit',
      context,
      id: user.id,
      username: user.username || '',
      phonenumber: user.phonenumber,
      password: '',
      role: user.role,
      status: user.status,
      description: user.description || '',
    });
  }

  async function handleSaveUserModal(event: FormEvent) {
    event.preventDefault();
    if (!userModal) return;
    setFormError('');

    const phoneErr = validatePhone(userModal.phonenumber);
    if (phoneErr) {
      setFormError(phoneErr);
      return;
    }

    if (userModal.mode === 'create' || userModal.password.trim()) {
      const pwErr = validatePassword(userModal.password, userModal.phonenumber);
      if (pwErr) {
        setFormError(pwErr);
        return;
      }
    }

    if (!navigator.onLine) {
      setFormError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setSavingForm(true);
    try {
      if (userModal.mode === 'create') {
        await createAdminUser(session.token, {
          phonenumber: userModal.phonenumber,
          password: userModal.password,
          role: userModal.role,
          username: userModal.username,
          description: userModal.description,
        });
        setNotice(
          userModal.context === 'course'
            ? 'New teacher course created successfully.'
            : 'New user created successfully.',
        );
      } else if (userModal.id) {
        await updateAdminUser(session.token, userModal.id, {
          phonenumber: userModal.phonenumber.trim(),
          role: userModal.role,
          status: userModal.status,
          username: userModal.username.trim(),
          description: userModal.description.trim(),
          ...(userModal.password.trim() ? { password: userModal.password } : {}),
        });
        setNotice(
          userModal.context === 'course'
            ? 'Course updated successfully.'
            : 'User record updated successfully.',
        );
      }
      setUserModal(null);
      await loadAdminData();
      onDataChanged?.();
    } catch (cause) {
      setFormError(errorMessage(cause));
    } finally {
      setSavingForm(false);
    }
  }

  async function handleToggleUserStatus(user: AdminUserRecord) {
    if (user.id === session.id) {
      setError('You cannot lock your own currently signed-in account.');
      return;
    }
    const nextStatus: UserAccountStatus = user.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE';
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setBusyId(user.id);
    setError('');
    setNotice('');
    try {
      await updateAdminUser(session.token, user.id, { status: nextStatus });
      setNotice(
        nextStatus === 'LOCKED'
          ? `Locked account ${user.username || user.phonenumber}.`
          : `Unlocked account ${user.username || user.phonenumber}.`,
      );
      await loadAdminData();
      onDataChanged?.();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteUser(user: AdminUserRecord, label: 'user' | 'course') {
    if (user.id === session.id) {
      setError('You cannot delete your own currently signed-in account.');
      return;
    }
    if (
      !window.confirm(
        `Permanently remove ${label} "${user.username || user.phonenumber}"? This action cannot be undone.`,
      )
    ) {
      return;
    }
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setBusyId(user.id);
    setError('');
    setNotice('');
    try {
      await deleteAdminUser(session.token, user.id);
      setNotice(`Removed ${label} "${user.username || user.phonenumber}".`);
      await loadAdminData();
      onDataChanged?.();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusyId(null);
    }
  }

  const inspectingMeta = useMemo(
    () => (inspectingReport ? parseReportMeta(inspectingReport) : null),
    [inspectingReport],
  );

  const isEditingSelf =
    userModal?.mode === 'edit' && Boolean(userModal.id) && userModal.id === session.id;

  return (
    <section className="admin-shell" aria-label="Admin Dashboard">
      <div className="panel admin-header-panel">
        <div className="section-heading">
          <div>
            <h2>Admin Dashboard</h2>
            <p className="admin-subtitle">
              Moderate reported posts and manage platform users and courses.
            </p>
          </div>
          <button
            type="button"
            className="secondary small-btn"
            disabled={loading}
            onClick={() => void loadAdminData()}
          >
            {loading ? 'Refreshing…' : 'Refresh Data'}
          </button>
        </div>

      </div>
        {/* Overview KPI Cards */}
        <div className="admin-kpi-grid">
          <div className="admin-kpi-card">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2 M12 10a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" /></svg>
            <span className="admin-kpi-label">Total Users</span>
            <strong className="admin-kpi-value">{nonSystemUsers.length}</strong>
            <small className="helper">
              {adminCount > 0
                ? `${adminCount} ${adminCount === 1 ? 'Admin' : 'Admins'} · ${teacherCount} Teachers · ${studentCount} Students`
                : `${teacherCount} Teachers · ${studentCount} Students`}
            </small>
          </div>
          <div className="admin-kpi-card">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5z M8 9h8m-8 5h8" /></svg>
            <span className="admin-kpi-label">Total Posts</span>
            <strong className="admin-kpi-value">{posts.length}</strong>
            <small className="helper">Lessons &amp; practice submissions</small>
          </div>
          <div className="admin-kpi-card">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3z M12 7v14" /></svg>
            <span className="admin-kpi-label">Active Courses</span>
            <strong className="admin-kpi-value">{activeCoursesCount}</strong>
            <small className="helper">Of {teacherCourses.length} total courses</small>
          </div>
          <div className={`admin-kpi-card ${reportSummary.needsAttentionCount > 0 ? 'has-alerts' : ''}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V3h14l-3 5 3 5H5" /></svg>
            <span className="admin-kpi-label">Reported Posts</span>
            <strong className="admin-kpi-value">{reportSummary.total}</strong>
            <small className="helper">
              {reportSummary.total === 0
                ? 'No reports in queue'
                : reportSummary.hasExplicitStatus
                  ? `${reportSummary.pending} pending · ${reportSummary.resolved} resolved${
                      reportSummary.unclassified > 0
                        ? ` · ${reportSummary.unclassified} uncategorized`
                        : ''
                    }`
                  : `${reportSummary.total} ${reportSummary.total === 1 ? 'report' : 'reports'} recorded`}
            </small>
          </div>
        </div>

      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {notice && <div className="alert info">{notice}</div>}

      {/* Section Tabs */}
      <div className="panel admin-body-panel">
        <div className="admin-toolbar">
          <div className="fb-filter-pills" role="tablist" aria-label="Admin sections">
            <button
              type="button"
              role="tab"
              aria-selected={section === 'reports'}
              className={`fb-filter-pill ${section === 'reports' ? 'active' : ''}`}
              onClick={() => setSection('reports')}
            >
              Reported Posts ({reports.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'users'}
              className={`fb-filter-pill ${section === 'users' ? 'active' : ''}`}
              onClick={() => setSection('users')}
            >
              Users ({nonSystemUsers.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === 'courses'}
              className={`fb-filter-pill ${section === 'courses' ? 'active' : ''}`}
              onClick={() => setSection('courses')}
            >
              Courses ({teacherCourses.length})
            </button>
          </div>

          {section === 'users' && (
            <div className="admin-toolbar-right">
              <input
                type="search"
                className="admin-search-input"
                value={userSearch}
                onChange={(event) => setUserSearch(event.target.value)}
                placeholder="Search users by name, phone, role…"
                aria-label="Search users"
              />
              <button
                type="button"
                className="primary small-btn"
                onClick={() => openCreateModal('user')}
              >
                + Create User
              </button>
            </div>
          )}

          {section === 'courses' && (
            <div className="admin-toolbar-right">
              <input
                type="search"
                className="admin-search-input"
                value={courseSearch}
                onChange={(event) => setCourseSearch(event.target.value)}
                placeholder="Search courses by teacher or bio…"
                aria-label="Search courses"
              />
              <button
                type="button"
                className="primary small-btn"
                onClick={() => openCreateModal('course')}
              >
                + Create Course
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="empty-state compact-empty">Loading administration records…</div>
        ) : section === 'reports' ? (
          reportsPermissionNote ? (
            <div className="alert info">{reportsPermissionNote}</div>
          ) : reports.length === 0 ? (
            <div className="empty-state compact-empty">
              No reported posts in the moderation queue.
            </div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Reporter</th>
                    <th>Reason &amp; Details</th>
                    <th>Post Preview</th>
                    <th>Reported On</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((report) => {
                    const meta = parseReportMeta(report);
                    const reporterName = report.reporter.username || 'User';
                    return (
                      <tr key={report.id}>
                        <td>
                          <div className="admin-user-cell">
                            <UserAvatar
                              name={reporterName}
                              avatar={report.reporter.avatar}
                              size="sm"
                              ariaHidden
                            />
                            <div className="admin-user-cell-meta">
                              <strong>{reporterName}</strong>
                              <small className="table-sub">ID: {report.reporter.id.slice(0, 8)}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="admin-report-reason-head">
                            {meta.status && (
                              <span
                                className={`admin-report-status ${
                                  meta.status === 'PENDING' ? 'is-pending' : 'is-resolved'
                                }`}
                              >
                                {meta.status === 'PENDING' ? 'Pending' : 'Resolved'}
                              </span>
                            )}
                            <strong>{meta.cleanSubject}</strong>
                          </div>
                          <p className="table-excerpt">{meta.cleanDetails}</p>
                        </td>
                        <td>
                          <p className="table-excerpt">
                            {report.post.content || '(Video post with no caption)'}
                          </p>
                          <small className="table-sub">
                            Post ID: {report.post.id.slice(0, 8)} · {report.post.media.length}{' '}
                            {report.post.media.length === 1 ? 'video' : 'videos'}
                          </small>
                        </td>
                        <td className="admin-date-cell">{formatDate(report.created)}</td>
                        <td>
                          <div className="button-row admin-row-actions">
                            <button
                              type="button"
                              className="secondary small-btn"
                              onClick={() => void handleInspectReport(report)}
                            >
                              Inspect Post
                            </button>
                            <button
                              type="button"
                              className="danger-ghost small-btn"
                              disabled={busyId === report.post.id}
                              onClick={() => void handleDeleteReportedPost(report.post.id)}
                            >
                              {busyId === report.post.id ? 'Deleting…' : 'Delete Post'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : section === 'users' ? (
          filteredUsers.length === 0 ? (
            <div className="empty-state compact-empty">No matching users found.</div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Phone</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Joined</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.map((user) => {
                    const isSelf = user.id === session.id;
                    const displayName = user.username || 'Unnamed User';
                    const menuKey = `user:${user.id}`;
                    const menuOpen = openMenuId === menuKey;
                    return (
                      <tr key={user.id}>
                        <td>
                          <div className="admin-user-cell">
                            <UserAvatar
                              name={displayName}
                              avatar={user.avatar}
                              role={user.role}
                              size="sm"
                              ariaHidden
                            />
                            <div className="admin-user-cell-meta">
                              <span className="admin-user-name-row">
                                <strong>{displayName}</strong>
                                {isSelf && <span className="table-you-tag">You</span>}
                              </span>
                              <small className="table-sub">ID: {user.id.slice(0, 8)}</small>
                            </div>
                          </div>
                        </td>
                        <td className="admin-mono-cell">{user.phonenumber}</td>
                        <td>
                          <span className={`author-role-tag role-${user.role.toLowerCase()}`}>
                            {formatUserRole(user.role)}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`status-pill ${
                              user.status === 'ACTIVE' ? 'enrolled' : 'locked'
                            }`}
                          >
                            {user.status === 'ACTIVE' ? 'Active' : 'Locked'}
                          </span>
                        </td>
                        <td className="admin-date-cell">{formatDate(user.createdAt)}</td>
                        <td>
                          <div
                            className="button-row admin-row-actions"
                            ref={menuOpen ? menuContainerRef : undefined}
                          >
                            <button
                              type="button"
                              className="secondary small-btn"
                              onClick={() => {
                                setOpenMenuId(null);
                                openEditModal(user, 'user');
                              }}
                            >
                              Edit
                            </button>
                            <div className="admin-action-menu-wrap">
                              <button
                                type="button"
                                className="secondary small-btn admin-menu-trigger"
                                aria-label={`More actions for ${displayName}`}
                                aria-haspopup="menu"
                                aria-expanded={menuOpen}
                                disabled={busyId === user.id}
                                onClick={() => setOpenMenuId(menuOpen ? null : menuKey)}
                              >
                                ⋯
                              </button>
                              {menuOpen && (
                                <div className="admin-action-menu" role="menu">
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="admin-action-menuitem"
                                    disabled={isSelf || busyId === user.id}
                                    title={isSelf ? 'You cannot lock your own account' : undefined}
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      void handleToggleUserStatus(user);
                                    }}
                                  >
                                    {user.status === 'ACTIVE' ? 'Lock' : 'Unlock'}
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="admin-action-menuitem is-danger"
                                    disabled={isSelf || busyId === user.id}
                                    title={isSelf ? 'You cannot delete your own account' : undefined}
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      void handleDeleteUser(user, 'user');
                                    }}
                                  >
                                    Delete
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : filteredCourses.length === 0 ? (
          <div className="empty-state compact-empty">No matching courses found.</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Course / Instructor</th>
                  <th>Description</th>
                  <th>Lessons</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredCourses.map((course) => {
                  const isSelf = course.id === session.id;
                  const displayName = course.username || 'Unnamed Teacher';
                  const menuKey = `course:${course.id}`;
                  const menuOpen = openMenuId === menuKey;
                  return (
                    <tr key={course.id}>
                      <td>
                        <div className="admin-user-cell">
                          <UserAvatar
                            name={displayName}
                            avatar={course.avatar}
                            role={course.role}
                            size="sm"
                            ariaHidden
                          />
                          <div className="admin-user-cell-meta">
                            <strong>{displayName}</strong>
                            <small className="table-sub">{course.phonenumber}</small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <p className="table-excerpt">
                          {course.description || 'No course description provided.'}
                        </p>
                      </td>
                      <td>
                        <strong>{course.lessonCount}</strong>
                      </td>
                      <td>
                        <span
                          className={`status-pill ${
                            course.status === 'ACTIVE' ? 'enrolled' : 'locked'
                          }`}
                        >
                          {course.status === 'ACTIVE' ? 'Active' : 'Locked'}
                        </span>
                      </td>
                      <td>
                        <div
                          className="button-row admin-row-actions"
                          ref={menuOpen ? menuContainerRef : undefined}
                        >
                          <button
                            type="button"
                            className="secondary small-btn"
                            onClick={() => {
                              setOpenMenuId(null);
                              openEditModal(course, 'course');
                            }}
                          >
                            Edit Course
                          </button>
                          <div className="admin-action-menu-wrap">
                            <button
                              type="button"
                              className="secondary small-btn admin-menu-trigger"
                              aria-label={`More actions for ${displayName}`}
                              aria-haspopup="menu"
                              aria-expanded={menuOpen}
                              disabled={busyId === course.id}
                              onClick={() => setOpenMenuId(menuOpen ? null : menuKey)}
                            >
                              ⋯
                            </button>
                            {menuOpen && (
                              <div className="admin-action-menu" role="menu">
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="admin-action-menuitem"
                                  disabled={isSelf || busyId === course.id}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    void handleToggleUserStatus(course);
                                  }}
                                >
                                  {course.status === 'ACTIVE' ? 'Lock' : 'Unlock'}
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="admin-action-menuitem is-danger"
                                  disabled={isSelf || busyId === course.id}
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    void handleDeleteUser(course, 'course');
                                  }}
                                >
                                  Remove
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inspect Reported Post Modal */}
      {inspectingReport && inspectingMeta && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Inspect Reported Post"
          onClick={() => {
            setInspectingReport(null);
            setInspectedPost(null);
          }}
        >
          <div
            className="modal-card admin-inspect-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-head admin-inspect-head">
              <div className="admin-inspect-title-wrap">
                <div className="admin-report-reason-head">
                  {inspectingMeta.status && (
                    <span
                      className={`admin-report-status ${
                        inspectingMeta.status === 'PENDING' ? 'is-pending' : 'is-resolved'
                      }`}
                    >
                      {inspectingMeta.status === 'PENDING' ? 'Pending' : 'Resolved'}
                    </span>
                  )}
                  <span className="admin-inspect-eyebrow">Reported Post Inspection</span>
                </div>
                <h3>{inspectingMeta.cleanSubject}</h3>
              </div>
              <button
                type="button"
                className="fb-close-btn"
                onClick={() => {
                  setInspectingReport(null);
                  setInspectedPost(null);
                }}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="admin-inspect-scroll">
              <div className="admin-report-callout">
                <div className="admin-report-callout-meta">
                  <strong>Reported by {inspectingReport.reporter.username || 'User'}</strong>
                  <span className="helper">{formatDate(inspectingReport.created)}</span>
                </div>
                <p>{inspectingMeta.cleanDetails}</p>
              </div>

              {loadingInspectedPost ? (
                <div className="empty-state compact-empty">Loading post content…</div>
              ) : inspectedPost ? (
                <div className="admin-inspect-body">
                  <p className="post-description">
                    {inspectedPost.described || '(No caption)'}
                  </p>
                  <div className="fb-post-media">
                    <DualVideoPlayer post={inspectedPost} />
                  </div>
                </div>
              ) : (
                <div className="empty-state compact-empty">
                  Post content could not be loaded (it may have already been removed).
                </div>
              )}
            </div>

            <div className="button-row modal-actions admin-inspect-footer">
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setInspectingReport(null);
                  setInspectedPost(null);
                }}
              >
                Close
              </button>
              <button
                type="button"
                className="danger-ghost"
                disabled={busyId === inspectingReport.post.id}
                onClick={() => void handleDeleteReportedPost(inspectingReport.post.id)}
              >
                {busyId === inspectingReport.post.id ? 'Deleting…' : 'Delete Post'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit User or Course Modal */}
      {userModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={userModal.mode === 'create' ? 'Create record' : 'Edit record'}
          onClick={() => !savingForm && setUserModal(null)}
        >
          <div className="modal-card" onClick={(event) => event.stopPropagation()}>
            <div className="modal-head">
              <div>
                <p className="eyebrow">
                  {userModal.context === 'course' ? 'Course Management' : 'User Management'}
                </p>
                <h3>
                  {userModal.mode === 'create'
                    ? userModal.context === 'course'
                      ? 'Create New Teacher Course'
                      : 'Create New User'
                    : userModal.context === 'course'
                      ? 'Edit Course'
                      : 'Edit User'}
                </h3>
              </div>
              <button
                type="button"
                className="fb-close-btn"
                onClick={() => !savingForm && setUserModal(null)}
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveUserModal} noValidate>
              <label>
                {userModal.context === 'course' ? 'Course / Instructor Name' : 'Full Name / Username'}
                <input
                  type="text"
                  value={userModal.username}
                  onChange={(event) =>
                    setUserModal((prev) =>
                      prev ? { ...prev, username: event.target.value } : prev,
                    )
                  }
                  placeholder={
                    userModal.context === 'course'
                      ? 'e.g., Contemporary Dance — Coach Minh'
                      : 'e.g., Minh Anh'
                  }
                />
              </label>

              <label>
                Phone Number
                <input
                  type="tel"
                  value={userModal.phonenumber}
                  onChange={(event) =>
                    setUserModal((prev) =>
                      prev ? { ...prev, phonenumber: event.target.value } : prev,
                    )
                  }
                  placeholder="10 digits starting with 0"
                />
              </label>

              <label>
                {userModal.mode === 'create'
                  ? 'Password'
                  : 'New Password (leave blank to keep current)'}
                <input
                  type="password"
                  value={userModal.password}
                  onChange={(event) =>
                    setUserModal((prev) =>
                      prev ? { ...prev, password: event.target.value } : prev,
                    )
                  }
                  placeholder="6–10 alphanumeric characters"
                />
              </label>

              <div className="admin-form-two-col">
                <label>
                  Role
                  <select
                    value={userModal.role}
                    disabled={isEditingSelf}
                    onChange={(event) =>
                      setUserModal((prev) =>
                        prev ? { ...prev, role: event.target.value as Role } : prev,
                      )
                    }
                  >
                    <option value="HV">Student (HV)</option>
                    <option value="GV">Teacher (GV)</option>
                    <option value="ADMIN">Admin (ADMIN)</option>
                  </select>
                </label>

                {userModal.mode === 'edit' && (
                  <label>
                    Account Status
                    <select
                      value={userModal.status}
                      disabled={isEditingSelf}
                      onChange={(event) =>
                        setUserModal((prev) =>
                          prev
                            ? { ...prev, status: event.target.value as UserAccountStatus }
                            : prev,
                        )
                      }
                    >
                      <option value="ACTIVE">Active</option>
                      <option value="LOCKED">Locked</option>
                    </select>
                  </label>
                )}
              </div>

              {isEditingSelf && (
                <p className="helper">
                  You cannot change your own role or lock your own account.
                </p>
              )}

              <label>
                {userModal.context === 'course' ? 'Course Description' : 'Bio / Notes (optional)'}
                <textarea
                  value={userModal.description}
                  onChange={(event) =>
                    setUserModal((prev) =>
                      prev ? { ...prev, description: event.target.value } : prev,
                    )
                  }
                  placeholder="Short bio or course overview…"
                />
              </label>

              {formError && (
                <div className="alert error" role="alert">
                  {formError}
                </div>
              )}

              <div className="button-row modal-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={savingForm}
                  onClick={() => setUserModal(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="primary" disabled={savingForm}>
                  {savingForm
                    ? 'Saving…'
                    : userModal.mode === 'create'
                      ? 'Create'
                      : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
