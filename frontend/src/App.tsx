import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  matchPath,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  ApiError,
  UNAUTHORIZED_EVENT,
  deletePost,
  getListConversations,
  getListCourses,
  getListStudents,
  getRequestedEnrollments,
  getStudentCourses,
  getUserInfo,
  latestAiJob,
  listPosts,
  logoutRequest,
  retryGrading,
  searchPosts,
  setBlockUser,
} from './api';
import { AdminPanel } from './components/AdminPanel';
import { AuthScreen } from './components/AuthScreen';
import { BlockedUsersModal } from './components/BlockedUsersModal';
import { ChatPanel } from './components/ChatPanel';
import { CoursePanel } from './components/CoursePanel';
import { EditPostModal } from './components/EditPostModal';
import { JobProgress } from './components/JobProgress';
import { Navbar, type StudioTab } from './components/Navbar';
import { PostCard } from './components/PostCard';
import { PostComposerModal } from './components/PostComposerModal';
import { ProfileView } from './components/ProfileView';
import { ReportModal } from './components/ReportModal';
import { ResultPanel } from './components/ResultPanel';
import { SubmitAssignmentModal } from './components/SubmitAssignmentModal';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import type {
  AiJobStatus,
  ChatPartner,
  CourseListingItem,
  EnrolledCourseItem,
  PostItem,
  SearchUserItem,
  Session,
  StudentRosterItem,
} from './types';
import { VALIDATION_MESSAGES } from './utils/validation';

const SESSION_KEY = 'dance-skill-session';
const PAGE_SIZE = 10;

type FeedFilter = 'all' | 'lessons' | 'submissions';

function feedCacheKey(userId: string): string {
  return `dance-skill-feed-cache:${userId}`;
}

function loadCachedFeed(userId: string): PostItem[] {
  try {
    const raw = localStorage.getItem(feedCacheKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PostItem[]) : [];
  } catch {
    return [];
  }
}

function saveCachedFeed(userId: string, posts: PostItem[]): void {
  try {
    localStorage.setItem(feedCacheKey(userId), JSON.stringify(posts.slice(0, 50)));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function loadSession(): Session | null {
  try {
    const value = localStorage.getItem(SESSION_KEY);
    return value ? (JSON.parse(value) as Session) : null;
  } catch {
    return null;
  }
}

function humanError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong. Please try again.';
}

function mergeUniquePosts(existing: PostItem[], incoming: PostItem[]): PostItem[] {
  const seen = new Set(existing.map((p) => p.post_id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.post_id)) {
      seen.add(item.post_id);
      merged.push(item);
    }
  }
  return merged;
}

function getInitials(name?: string): string {
  const cleaned = (name || 'U').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function Dashboard({
  session,
  onUpdateSession,
  onLogout,
}: {
  session: Session;
  onUpdateSession: (next: Session) => void;
  onLogout: () => void;
}) {
  const isOnline = useOnlineStatus();
  const location = useLocation();
  const navigate = useNavigate();

  const userProfileMatch = matchPath('/users/:userId', location.pathname);
  const isProfileRoute =
    location.pathname === '/profile' || Boolean(userProfileMatch?.params.userId);
  const routedProfileUserId =
    location.pathname === '/profile'
      ? session.id
      : userProfileMatch?.params.userId
        ? decodeURIComponent(userProfileMatch.params.userId)
        : null;

  const activeTab: StudioTab = location.pathname.startsWith('/admin')
    ? 'admin'
    : location.pathname.startsWith('/messages')
      ? 'messages'
      : location.pathname.startsWith('/courses')
        ? 'courses'
        : location.pathname === '/profile'
          ? 'profile'
          : userProfileMatch?.params.userId
            ? 'public-profile'
            : 'home';

  const courseRouteMatch = matchPath('/courses/:courseId', location.pathname);
  const selectedCourseId = courseRouteMatch?.params.courseId
    ? decodeURIComponent(courseRouteMatch.params.courseId)
    : null;

  const chatRouteMatch = matchPath('/messages/:partnerId', location.pathname);
  const selectedPartnerId = chatRouteMatch?.params.partnerId
    ? decodeURIComponent(chatRouteMatch.params.partnerId)
    : null;

  const openProfile = useCallback(
    (userId: string) => {
      if (userId === session.id) {
        navigate('/profile');
      } else {
        navigate(`/users/${encodeURIComponent(userId)}`);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [navigate, session.id],
  );

  const handleProfileSaved = useCallback(
    (nextUsername?: string, nextAvatar?: string) => {
      const updatedSession: Session = {
        ...session,
        ...(nextUsername ? { username: nextUsername } : {}),
        ...(nextAvatar !== undefined ? { avatar: nextAvatar } : {}),
      };
      onUpdateSession(updatedSession);
      setPosts((prev) => {
        const next = prev.map((post) =>
          post.author.id === session.id
            ? {
                ...post,
                author: {
                  ...post.author,
                  ...(nextUsername ? { username: nextUsername } : {}),
                  ...(nextAvatar !== undefined ? { avatar: nextAvatar } : {}),
                },
              }
            : post,
        );
        saveCachedFeed(session.id, next);
        return next;
      });
    },
    [onUpdateSession, session],
  );

  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all');

  const navigateToTab = useCallback(
    (tab: StudioTab) => {
      if (tab === 'admin' && session.role !== 'ADMIN') {
        navigate('/', { replace: true });
        return;
      }
      const target =
        tab === 'home'
          ? '/'
          : tab === 'courses'
            ? '/courses'
            : tab === 'messages'
              ? '/messages'
              : '/admin';
      navigate(target);
    },
    [navigate, session.role],
  );

  useEffect(() => {
    if (session.role !== 'ADMIN' && location.pathname.startsWith('/admin')) {
      navigate('/', { replace: true });
    }
  }, [location.pathname, navigate, session.role]);

  // Feed + localStorage cache + pagination (Slide 33)
  const [posts, setPosts] = useState<PostItem[]>(() => loadCachedFeed(session.id));
  const [loadingPosts, setLoadingPosts] = useState(() => loadCachedFeed(session.id).length === 0);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [hasMore, setHasMore] = useState(true);

  // Right sidebar Courses & Chat quick summary
  const [enrolledCourses, setEnrolledCourses] = useState<EnrolledCourseItem[]>([]);
  const [availableCourses, setAvailableCourses] = useState<CourseListingItem[]>([]);
  const [teacherPendingCount, setTeacherPendingCount] = useState(0);
  const [teacherStudents, setTeacherStudents] = useState<StudentRosterItem[]>([]);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [chatInitialPartner, setChatInitialPartner] = useState<ChatPartner | null>(null);

  // Search state (Slide 31)
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearchKeyword, setActiveSearchKeyword] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<PostItem[]>([]);
  const [searchUsers, setSearchUsers] = useState<SearchUserItem[]>([]);

  // Feedback & AI job polling
  const [pageError, setPageError] = useState('');
  const [pageNotice, setPageNotice] = useState('');
  const [activePostId, setActivePostId] = useState<string | null>(null);
  const [job, setJob] = useState<AiJobStatus | null>(null);
  const [jobOriginPath, setJobOriginPath] = useState<string | null>(null);

  // Modals
  const [composerOpen, setComposerOpen] = useState(false);
  const [courseRefreshKey, setCourseRefreshKey] = useState(0);
  const [editingPost, setEditingPost] = useState<PostItem | null>(null);
  const [submitModalPost, setSubmitModalPost] = useState<PostItem | null>(null);
  const [reportModalPost, setReportModalPost] = useState<PostItem | null>(null);
  const [blockedModalOpen, setBlockedModalOpen] = useState(false);

  const refreshPosts = useCallback(async () => {
    setRefreshing(true);
    setPageError('');
    try {
      const result = await listPosts(session.token, 0, PAGE_SIZE);
      setPosts(result.posts);
      setPageIndex(0);
      setHasMore(result.hasMore);
      saveCachedFeed(session.id, result.posts);
    } catch (cause) {
      setPageError(humanError(cause));
    } finally {
      setLoadingPosts(false);
      setRefreshing(false);
    }
  }, [session.id, session.token]);

  const refreshSidebarCourses = useCallback(async () => {
    try {
      if (session.role === 'HV') {
        const [enrolled, all] = await Promise.all([
          getStudentCourses(session.token, session.id, 0, 10),
          getListCourses(session.token, 0, 20),
        ]);
        setEnrolledCourses(enrolled);
        const enrolledIds = new Set(enrolled.map((course) => course.id));
        const deduped = new Map<string, CourseListingItem>();
        for (const item of all) {
          if (
            item.is_enrolled !== '1' &&
            !enrolledIds.has(item.course_id) &&
            !deduped.has(item.course_id)
          ) {
            deduped.set(item.course_id, item);
          }
        }
        setAvailableCourses(Array.from(deduped.values()));
      } else if (session.role === 'GV') {
        const [pending, roster] = await Promise.all([
          getRequestedEnrollments(session.token, 0, 20),
          getListStudents(session.token, 0, 20),
        ]);
        setTeacherPendingCount(pending.length);
        setTeacherStudents(roster);
      } else {
        const all = await getListCourses(session.token, 0, 20);
        const deduped = new Map<string, CourseListingItem>();
        for (const item of all) {
          if (!deduped.has(item.course_id)) deduped.set(item.course_id, item);
        }
        setAvailableCourses(Array.from(deduped.values()));
      }
      const convRes = await getListConversations(session.token, 0, 20);
      setUnreadMessages(Number(convRes.numNewMessage || 0) || 0);
    } catch {
      // Sidebar summary stays non-blocking
    }
  }, [session.id, session.role, session.token]);

  useEffect(() => {
    const cached = loadCachedFeed(session.id);
    if (cached.length > 0) {
      setPosts(cached);
      setLoadingPosts(false);
    }
    void refreshPosts();
    void refreshSidebarCourses();
  }, [refreshPosts, refreshSidebarCourses, session.id]);

  useEffect(() => {
    if (!activePostId || job?.status === 'completed' || job?.status === 'failed') return;
    let cancelled = false;
    async function poll() {
      try {
        const next = await latestAiJob(session.token, activePostId!);
        if (!cancelled && next) setJob(next);
      } catch (cause) {
        if (!cancelled) setPageError(humanError(cause));
      }
    }
    void poll();
    const timer = window.setInterval(() => void poll(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activePostId, job?.status, session.token]);

  // Clear completed/failed result banner when navigating away so it never reopens on unrelated navigation
  useEffect(() => {
    if (
      job &&
      (job.status === 'completed' || job.status === 'failed') &&
      jobOriginPath &&
      location.pathname !== jobOriginPath
    ) {
      setActivePostId(null);
      setJob(null);
      setJobOriginPath(null);
    }
  }, [job, jobOriginPath, location.pathname]);

  const submittedExerciseIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of posts) {
      if (p.author.id === session.id && p.exercise_id) {
        ids.add(p.exercise_id);
      }
    }
    return ids;
  }, [posts, session.id]);

  const teacherLessons = useMemo(
    () => posts.filter((post) => post.author.role === 'GV' && !post.exercise_id),
    [posts],
  );

  // Known contacts collected from posts & courses for quick 1-on-1 chat discovery
  const knownContacts = useMemo<ChatPartner[]>(() => {
    const map = new Map<string, ChatPartner>();
    for (const post of posts) {
      if (post.author.id && post.author.id !== session.id) {
        map.set(post.author.id, {
          id: post.author.id,
          username: post.author.username || 'SkillSocial User',
          avatar: post.author.avatar || '',
          role: post.author.role,
        });
      }
    }
    for (const course of enrolledCourses) {
      if (course.id !== session.id && !map.has(course.id)) {
        map.set(course.id, {
          id: course.id,
          username: course.name || 'Teacher',
          avatar: course.avatar || '',
          role: 'GV',
        });
      }
    }
    for (const course of availableCourses) {
      if (course.course_id !== session.id && !map.has(course.course_id)) {
        map.set(course.course_id, {
          id: course.course_id,
          username: course.username || 'Teacher',
          avatar: course.avatar || '',
          role: 'GV',
        });
      }
    }
    for (const student of teacherStudents) {
      if (student.id !== session.id && !map.has(student.id)) {
        map.set(student.id, {
          id: student.id,
          username: student.name || 'Student',
          avatar: student.avatar || '',
          role: 'HV',
        });
      }
    }
    return Array.from(map.values());
  }, [availableCourses, enrolledCourses, posts, session.id, teacherStudents]);

  function openChatWith(partner: ChatPartner) {
    setChatInitialPartner(partner);
    navigate(`/messages/${encodeURIComponent(partner.id)}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const visibleFeedPosts = useMemo(() => {
    const source = activeSearchKeyword ? searchResults : posts;
    if (feedFilter === 'lessons') {
      return source.filter((post) => post.author.role === 'GV' && !post.exercise_id);
    }
    if (feedFilter === 'submissions') {
      return source.filter((post) => Boolean(post.exercise_id) || post.author.role === 'HV');
    }
    return source;
  }, [activeSearchKeyword, feedFilter, posts, searchResults]);

  async function handleLoadMore() {
    if (loadingMore || !hasMore) return;
    if (!navigator.onLine) {
      setPageError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setLoadingMore(true);
    setPageError('');
    try {
      const nextPage = pageIndex + 1;
      const result = await listPosts(session.token, nextPage, PAGE_SIZE);
      setPosts((prev) => {
        const merged = mergeUniquePosts(prev, result.posts);
        saveCachedFeed(session.id, merged);
        return merged;
      });
      setPageIndex(nextPage);
      setHasMore(result.hasMore);
    } catch (cause) {
      setPageError(humanError(cause));
    } finally {
      setLoadingMore(false);
    }
  }

  const handleSearch = useCallback(
    async (keyword: string, syncUrl = true) => {
      const trimmed = keyword.trim();
      if (!trimmed) {
        setSearchQuery('');
        setActiveSearchKeyword('');
        setSearchResults([]);
        setSearchUsers([]);
        if (syncUrl && location.search) {
          navigate('/', { replace: true });
        }
        return;
      }
      if (!navigator.onLine) {
        setPageError(VALIDATION_MESSAGES.OFFLINE);
        return;
      }
      setSearching(true);
      setPageError('');
      setPageNotice('');
      if (syncUrl) {
        const nextUrl = `/?q=${encodeURIComponent(trimmed)}`;
        if (`${location.pathname}${location.search}` !== nextUrl) {
          navigate(nextUrl);
        }
      }
      try {
        const result = await searchPosts(session.token, trimmed, 0, 20);
        setActiveSearchKeyword(trimmed);
        setSearchResults(result.posts);
        setSearchUsers(result.users);
      } catch (cause) {
        setPageError(humanError(cause));
      } finally {
        setSearching(false);
      }
    },
    [location.pathname, location.search, navigate, session.token],
  );

  function handleClearSearch() {
    setSearchQuery('');
    setActiveSearchKeyword('');
    setSearchResults([]);
    setSearchUsers([]);
    if (location.pathname === '/' && location.search) {
      navigate('/', { replace: true });
    }
  }

  // Hydrate search when landing directly on /?q=... or using browser Back/Forward
  useEffect(() => {
    if (location.pathname !== '/') return;
    const urlQuery = new URLSearchParams(location.search).get('q')?.trim() || '';
    if (urlQuery && urlQuery !== activeSearchKeyword) {
      setSearchQuery(urlQuery);
      void handleSearch(urlQuery, false);
    } else if (!urlQuery && activeSearchKeyword) {
      setSearchQuery('');
      setActiveSearchKeyword('');
      setSearchResults([]);
      setSearchUsers([]);
    }
  }, [activeSearchKeyword, handleSearch, location.pathname, location.search]);

  async function handleDeletePost(post: PostItem) {
    if (!window.confirm('Delete this submission? This action cannot be undone.')) {
      return;
    }
    if (!navigator.onLine) {
      setPageError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setPageError('');
    setPageNotice('');
    try {
      await deletePost(session.token, post.post_id);
      setPosts((prev) => {
        const next = prev.filter((item) => item.post_id !== post.post_id);
        saveCachedFeed(session.id, next);
        return next;
      });
      if (activeSearchKeyword) {
        setSearchResults((prev) => prev.filter((item) => item.post_id !== post.post_id));
      }
      if (activePostId === post.post_id) {
        setActivePostId(null);
        setJob(null);
      }
      setPageNotice('Post deleted successfully.');
    } catch (cause) {
      setPageError(humanError(cause));
    }
  }

  async function handleBlockUser(userId: string, username: string) {
    if (
      !window.confirm(
        `Block ${username || 'this user'}? You will no longer see their posts or comments.`,
      )
    ) {
      return;
    }
    if (!navigator.onLine) {
      setPageError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setPageError('');
    setPageNotice('');
    try {
      await setBlockUser(session.token, userId, '0');
      setPageNotice(`Blocked ${username || 'user'}.`);
      await refreshPosts();
      if (activeSearchKeyword) {
        await handleSearch(activeSearchKeyword);
      }
    } catch (cause) {
      setPageError(humanError(cause));
    }
  }

  async function retry() {
    if (!activePostId) return;
    if (!navigator.onLine) {
      setPageError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setPageError('');
    setJob(null);
    try {
      await retryGrading(session.token, activePostId);
    } catch (cause) {
      setPageError(humanError(cause));
    }
  }

  function inspectSubmission(post: PostItem, result?: AiJobStatus) {
    setActivePostId(post.post_id);
    setJob(result ?? null);
    setJobOriginPath(location.pathname);
  }

  const isOriginRoute = !jobOriginPath || jobOriginPath === location.pathname;
  const showAiBanner =
    isOriginRoute &&
    (Boolean(activePostId && (!job || job.status === 'queued' || job.status === 'processing')) ||
      Boolean(job && (job.status === 'completed' || job.status === 'failed')));

  const aiJobBanner = showAiBanner ? (
    <>
      {activePostId && (!job || job.status === 'queued' || job.status === 'processing') && (
        <JobProgress job={job} />
      )}
      {job && (job.status === 'completed' || job.status === 'failed') && (
        <ResultPanel
          session={session}
          job={job}
          onRetry={retry}
          onDismiss={() => {
            setActivePostId(null);
            setJob(null);
            setJobOriginPath(null);
          }}
        />
      )}
    </>
  ) : null;


  return (
    <div className="app-shell learning-workspace">
      <Navbar
        session={session}
        activeTab={activeTab}
        unreadMessages={unreadMessages}
        searchQuery={searchQuery}
        activeSearchKeyword={activeSearchKeyword}
        searching={searching}
        onSelectTab={(tab) => {
          navigateToTab(tab);
          if (tab === 'courses' || tab === 'messages') void refreshSidebarCourses();
        }}
        onSearchQueryChange={setSearchQuery}
        onSearchSubmit={(kw) => void handleSearch(kw)}
        onClearSearch={handleClearSearch}
        onOpenBlockedUsers={() => setBlockedModalOpen(true)}
        onOpenOwnProfile={() => openProfile(session.id)}
        onLogout={onLogout}
      />

      {!isOnline && (
        <div className="fb-offline-strip" role="alert">
          <strong>Offline Mode:</strong> Showing cached feed posts. Reconnect to upload videos or
          sync AI scores.
        </div>
      )}

      <div
        className={`fb-shell-grid ${activeTab !== 'home' || isProfileRoute || session.role === 'ADMIN' ? 'courses-layout' : ''} ${activeTab === 'home' && !isProfileRoute ? 'learning-feed-layout' : ''}`}
      >

        {/* Center Column */}
        <main
          className={`fb-center-col ${activeTab !== 'home' || isProfileRoute ? 'wide-center' : ''}`}
        >
          {pageError && (
            <div className="alert error" role="alert">
              {pageError}
            </div>
          )}
          {pageNotice && <div className="alert info">{pageNotice}</div>}

          <Routes>
            <Route
              path="/admin"
              element={
                session.role === 'ADMIN' ? (
                  <AdminPanel
                    session={session}
                    onDataChanged={() => {
                      void refreshPosts();
                      void refreshSidebarCourses();
                    }}
                  />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route
              path="/messages"
              element={
                <ChatPanel
                  session={session}
                  initialPartner={chatInitialPartner}
                  selectedPartnerId={selectedPartnerId}
                  onSelectPartner={(partner) => {
                    setChatInitialPartner(partner);
                    navigate(`/messages/${encodeURIComponent(partner.id)}`);
                  }}
                  onClearPartner={() => {
                    setChatInitialPartner(null);
                    navigate('/messages');
                  }}
                  knownContacts={knownContacts}
                  onOpenProfile={(userId) => openProfile(userId)}
                  onUnreadCountChange={setUnreadMessages}
                />
              }
            />
            <Route
              path="/messages/:partnerId"
              element={
                <ChatPanel
                  session={session}
                  initialPartner={chatInitialPartner}
                  selectedPartnerId={selectedPartnerId}
                  onSelectPartner={(partner) => {
                    setChatInitialPartner(partner);
                    navigate(`/messages/${encodeURIComponent(partner.id)}`);
                  }}
                  onClearPartner={() => {
                    setChatInitialPartner(null);
                    navigate('/messages');
                  }}
                  knownContacts={knownContacts}
                  onOpenProfile={(userId) => openProfile(userId)}
                  onUnreadCountChange={setUnreadMessages}
                />
              }
            />
            <Route
              path="/courses"
              element={
                <>
                  {aiJobBanner && <div className="course-ai-banner">{aiJobBanner}</div>}
                  <CoursePanel
                    session={session}
                    posts={posts}
                    selectedCourseId={selectedCourseId}
                    refreshKey={courseRefreshKey}
                    onSelectCourse={(courseId) => navigate(`/courses/${encodeURIComponent(courseId)}`)}
                    onClearCourse={() => navigate('/courses')}
                    onStartCreateLesson={() => {
                      setComposerOpen(true);
                    }}
                    onCourseUpdated={() => {
                      void refreshPosts();
                      void refreshSidebarCourses();
                    }}
                    onSubmitAssignment={(lesson) => setSubmitModalPost(lesson)}
                    onEditPost={(lesson) => setEditingPost(lesson)}
                    onReportPost={(lesson) => setReportModalPost(lesson)}
                    onOpenProfile={(userId) => openProfile(userId)}
                    onMessageUser={(partner) => openChatWith(partner)}
                  />
                </>
              }
            />
            <Route
              path="/courses/:courseId"
              element={
                <>
                  {aiJobBanner && <div className="course-ai-banner">{aiJobBanner}</div>}
                  <CoursePanel
                    session={session}
                    posts={posts}
                    selectedCourseId={selectedCourseId}
                    refreshKey={courseRefreshKey}
                    onSelectCourse={(courseId) => navigate(`/courses/${encodeURIComponent(courseId)}`)}
                    onClearCourse={() => navigate('/courses')}
                    onStartCreateLesson={() => {
                      setComposerOpen(true);
                    }}
                    onCourseUpdated={() => {
                      void refreshPosts();
                      void refreshSidebarCourses();
                    }}
                    onSubmitAssignment={(lesson) => setSubmitModalPost(lesson)}
                    onEditPost={(lesson) => setEditingPost(lesson)}
                    onReportPost={(lesson) => setReportModalPost(lesson)}
                    onOpenProfile={(userId) => openProfile(userId)}
                    onMessageUser={(partner) => openChatWith(partner)}
                  />
                </>
              }
            />
            <Route
              path="/profile"
              element={
                <ProfileView
                  mode="page"
                  session={session}
                  targetUserId={session.id}
                  onClose={() => navigate('/')}
                  onProfileUpdated={(nextUsername, nextAvatar) => {
                    handleProfileSaved(nextUsername, nextAvatar);
                    void refreshPosts();
                  }}
                  onBlockChanged={() => {
                    void refreshPosts();
                    void refreshSidebarCourses();
                  }}
                  onMessageUser={(partner) => openChatWith(partner)}
                  onEditPost={(post) => setEditingPost(post)}
                  onDeletePost={(post) => void handleDeletePost(post)}
                  onSubmitAssignment={(post) => setSubmitModalPost(post)}
                  onReportPost={(post) => setReportModalPost(post)}
                  onInspectScore={inspectSubmission}
                  onOpenOtherProfile={(nextId) => openProfile(nextId)}
                />
              }
            />
            <Route
              path="/users/:userId"
              element={
                routedProfileUserId ? (
                  <ProfileView
                    mode="page"
                    session={session}
                    targetUserId={routedProfileUserId}
                    onClose={() => navigate(-1)}
                    onProfileUpdated={(nextUsername, nextAvatar) => {
                      handleProfileSaved(nextUsername, nextAvatar);
                      void refreshPosts();
                    }}
                    onBlockChanged={() => {
                      void refreshPosts();
                      void refreshSidebarCourses();
                    }}
                    onMessageUser={(partner) => openChatWith(partner)}
                    onEditPost={(post) => setEditingPost(post)}
                    onDeletePost={(post) => void handleDeletePost(post)}
                    onSubmitAssignment={(post) => setSubmitModalPost(post)}
                    onReportPost={(post) => setReportModalPost(post)}
                    onInspectScore={inspectSubmission}
                    onOpenOtherProfile={(nextId) => openProfile(nextId)}
                  />
                ) : (
                  <Navigate to="/" replace />
                )
              }
            />
            <Route
              path="/"
              element={
                <>
              <div className="learning-feed-heading">
                <h1>Learning Feed</h1>
                <p>Discover lessons, connect with teachers and improve your movements.</p>
              </div>
              {session.role !== 'ADMIN' && !activeSearchKeyword && (
                <section className="fb-composer-card" aria-label="Create post">
                  <div className="feed-banner-intro">
                    <span className="feed-banner-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><rect x="3" y="6" width="12" height="12" rx="3" /><path d="m15 10 6-3v10l-6-3" /></svg>
                    </span>
                    <div>
                      <h2>{session.role === 'GV' ? 'Ready to share your next lesson?' : 'Ready for your next practice?'}</h2>
                      <p>{session.role === 'GV'
                        ? 'Share a reference video to guide your students.'
                        : 'Practice, upload, and learn from AI feedback.'}</p>
                    </div>
                  </div>
                  <div className="fb-composer-actions">
                    <button type="button" className="fb-composer-primary-btn" onClick={() => setComposerOpen(true)}>
                      <span aria-hidden="true">+</span> {session.role === 'GV' ? 'Create Lesson' : 'Submit Practice'}
                    </button>
                    <button type="button" className="fb-composer-secondary-link" onClick={() => navigateToTab('courses')}>
                      {session.role === 'GV' ? 'Manage Course' : 'Browse Courses'}
                    </button>
                  </div>
                </section>
              )}

              {/* Active AI Job Progress & Result Panel */}
              {aiJobBanner}

              {searching && (
                <div className="empty-state compact-empty" role="status">
                  Searching lessons, movements, and hashtags…
                </div>
              )}

              {/* Search Banner (Slide 31) */}
              {activeSearchKeyword && (
                <section className="fb-search-banner">
                  <div className="fb-search-banner-top">
                    <div>
                      <p className="eyebrow">Search Results</p>
                      <h3>
                        &ldquo;{activeSearchKeyword}&rdquo; · {searchResults.length}{' '}
                        {searchResults.length === 1 ? 'post' : 'posts'}
                      </h3>
                    </div>
                    <button
                      type="button"
                      className="secondary small-btn"
                      onClick={handleClearSearch}
                    >
                      ✕ Back to News Feed
                    </button>
                  </div>

                  {searchUsers.length > 0 && (
                    <div className="search-users-bar">
                      <span className="helper">Matching people:</span>
                      <div className="demo-pill-row">
                        {searchUsers.map((user) => (
                          <button
                            key={user.id}
                            type="button"
                            className="search-user-chip clickable-chip"
                            onClick={() => openProfile(user.id)}
                          >
                            <strong>{user.username}</strong>
                            <small>{user.role === 'GV' ? 'Teacher' : 'Student'}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Filter Pill Bar + Refresh */}
              <div className="fb-feed-toolbar">
                <div className="fb-filter-pills" role="tablist" aria-label="Filter feed posts">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={feedFilter === 'all'}
                    className={`fb-filter-pill ${feedFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setFeedFilter('all')}
                  >
                    All Posts
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={feedFilter === 'lessons'}
                    className={`fb-filter-pill ${feedFilter === 'lessons' ? 'active' : ''}`}
                    onClick={() => setFeedFilter('lessons')}
                  >
                    Teacher Lessons
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={feedFilter === 'submissions'}
                    className={`fb-filter-pill ${feedFilter === 'submissions' ? 'active' : ''}`}
                    onClick={() => setFeedFilter('submissions')}
                  >
                    Student Submissions
                  </button>
                </div>

                {!activeSearchKeyword && (
                  <button
                    type="button"
                    className="feed-refresh-btn"
                    aria-label={refreshing ? 'Refreshing…' : 'Refresh'}
                    title={refreshing ? 'Refreshing…' : 'Refresh'}
                    disabled={refreshing}
                    onClick={() => void refreshPosts()}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5M5 8a8 8 0 0 1 13-3l2 3M4 16l2 3a8 8 0 0 0 13-3" /></svg>
                  </button>
                )}
              </div>

              {/* Unified Single-Column Vertical News Feed */}
              {loadingPosts || searching ? (
                <div className="empty-state">
                  {searching ? 'Searching posts…' : 'Loading News Feed…'}
                </div>
              ) : visibleFeedPosts.length === 0 ? (
                <div className="empty-state">
                  {activeSearchKeyword
                    ? `No posts found matching "${activeSearchKeyword}".`
                    : 'No posts in this view yet. Share a reference lesson or join a course to get started.'}
                </div>
              ) : (
                <div className="fb-feed-list">
                  {visibleFeedPosts.map((post) => {
                    const isTeacherPost = post.author.role === 'GV' && !post.exercise_id;
                    const isOwnPost = post.author.id === session.id;

                    return (
                      <PostCard
                        key={post.post_id}
                        session={session}
                        post={post}
                        hasSubmittedAttempt={
                          session.role === 'HV' && isTeacherPost && submittedExerciseIds.has(post.post_id)
                        }
                        onEdit={isOwnPost ? () => setEditingPost(post) : undefined}
                        onDelete={
                          session.role === 'HV' && isOwnPost
                            ? () => void handleDeletePost(post)
                            : undefined
                        }
                        onSubmitAssignment={
                          session.role === 'HV' && isTeacherPost
                            ? () => setSubmitModalPost(post)
                            : undefined
                        }
                        onReport={!isOwnPost ? () => setReportModalPost(post) : undefined}
                        onBlockAuthor={
                          !isOwnPost
                            ? () => void handleBlockUser(post.author.id, post.author.username)
                            : undefined
                        }
                        onInspectScore={
                          Boolean(post.exercise_id) ? (result) => inspectSubmission(post, result) : undefined
                        }
                        onOpenProfile={(userId) => openProfile(userId)}
                        onMessageAuthor={
                          !isOwnPost
                            ? () =>
                                openChatWith({
                                  id: post.author.id,
                                  username: post.author.username || 'SkillSocial User',
                                  avatar: post.author.avatar || '',
                                  role: post.author.role,
                                })
                            : undefined
                        }
                      />
                    );
                  })}
                </div>
              )}

              {!activeSearchKeyword && hasMore && !loadingPosts && posts.length > 0 && (
                <div className="pagination-row">
                  <button
                    type="button"
                    className="secondary"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMore()}
                  >
                    {loadingMore ? 'Loading more…' : 'Load more'}
                  </button>
                </div>
              )}
                </>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>

        {/* Right Sidebar (280px, sticky on desktop): Courses Quick Access */}
        {activeTab === 'home' && !isProfileRoute && session.role !== 'ADMIN' && (
          <aside className="fb-right-sidebar">
            <div className="fb-sidebar-card fb-courses-widget">
              <div className="fb-widget-head">
                <h3>My Courses</h3>
                <button
                  type="button"
                  className="fb-link-btn small-link"
                  onClick={() => navigateToTab('courses')}
                >
                  See all
                </button>
              </div>

              {session.role === 'HV' ? (
                <>
                  <p className="fb-widget-section-label">
                    Enrolled <span className="feed-course-count">{enrolledCourses.length}</span>
                  </p>
                  {enrolledCourses.length === 0 ? (
                    <p className="helper">Not enrolled in any course yet.</p>
                  ) : (
                    <ul className="fb-mini-course-list">
                      {enrolledCourses.slice(0, 4).map((course) => (
                        <li key={course.id} className="fb-mini-course-row">
                          <button
                            type="button"
                            className="fb-mini-course-btn"
                            onClick={() => navigateToTab('courses')}
                          >
                            <span className="fb-avatar sm role-gv">
                              {getInitials(course.name)}
                            </span>
                            <span className="fb-mini-course-name">
                              {course.name || 'Teacher Course'}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="fb-quick-msg-btn"
                            onClick={() =>
                              openChatWith({
                                id: course.id,
                                username: course.name || 'Teacher',
                                avatar: course.avatar || '',
                                role: 'GV',
                              })
                            }
                          >
                            Message
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <p className="fb-widget-section-label feed-course-available">Available <span className="feed-course-count">{availableCourses.length}</span></p>
                  {availableCourses.length > 0 ? (
                      <ul className="fb-mini-course-list">
                        {availableCourses.slice(0, 4).map((course) => (
                          <li key={course.course_id} className="fb-mini-course-row">
                            <button
                              type="button"
                              className="fb-mini-course-btn"
                              onClick={() => navigateToTab('courses')}
                            >
                              <span className="fb-avatar sm role-gv">
                                {getInitials(course.username)}
                              </span>
                              <span className="fb-mini-course-name">
                                <span className="course-desc-preview" title={course.description || undefined}>{course.description || 'Movement Practice Course'}</span>
                                <small>Teacher: {course.username || 'SkillSocial Teacher'}</small>
                              </span>
                            </button>
                            <button
                              type="button"
                              className="fb-quick-msg-btn"
                              onClick={() =>
                                openChatWith({
                                  id: course.course_id,
                                  username: course.username || 'Teacher',
                                  avatar: course.avatar || '',
                                  role: 'GV',
                                })
                              }
                            >
                              Message
                            </button>
                          </li>
                        ))}
                      </ul>
                  ) : (
                    <p className="helper">No available courses yet.</p>
                  )}

                  <button
                    type="button"
                    className="secondary wide small-btn feed-explore-courses"
                    onClick={() => navigateToTab('courses')}
                  >
                    Explore Courses <span aria-hidden="true">→</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="fb-teacher-stats">
                    <div className="fb-stat-box">
                      <strong>{teacherStudents.length}</strong>
                      <span>Enrolled Students</span>
                    </div>
                    <div className="fb-stat-box">
                      <strong>{teacherPendingCount}</strong>
                      <span>Pending Requests</span>
                    </div>
                  </div>
                  {teacherStudents.length > 0 && (
                    <>
                      <p className="fb-widget-section-label">Your Students</p>
                      <ul className="fb-mini-course-list">
                        {teacherStudents.slice(0, 4).map((student) => (
                          <li key={student.id} className="fb-mini-course-row">
                            <button
                              type="button"
                              className="fb-mini-course-btn"
                              onClick={() => openProfile(student.id)}
                            >
                              <span className="fb-avatar sm role-hv">
                                {getInitials(student.name)}
                              </span>
                              <span className="fb-mini-course-name">
                                {student.name || 'Student'}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="fb-quick-msg-btn"
                              onClick={() =>
                                openChatWith({
                                  id: student.id,
                                  username: student.name || 'Student',
                                  avatar: student.avatar || '',
                                  role: 'HV',
                                })
                              }
                            >
                              Message
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                  <p className="helper">
                    Review student enrollment requests and manage your course roster.
                  </p>
                  <button
                    type="button"
                    className="primary wide small-btn"
                    onClick={() => navigateToTab('courses')}
                  >
                    Manage My Course
                  </button>
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Modals */}
      {composerOpen && (
        <PostComposerModal
          session={session}
          availableReferences={teacherLessons}
          onClose={() => setComposerOpen(false)}
          onCreated={(newPostId) => {
            setComposerOpen(false);
            setActivePostId(newPostId);
            setJob(null);
            setJobOriginPath(location.pathname);
            setPageNotice(
              session.role === 'GV'
                ? 'Reference lesson uploaded. 3D pose extraction has been queued.'
                : 'Practice video uploaded. AI grading has been queued.',
            );
            setCourseRefreshKey((prev) => prev + 1);
            void refreshPosts();
            void refreshSidebarCourses();
          }}
        />
      )}

      {editingPost && (
        <EditPostModal
          session={session}
          post={editingPost}
          onClose={() => setEditingPost(null)}
          onSaved={(savedPostId, videoChanged) => {
            setEditingPost(null);
            if (videoChanged) {
              setActivePostId(savedPostId);
              setJob(null);
              setJobOriginPath(location.pathname);
            }
            setPageNotice(
              videoChanged
                ? 'Post updated. AI re-analysis has been queued.'
                : 'Post updated successfully.',
            );
            setCourseRefreshKey((prev) => prev + 1);
            void refreshPosts();
          }}
        />
      )}

      {submitModalPost && (
        <SubmitAssignmentModal
          session={session}
          referencePost={submitModalPost}
          onClose={() => setSubmitModalPost(null)}
          onSubmitted={(newPostId) => {
            setSubmitModalPost(null);
            setActivePostId(newPostId);
            setJob(null);
            setJobOriginPath(location.pathname);
            setPageNotice('Practice video uploaded! AI 3D grading has been queued.');
            window.scrollTo({ top: 0, behavior: 'smooth' });
            setCourseRefreshKey((prev) => prev + 1);
            void refreshPosts();
            void refreshSidebarCourses();
          }}
        />
      )}

      {reportModalPost && (
        <ReportModal
          session={session}
          post={reportModalPost}
          onClose={() => setReportModalPost(null)}
          onReported={() => {
            setReportModalPost(null);
            setPageNotice('Your report has been submitted.');
          }}
        />
      )}

      {blockedModalOpen && (
        <BlockedUsersModal
          session={session}
          onClose={() => setBlockedModalOpen(false)}
          onChanged={() => {
            void refreshPosts();
            void refreshSidebarCourses();
          }}
        />
      )}
    </div>
  );
}

export function AppContent() {
  const [session, setSession] = useState<Session | null>(() => loadSession());

  useEffect(() => {
    const handleUnauthorized = () => {
      localStorage.removeItem(SESSION_KEY);
      setSession(null);
    };
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, []);

  // Re-hydrate fresh role/profile from PostgreSQL on app boot so stale localStorage sessions cannot retain outdated roles.
  useEffect(() => {
    if (!session?.token) return;
    let cancelled = false;
    void getUserInfo(session.token)
      .then((info) => {
        if (cancelled) return;
        const nextRole = info.role || session.role;
        const nextUsername = info.username || session.username;
        const nextAvatar = info.avatar ?? session.avatar;
        if (
          nextRole !== session.role ||
          nextUsername !== session.username ||
          nextAvatar !== session.avatar
        ) {
          const refreshed: Session = {
            ...session,
            role: nextRole,
            username: nextUsername,
            avatar: nextAvatar,
          };
          localStorage.setItem(SESSION_KEY, JSON.stringify(refreshed));
          setSession(refreshed);
        }
      })
      .catch(() => {
        // 9998/401 triggers UNAUTHORIZED_EVENT automatically; offline keeps cached session readable
      });
    return () => {
      cancelled = true;
    };
  }, [session?.token]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleAuthenticated(nextSession: Session) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    setSession(nextSession);
  }

  function logout() {
    if (session?.token) {
      void logoutRequest(session.token);
    }
    localStorage.removeItem(SESSION_KEY);
    setSession(null);
  }

  return session ? (
    <Dashboard session={session} onUpdateSession={handleAuthenticated} onLogout={logout} />
  ) : (
    <AuthScreen onAuthenticated={handleAuthenticated} />
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}
