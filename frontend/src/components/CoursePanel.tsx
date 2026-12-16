import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiError,
  approveEnrollment,
  getListCourses,
  getListStudents,
  getRequestedEnrollments,
  getStudentCourses,
  getUserInfo,
  listPosts,
  requestCourseEnrollment,
  updateUserProfile,
} from '../api';
import type {
  ChatPartner,
  CourseListingItem,
  EnrolledCourseItem,
  EnrollmentRequestItem,
  PostItem,
  Session,
  StudentRosterItem,
} from '../types';
import { VALIDATION_MESSAGES } from '../utils/validation';
import { PostCard } from './PostCard';
import { UserAvatar } from './UserAvatar';

interface CoursePanelProps {
  session: Session;
  posts: PostItem[];
  selectedCourseId?: string | null;
  onSelectCourse?: (courseId: string, courseName?: string) => void;
  onClearCourse?: () => void;
  onStartCreateLesson?: () => void;
  onCourseUpdated?: () => void;
  onSubmitAssignment?: (post: PostItem) => void;
  refreshKey?: number;
  onEditPost?: (post: PostItem) => void;
  onReportPost?: (post: PostItem) => void;
  onOpenProfile?: (userId: string) => void;
  onMessageUser?: (partner: ChatPartner) => void;
}

interface ActiveCourseLessons {
  courseId: string;
  courseName: string;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Unable to load course data.';
}

function CourseBookIcon() {
  return (
    <span className="course-icon-badge" aria-hidden="true">
      <svg viewBox="0 0 24 24"><path d="M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3z M12 7v14" /></svg>
    </span>
  );
}

function splitDescriptionAndTags(raw: string): { text: string; tags: string[] } {
  const tags: string[] = [];
  const matches = raw.match(/#[\p{L}\p{N}_]+/gu) || [];
  for (const tag of matches) {
    if (!tags.includes(tag)) tags.push(tag);
  }
  const text = raw.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/\s{2,}/g, ' ').trim();
  return { text: text || raw, tags };
}

function formatShortDate(raw: string): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function CoursePanel({
  session,
  posts,
  selectedCourseId,
  onSelectCourse,
  onClearCourse,
  onStartCreateLesson,
  onCourseUpdated,
  onSubmitAssignment,
  refreshKey = 0,
  onEditPost,
  onReportPost,
  onOpenProfile,
  onMessageUser,
}: CoursePanelProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Inline Course Lessons View state (Slides 6 & 27)
  const [activeCourse, setActiveCourse] = useState<ActiveCourseLessons | null>(null);
  const [courseLessons, setCourseLessons] = useState<PostItem[]>([]);
  const [loadingLessons, setLoadingLessons] = useState(false);

  const submittedExerciseIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of posts) {
      if (p.author.id === session.id && p.exercise_id) {
        ids.add(p.exercise_id);
      }
    }
    return ids;
  }, [posts, session.id]);

  const [availableCourses, setAvailableCourses] = useState<CourseListingItem[]>([]);
  const [enrolledCourses, setEnrolledCourses] = useState<EnrolledCourseItem[]>([]);
  const [requestingId, setRequestingId] = useState<string | null>(null);

  const [pendingRequests, setPendingRequests] = useState<EnrollmentRequestItem[]>([]);
  const [students, setStudents] = useState<StudentRosterItem[]>([]);
  const [handlingStudentId, setHandlingStudentId] = useState<string | null>(null);
  const [courseName, setCourseName] = useState(session.username || '');
  const [courseDesc, setCourseDesc] = useState('');
  const [savingCourse, setSavingCourse] = useState(false);
  const [editingCourseInfo, setEditingCourseInfo] = useState(false);

  const teacherHasPublishedCourse = useMemo(
    () =>
      session.role === 'GV' &&
      (posts.some((p) => p.author.id === session.id) || Boolean(courseDesc.trim())),
    [posts, session.id, session.role, courseDesc],
  );

  const teacherLessonCount = useMemo(
    () =>
      session.role === 'GV'
        ? posts.filter((p) => p.author.id === session.id && p.author.role === 'GV' && !p.exercise_id)
            .length
        : 0,
    [posts, session.id, session.role],
  );

  const uniqueEnrolledCourses = useMemo(() => {
    const map = new Map<string, EnrolledCourseItem>();
    for (const item of enrolledCourses) {
      if (!map.has(item.id)) map.set(item.id, item);
    }
    return Array.from(map.values());
  }, [enrolledCourses]);

  const uniqueCourses = useMemo(() => {
    const enrolledIds = new Set(uniqueEnrolledCourses.map((course) => course.id));
    const map = new Map<string, CourseListingItem>();
    for (const item of availableCourses) {
      if (
        item.is_enrolled !== '1' &&
        !enrolledIds.has(item.course_id) &&
        !map.has(item.course_id)
      ) {
        map.set(item.course_id, item);
      }
    }
    return Array.from(map.values());
  }, [availableCourses, uniqueEnrolledCourses]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (session.role === 'HV') {
        const [allCourses, myCourses] = await Promise.all([
          getListCourses(session.token),
          getStudentCourses(session.token, session.id),
        ]);
        setAvailableCourses(allCourses);
        setEnrolledCourses(myCourses);
      } else {
        const [requests, roster, profile] = await Promise.all([
          getRequestedEnrollments(session.token),
          getListStudents(session.token),
          getUserInfo(session.token).catch(() => null),
        ]);
        setPendingRequests(requests);
        setStudents(roster);
        if (profile) {
          setCourseName(profile.username || session.username || '');
          setCourseDesc(profile.description || '');
        }
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setLoading(false);
    }
  }, [session.id, session.role, session.token, session.username]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCourseLessons = useCallback(
    async (courseId: string, label: string, notifyRouter = true) => {
      if (notifyRouter && onSelectCourse && selectedCourseId !== courseId) {
        onSelectCourse(courseId, label);
      }
      setActiveCourse({ courseId, courseName: label || 'Teacher Course' });
      setLoadingLessons(true);
      setError('');
      try {
        const res = await listPosts(session.token, 0, 50, courseId);
        const refs = res.posts.filter((p) => p.author.role === 'GV' && !p.exercise_id);
        setCourseLessons(refs);
        if (refs[0]?.author.username && (!label || label === 'Teacher Course')) {
          setActiveCourse({ courseId, courseName: refs[0].author.username });
        }
      } catch (cause) {
        // Fallback to cached/loaded posts belonging to this teacher if offline
        const localRefs = posts.filter(
          (p) => p.author.id === courseId && p.author.role === 'GV' && !p.exercise_id,
        );
        setCourseLessons(localRefs);
        if (localRefs.length === 0) {
          setError(errorMessage(cause));
        }
      } finally {
        setLoadingLessons(false);
      }
    },
    [onSelectCourse, posts, selectedCourseId, session.token],
  );

  // Sync URL-controlled selectedCourseId -> activeCourse (single source of truth when routed)
  useEffect(() => {
    if (selectedCourseId === undefined) return;
    if (!selectedCourseId) {
      setActiveCourse(null);
      setCourseLessons([]);
      setError('');
      return;
    }
    const matchedEnrolled = enrolledCourses.find((c) => c.id === selectedCourseId);
    const matchedListing = availableCourses.find((c) => c.course_id === selectedCourseId);
    const resolvedName =
      matchedListing?.username ||
      matchedEnrolled?.name ||
      (selectedCourseId === session.id ? courseName || session.username : '') ||
      'Teacher Course';

    if (activeCourse?.courseId !== selectedCourseId) {
      void openCourseLessons(selectedCourseId, resolvedName, false);
    } else if (
      resolvedName !== 'Teacher Course' &&
      activeCourse.courseName === 'Teacher Course'
    ) {
      setActiveCourse({ courseId: selectedCourseId, courseName: resolvedName });
    }
  }, [
    activeCourse?.courseId,
    activeCourse?.courseName,
    availableCourses,
    courseName,
    enrolledCourses,
    openCourseLessons,
    selectedCourseId,
    session.id,
    session.username,
  ]);

  // Refresh course stats & currently opened Course Lessons when a post/lesson is created or updated
  useEffect(() => {
    if (refreshKey <= 0) return;
    void loadData();
    if (activeCourse?.courseId) {
      void openCourseLessons(activeCourse.courseId, activeCourse.courseName, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  async function handleRequestCourse(courseId: string) {
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setRequestingId(courseId);
    setError('');
    setNotice('');
    try {
      await requestCourseEnrollment(session.token, courseId, session.id);
      setAvailableCourses((prev) =>
        prev.map((course) =>
          course.course_id === courseId ? { ...course, is_requested: '1' } : course,
        ),
      );
      setNotice('Enrollment request sent. Waiting for teacher approval.');
      await loadData();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setRequestingId(null);
    }
  }

  async function handleApprove(studentId: string, accept: '0' | '1') {
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setHandlingStudentId(studentId);
    setError('');
    setNotice('');
    try {
      await approveEnrollment(session.token, studentId, accept);
      setNotice(
        accept === '1'
          ? 'Student approved and added to your course.'
          : 'Enrollment request declined.',
      );
      await loadData();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setHandlingStudentId(null);
    }
  }

  async function handleSaveCourse(event: FormEvent) {
    event.preventDefault();
    if (!courseName.trim()) {
      setError('Course or instructor name is required.');
      return;
    }
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setSavingCourse(true);
    setError('');
    setNotice('');
    try {
      await updateUserProfile(session.token, {
        username: courseName.trim(),
        description: courseDesc.trim(),
      });
      setEditingCourseInfo(false);
      setNotice(
        teacherHasPublishedCourse
          ? 'Course details updated.'
          : 'Your course is initialized (1 course per Teacher). Post your first reference lesson to publish it.',
      );
      await loadData();
      onCourseUpdated?.();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSavingCourse(false);
    }
  }

  // Inline Course Lessons View (Slides 6 & 27)
  if (activeCourse) {
    const isOwnCourse = session.role === 'GV' && activeCourse.courseId === session.id;
    return (
      <section className="course-lessons-view" aria-label="Course Lessons View">
        <div className="panel course-lessons-header">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Course Lessons</p>
              <h2>
                {activeCourse.courseName} · {courseLessons.length}{' '}
                {courseLessons.length === 1 ? 'Lesson' : 'Lessons'}
              </h2>
            </div>
            <div className="button-row">
              {isOwnCourse && onStartCreateLesson && (
                <button
                  type="button"
                  className="primary small-btn"
                  onClick={onStartCreateLesson}
                >
                  + Create Reference Lesson
                </button>
              )}
              <button
                type="button"
                className="secondary small-btn"
                onClick={() => void openCourseLessons(activeCourse.courseId, activeCourse.courseName)}
              >
                Refresh
              </button>
              <button
                type="button"
                className="secondary small-btn"
                onClick={() => {
                  setActiveCourse(null);
                  setCourseLessons([]);
                  setError('');
                  onClearCourse?.();
                }}
              >
                ← Back to Courses
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="alert error" role="alert">
            {error}
          </div>
        )}

        {loadingLessons ? (
          <div className="empty-state">Loading course reference lessons…</div>
        ) : courseLessons.length === 0 ? (
          <div className="empty-state">
            No reference lessons have been published in this course yet.
          </div>
        ) : (
          <div className="course-lessons-feed">
            {courseLessons.map((lesson) => {
              const isPostOwner = lesson.author.id === session.id;
              return (
                <PostCard
                  key={lesson.post_id}
                  session={session}
                  post={lesson}
                  hasSubmittedAttempt={
                    session.role === 'HV' && submittedExerciseIds.has(lesson.post_id)
                  }
                  onSubmitAssignment={
                    session.role === 'HV' && onSubmitAssignment
                      ? () => onSubmitAssignment(lesson)
                      : undefined
                  }
                  onEdit={isPostOwner && onEditPost ? () => onEditPost(lesson) : undefined}
                  onReport={!isPostOwner && onReportPost ? () => onReportPost(lesson) : undefined}
                  onOpenProfile={onOpenProfile}
                  onMessageAuthor={
                    !isPostOwner && onMessageUser
                      ? () =>
                          onMessageUser({
                            id: lesson.author.id,
                            username: lesson.author.username || activeCourse.courseName,
                            avatar: lesson.author.avatar || '',
                            role: lesson.author.role,
                          })
                      : undefined
                  }
                />
              );
            })}
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="course-panel-shell">
      <div className="section-heading compact-heading course-page-head">
        <div>
          <p className="eyebrow">
            {session.role === 'GV'
              ? 'Course Management (1 Course / Teacher)'
              : 'Courses & Enrollment'}
          </p>
          <h2>{session.role === 'GV' ? 'My Course' : 'Courses'}</h2>
          <p className="helper course-page-sub">
            {session.role === 'GV'
              ? 'Manage your lessons, pending requests, and enrolled students.'
              : 'Explore dance courses and manage your learning.'}
          </p>
        </div>
        <button type="button" className="secondary small-btn" onClick={() => void loadData()}>
          Refresh
        </button>
      </div>

      {error && (
        <div className="alert error" role="alert">
          {error}
        </div>
      )}
      {notice && <div className="alert info">{notice}</div>}

      {loading ? (
        <div className="empty-state compact-empty">Loading courses…</div>
      ) : session.role === 'HV' ? (
        <div className="course-columns student-course-sections">
          <div className="course-box">
            <div className="course-section-title">
              <h3>My Enrolled Courses</h3>
              <span className="course-count-pill">{uniqueEnrolledCourses.length}</span>
            </div>
            {uniqueEnrolledCourses.length === 0 ? (
              <p className="helper">You are not enrolled in any courses yet.</p>
            ) : (
              <ul className="roster-list">
                {uniqueEnrolledCourses.map((course) => {
                  const listing = availableCourses.find((item) => item.course_id === course.id);
                  const rawFocus = listing?.description || '3D pose-guided movement practice';
                  const { text: focusText, tags } = splitDescriptionAndTags(rawFocus);
                  const teacherName = listing?.username || course.name || 'SkillSocial Teacher';
                  return (
                    <li
                      key={course.id}
                      className="roster-item student-course-card clickable-roster-item"
                      onClick={() => void openCourseLessons(course.id, teacherName)}
                    >
                      <div className="course-card-head">
                        <CourseBookIcon />
                        <div className="course-card-titles">
                          <strong>{teacherName}</strong>
                          <small>Enrolled Course</small>
                        </div>
                        <span className="status-pill enrolled">Enrolled</span>
                      </div>
                      <details className="course-description" onClick={(event) => event.stopPropagation()}>
                        <summary>
                          <span className="course-desc-preview">{focusText}</span>
                          {focusText.length > 90 ? 'Read more' : 'Course description'}
                        </summary>
                      </details>
                      {tags.length > 0 && (
                        <div className="hashtag-chip-row">
                          {tags.map((tag) => (
                            <span key={tag} className="hashtag-chip">{tag}</span>
                          ))}
                        </div>
                      )}
                      <div className="course-card-footer">
                        <span className="helper">Ready to practice</span>
                        <button
                          type="button"
                          className="primary small-btn"
                          onClick={(event) => {
                            event.stopPropagation();
                            void openCourseLessons(course.id, teacherName);
                          }}
                        >
                          View Lessons
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="course-box">
            <div className="course-section-title">
              <h3>Discover Courses</h3>
              <span className="course-count-pill">{uniqueCourses.length}</span>
            </div>
            {uniqueCourses.length === 0 ? (
              <p className="helper">No teacher courses are available right now.</p>
            ) : (
              <ul className="roster-list">
                {uniqueCourses.map((course) => {
                  const isRequested = course.is_requested === '1';
                  const rawDesc = course.description || '3D pose-guided movement practice course';
                  const { text: descText, tags } = splitDescriptionAndTags(rawDesc);
                  return (
                    <li key={course.course_id} className="roster-item student-course-card">
                      <div className="course-card-head">
                        <CourseBookIcon />
                        <div className="course-card-titles">
                          <strong>{course.username || 'SkillSocial Teacher'}</strong>
                          <small>Course information</small>
                        </div>
                        <span className={`status-pill ${isRequested ? 'pending' : 'available'}`}>
                          {isRequested ? 'Pending' : 'Open'}
                        </span>
                      </div>
                      <details className="course-description">
                        <summary>
                          <span className="course-desc-preview">{descText}</span>
                          {descText.length > 90 ? 'Read more' : 'Course description'}
                        </summary>
                      </details>
                      {tags.length > 0 && (
                        <div className="hashtag-chip-row">
                          {tags.map((tag) => (
                            <span key={tag} className="hashtag-chip">{tag}</span>
                          ))}
                        </div>
                      )}
                      <div className="course-card-footer">
                        <span className="helper">
                          {isRequested ? 'Waiting for teacher approval' : '1-click enrollment request'}
                        </span>
                        {!isRequested && (
                          <button
                            type="button"
                            className="primary small-btn"
                            disabled={requestingId === course.course_id}
                            onClick={() => void handleRequestCourse(course.course_id)}
                          >
                            {requestingId === course.course_id ? 'Sending…' : 'Request to Join'}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <div className="course-columns teacher-grid">
          <div className="course-box teacher-course-summary">
            {!teacherHasPublishedCourse || editingCourseInfo ? (
              <>
                <div className="course-box-head">
                  <h3>{teacherHasPublishedCourse ? 'Edit Course Info' : 'Create Your Course'}</h3>
                </div>
                <form className="course-form" onSubmit={handleSaveCourse}>
                  <p className="helper">
                    Each Teacher manages <strong>one course</strong>. Students join your course to
                    submit practice videos against your reference lessons.
                  </p>
                  <label>
                    Course / Instructor Name
                    <input
                      value={courseName}
                      onChange={(event) => setCourseName(event.target.value)}
                      placeholder="e.g., Contemporary Dance Basics — Coach Linh"
                    />
                  </label>
                  <label>
                    Course Description
                    <textarea
                      value={courseDesc}
                      onChange={(event) => setCourseDesc(event.target.value)}
                      placeholder="Describe your curriculum and practice expectations…"
                    />
                  </label>
                  <div className="button-row">
                    <button type="submit" className="primary small-btn" disabled={savingCourse}>
                      {savingCourse
                        ? 'Saving…'
                        : teacherHasPublishedCourse
                          ? 'Save Changes'
                          : 'Create Course'}
                    </button>
                    {editingCourseInfo && (
                      <button
                        type="button"
                        className="secondary small-btn"
                        onClick={() => setEditingCourseInfo(false)}
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </form>
              </>
            ) : (
              <div className="teacher-hero-card">
                <div className="course-card-head">
                  <CourseBookIcon />
                  <div className="course-card-titles">
                    <h3 className="teacher-course-title">{courseName || session.username}</h3>
                    <small>Your course (1/1)</small>
                  </div>
                </div>
                {(() => {
                  const rawDesc =
                    courseDesc || 'Your course is active. Publish reference lessons for students.';
                  const { text: descText, tags } = splitDescriptionAndTags(rawDesc);
                  return (
                    <>
                      <p className="teacher-course-desc">{descText}</p>
                      {tags.length > 0 && (
                        <div className="hashtag-chip-row">
                          {tags.map((tag) => (
                            <span key={tag} className="hashtag-chip">{tag}</span>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
                <div className="teacher-kpi-row">
                  <div className="teacher-kpi-tile">
                    <strong>{teacherLessonCount}</strong>
                    <span>Lessons</span>
                  </div>
                  <div className="teacher-kpi-tile">
                    <strong>{students.length}</strong>
                    <span>Students</span>
                  </div>
                  <div className="teacher-kpi-tile">
                    <strong>{pendingRequests.length}</strong>
                    <span>Pending requests</span>
                  </div>
                </div>
                <div className="teacher-hero-actions">
                  <div className="button-row">
                    {onStartCreateLesson && (
                      <button
                        type="button"
                        className="primary small-btn"
                        onClick={onStartCreateLesson}
                      >
                        + Create Reference Lesson
                      </button>
                    )}
                    <button
                      type="button"
                      className="secondary small-btn"
                      onClick={() =>
                        void openCourseLessons(session.id, courseName || session.username || 'My Course')
                      }
                    >
                      View My Course Lessons
                    </button>
                  </div>
                  <button
                    type="button"
                    className="secondary small-btn"
                    onClick={() => setEditingCourseInfo(true)}
                  >
                    Edit Info
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="course-box">
            <div className="course-section-title">
              <h3>Pending Requests</h3>
              <span className="course-count-pill warn">{pendingRequests.length}</span>
            </div>
            {pendingRequests.length === 0 ? (
              <p className="helper">No pending enrollment requests.</p>
            ) : (
              <ul className="roster-list">
                {pendingRequests.map(({ request }) => (
                  <li key={request.id} className="roster-item">
                    <div className="course-person">
                      <UserAvatar name={request.user_name} avatar={request.avatar} size="sm" ariaHidden />
                      <strong>{request.user_name || 'Student'}</strong>
                      <small>{formatShortDate(request.created)}</small>
                    </div>
                    <div className="button-row">
                      <button
                        type="button"
                        className="secondary small-btn"
                        disabled={handlingStudentId === request.id}
                        onClick={() => void handleApprove(request.id, '0')}
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        className="primary small-btn"
                        disabled={handlingStudentId === request.id}
                        onClick={() => void handleApprove(request.id, '1')}
                      >
                        Approve
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="course-box">
            <div className="course-section-title">
              <h3>Enrolled Students</h3>
              <span className="course-count-pill ok">{students.length}</span>
            </div>
            {students.length === 0 ? (
              <p className="helper">No students enrolled yet.</p>
            ) : (
              <ul className="roster-list">
                {students.map((student) => (
                  <li key={student.id} className="roster-item" title={student.id}>
                    <div className="course-person">
                      <UserAvatar name={student.name} avatar={student.avatar} size="sm" ariaHidden />
                      <strong>{student.name || 'Student'}</strong>
                      <small>Active student</small>
                    </div>
                    <span className="status-pill enrolled">Enrolled</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
