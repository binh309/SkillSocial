import type {
  AdminUserRecord,
  AiHealthStatus,
  AiJobStatus,
  BlockedUserItem,
  ChangeInfoAfterSignupResult,
  CheckVerifyCodeResult,
  CommentItem,
  ConversationListResponse,
  ConversationThreadResponse,
  CourseListingItem,
  EnrolledCourseItem,
  EnrollmentRequestItem,
  NotificationsResponse,
  PostItem,
  PushSettings,
  ReportRecord,
  Role,
  SavedSearchItem,
  SearchResult,
  Session,
  SignupResult,
  StudentRosterItem,
  UserAccountStatus,
  UserProfileInfo,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:3000/it4788').replace(/\/$/, '');
const API_ORIGIN = API_BASE.replace(/\/it4788$/, '');
const DEVICE_TOKEN_KEY = 'dance-skill-device-token';
const DEFAULT_TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 120_000;

export const UNAUTHORIZED_EVENT = 'skillsocial:unauthorized';

function notifyUnauthorized(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
}

function browserDeviceToken(): string {
  const existing = localStorage.getItem(DEVICE_TOKEN_KEY);
  if (existing) return existing;
  const token = `web-${crypto.randomUUID()}`;
  localStorage.setItem(DEVICE_TOKEN_KEY, token);
  return token;
}

interface LegacyEnvelope<T> {
  code: string;
  message: string;
  data?: T;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly kind: 'api' | 'network' | 'timeout' = 'api',
  ) {
    super(message);
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new ApiError(
        'Request timed out. The server took too long to respond—please try again.',
        0,
        'TIMEOUT',
        'timeout',
      );
    }
    throw new ApiError(
      'Unable to reach the server. Please check your network connection or backend status.',
      0,
      'NETWORK_ERROR',
      'network',
    );
  } finally {
    window.clearTimeout(timer);
  }
}

async function legacyRequest<T>(
  path: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  const response = await fetchWithTimeout(`${API_BASE}${path}`, init, timeoutMs);
  let body: LegacyEnvelope<T>;
  try {
    body = (await response.json()) as LegacyEnvelope<T>;
  } catch {
    throw new ApiError('Invalid server response.', response.status);
  }
  if (!response.ok || body.code !== '1000') {
    const isAuthEndpoint =
      path === '/login' ||
      path === '/signup' ||
      path === '/get_verify_code' ||
      path === '/check_verify_code';
    if (!isAuthEndpoint && (body.code === '9998' || response.status === 401)) {
      notifyUnauthorized();
    }
    throw new ApiError(body.message || 'Request failed.', response.status, body.code);
  }
  return body.data as T;
}

function resolveArtifactUrl(relativeOrAbsoluteUrl: string): string {
  if (/^https?:\/\//i.test(relativeOrAbsoluteUrl)) return relativeOrAbsoluteUrl;
  if (relativeOrAbsoluteUrl.startsWith('/')) return `${API_ORIGIN}${relativeOrAbsoluteUrl}`;
  return `${API_BASE}/${relativeOrAbsoluteUrl}`;
}

// ── Auth ────────────────────────────────────────────────────────────────────

export async function login(phonenumber: string, password: string): Promise<Session> {
  return legacyRequest<Session>('/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phonenumber: phonenumber.trim(),
      password,
      devtoken: browserDeviceToken(),
    }),
  });
}

export async function signup(
  phonenumber: string,
  password: string,
  role: Role,
): Promise<SignupResult> {
  return legacyRequest<SignupResult>('/signup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phonenumber: phonenumber.trim(),
      password,
      role,
      uuid: browserDeviceToken(),
    }),
  });
}

export async function getVerifyCode(phonenumber: string): Promise<SignupResult> {
  return legacyRequest<SignupResult>('/get_verify_code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phonenumber: phonenumber.trim() }),
  });
}

export async function checkVerifyCode(
  phonenumber: string,
  codeVerify: string,
): Promise<CheckVerifyCodeResult> {
  return legacyRequest<CheckVerifyCodeResult>('/check_verify_code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      phonenumber: phonenumber.trim(),
      codeVerify: codeVerify.trim(),
    }),
  });
}

export async function changeInfoAfterSignup(
  token: string,
  username: string,
): Promise<ChangeInfoAfterSignupResult> {
  const form = new FormData();
  form.set('token', token);
  form.set('username', username.trim());
  return legacyRequest<ChangeInfoAfterSignupResult>('/change_info_after_signup', {
    method: 'POST',
    headers: { 'X-User-Token': token },
    body: form,
  });
}

export async function logoutRequest(token: string): Promise<void> {
  try {
    await legacyRequest(
      '/logout',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      },
      5_000,
    );
  } catch {
    // Always allow client-side logout even if network/token already expired
  }
}

export async function getUserInfo(token: string, userId?: string): Promise<UserProfileInfo> {
  return legacyRequest<UserProfileInfo>('/get_user_info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, ...(userId ? { userId } : {}) }),
  });
}

export async function updateUserProfile(
  token: string,
  payload: {
    username?: string;
    description?: string;
    avatar?: File | null;
    coverImage?: File | null;
  },
): Promise<UserProfileInfo> {
  const form = new FormData();
  form.set('token', token);
  if (payload.username !== undefined) form.set('username', payload.username.trim());
  if (payload.description !== undefined) form.set('description', payload.description.trim());
  if (payload.avatar) form.set('avatar', payload.avatar);
  if (payload.coverImage) form.set('coverImage', payload.coverImage);
  return legacyRequest<UserProfileInfo>('/set_user_info', {
    method: 'POST',
    headers: { 'X-User-Token': token },
    body: form,
  });
}

export async function changePassword(
  token: string,
  password: string,
  newPassword: string,
): Promise<void> {
  await legacyRequest('/change_password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, password, newPassword }),
  });
}

// ── Notifications & Push Settings ───────────────────────────────────────────

export async function getNotifications(
  token: string,
  index = 0,
  count = 20,
): Promise<NotificationsResponse> {
  try {
    return await legacyRequest<NotificationsResponse>('/get_notification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, index: String(index), count: String(count) }),
    });
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') {
      return { data: [], badge: '0', lastUpdate: new Date().toISOString() };
    }
    throw error;
  }
}

export async function markNotificationRead(
  token: string,
  notificationId: string,
): Promise<{ badge: string; lastUpdate: string }> {
  return legacyRequest<{ badge: string; lastUpdate: string }>('/set_read_notification', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, notificationId }),
  });
}

export async function getPushSettings(token: string): Promise<PushSettings> {
  return legacyRequest<PushSettings>('/get_push_settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
}

export async function setPushSettings(
  token: string,
  settings: Partial<PushSettings>,
): Promise<PushSettings | null> {
  try {
    return await legacyRequest<PushSettings>('/set_push_settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, ...settings }),
    });
  } catch (error) {
    // 1010 means setting already had the requested value
    if (error instanceof ApiError && error.code === '1010') {
      return null;
    }
    throw error;
  }
}

// ── AI Health & Artifacts ───────────────────────────────────────────────────

export async function fetchAiHealth(): Promise<AiHealthStatus> {
  const nowIso = new Date().toISOString();
  const offlineFallback: AiHealthStatus = {
    backendOnline: false,
    aiServiceReachable: false,
    mode: 'UNREACHABLE',
    workerState: 'OFFLINE',
    deviceName: null,
    queueDepth: 0,
    lanUrls: [],
    lastError:
      typeof navigator !== 'undefined' && !navigator.onLine
        ? 'Browser is offline'
        : 'Local Host backend unreachable',
    checkedAt: nowIso,
    status: 'offline',
    gpuAvailable: false,
    queuedJobs: 0,
    runningJobs: 0,
    version: null,
  };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return offlineFallback;
  }
  try {
    const response = await fetchWithTimeout(
      `${API_BASE}/ai-jobs/health`,
      { method: 'GET', headers: { accept: 'application/json' } },
      4_000,
    );
    if (!response.ok) return offlineFallback;
    const data = (await response.json()) as Record<string, unknown>;

    const rawMode = data.mode;
    const gpuAvailable = Boolean(data.gpuAvailable);
    const queuedJobs = Math.max(0, Number(data.queuedJobs ?? 0) || 0);
    const runningJobs = Math.max(0, Number(data.runningJobs ?? 0) || 0);
    const status =
      data.status === 'ok' || data.status === 'degraded'
        ? data.status
        : rawMode === 'REAL_GPU' ||
            rawMode === 'REAL_CPU' ||
            rawMode === 'CONFIGURED_MOCK' ||
            rawMode === 'FALLBACK_MOCK'
          ? 'ok'
          : 'offline';

    let mode: AiHealthStatus['mode'] = 'UNREACHABLE';
    if (
      rawMode === 'REAL_GPU' ||
      rawMode === 'REAL_CPU' ||
      rawMode === 'CONFIGURED_MOCK' ||
      rawMode === 'FALLBACK_MOCK' ||
      rawMode === 'UNREACHABLE'
    ) {
      mode = rawMode;
    } else if (rawMode === 'real') {
      mode = gpuAvailable ? 'REAL_GPU' : 'REAL_CPU';
    } else if (rawMode === 'mock') {
      mode = 'CONFIGURED_MOCK';
    }

    const backendOnline =
      typeof data.backendOnline === 'boolean' ? data.backendOnline : true;
    const aiServiceReachable =
      typeof data.aiServiceReachable === 'boolean'
        ? data.aiServiceReachable
        : mode !== 'UNREACHABLE' && status !== 'offline';

    const rawWorker = data.workerState;
    const workerState: AiHealthStatus['workerState'] =
      rawWorker === 'IDLE' ||
      rawWorker === 'BUSY' ||
      rawWorker === 'ERROR' ||
      rawWorker === 'OFFLINE'
        ? rawWorker
        : !aiServiceReachable || mode === 'UNREACHABLE'
          ? 'OFFLINE'
          : status === 'degraded'
            ? 'ERROR'
            : runningJobs > 0 || queuedJobs > 0
              ? 'BUSY'
              : 'IDLE';

    const defaultDevice =
      mode === 'REAL_GPU'
        ? 'CUDA GPU'
        : mode === 'REAL_CPU'
          ? 'CPU'
          : mode === 'CONFIGURED_MOCK'
            ? 'Deterministic Mock'
            : mode === 'FALLBACK_MOCK'
              ? 'Fallback Mock'
              : null;

    return {
      backendOnline,
      aiServiceReachable,
      mode,
      workerState,
      deviceName: typeof data.deviceName === 'string' ? data.deviceName : defaultDevice,
      queueDepth:
        typeof data.queueDepth === 'number' ? Math.max(0, data.queueDepth) : queuedJobs,
      lanUrls: Array.isArray(data.lanUrls)
        ? data.lanUrls.filter((u): u is string => typeof u === 'string')
        : [],
      lastError: typeof data.lastError === 'string' ? data.lastError : null,
      checkedAt: typeof data.checkedAt === 'string' ? data.checkedAt : nowIso,
      status,
      gpuAvailable,
      queuedJobs,
      runningJobs,
      version: typeof data.version === 'string' ? data.version : null,
    };
  } catch {
    return offlineFallback;
  }
}

export async function latestAiJob(token: string, postId: string): Promise<AiJobStatus | null> {
  const response = await fetchWithTimeout(`${API_BASE}/ai-jobs/posts/${postId}/latest`, {
    headers: { 'X-User-Token': token },
  });
  if (response.status === 404) return null;
  if (response.status === 401) {
    notifyUnauthorized();
  }
  if (!response.ok) throw new ApiError('Unable to load AI job status.', response.status);
  return (await response.json()) as AiJobStatus;
}

export async function retryGrading(token: string, postId: string): Promise<void> {
  await legacyRequest('/regrade_post', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, id: postId }),
  });
}

export async function fetchReport(
  token: string,
  jobId: string,
  kind: 'html' | 'zip',
): Promise<Blob> {
  const fileName = kind === 'html' ? 'report.html' : 'report.zip';
  const response = await fetchWithTimeout(
    `${API_BASE}/ai-artifacts/jobs/${encodeURIComponent(jobId)}/${fileName}`,
    { headers: { 'X-User-Token': token } },
    30_000,
  );
  if (response.status === 401) {
    notifyUnauthorized();
  }
  if (response.status === 401 || response.status === 403) {
    throw new ApiError('You do not have access to this report.', response.status);
  }
  if (response.status === 409) throw new ApiError('This report is not ready yet.', response.status);
  if (!response.ok) throw new ApiError('This report is unavailable.', response.status);
  return response.blob();
}

export async function fetchArtifactByUrl(token: string, artifactUrl: string): Promise<Blob> {
  const resolved = resolveArtifactUrl(artifactUrl);
  const response = await fetchWithTimeout(
    resolved,
    { headers: { 'X-User-Token': token } },
    30_000,
  );
  if (response.status === 401) {
    notifyUnauthorized();
  }
  if (!response.ok) throw new ApiError('Unable to download report artifact.', response.status);
  return response.blob();
}

// ── Posts & Feed ────────────────────────────────────────────────────────────

export async function listPosts(
  token: string,
  index = 0,
  count = 10,
  userId?: string,
): Promise<{ posts: PostItem[]; lastId: string; hasMore: boolean }> {
  try {
    const data = await legacyRequest<{ posts: PostItem[]; last_id?: string }>('/get_list_posts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        index: String(index),
        count: String(count),
        ...(userId ? { user_id: userId } : {}),
      }),
    });
    const posts = data.posts || [];
    return {
      posts,
      lastId: data.last_id || '',
      hasMore: posts.length >= count,
    };
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') {
      return { posts: [], lastId: '', hasMore: false };
    }
    throw error;
  }
}

export async function getSavedSearches(
  token: string,
  index = 0,
  count = 10,
): Promise<SavedSearchItem[]> {
  try {
    const data = await legacyRequest<SavedSearchItem[]>('/get_saved_search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, index: String(index), count: String(count) }),
    });
    return Array.isArray(data) ? data : [];
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') return [];
    throw error;
  }
}

export async function deleteSavedSearch(
  token: string,
  options: { searchId?: string; all?: boolean },
): Promise<void> {
  try {
    await legacyRequest('/del_saved_search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        all: options.all ? '1' : '0',
        ...(options.searchId ? { search_id: options.searchId } : {}),
      }),
    });
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') return;
    throw error;
  }
}

export async function searchPosts(
  token: string,
  keyword: string,
  index = 0,
  count = 20,
): Promise<SearchResult> {
  try {
    const data = await legacyRequest<SearchResult>('/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        keyword: keyword.trim(),
        index: String(index),
        count: String(count),
      }),
    });
    return {
      posts: data.posts || [],
      users: data.users || [],
    };
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') {
      return { posts: [], users: [] };
    }
    throw error;
  }
}

export interface CreatePostInput {
  token: string;
  described: string;
  left?: File | null;
  right?: File | null;
  courseId?: string;
  exerciseId?: string;
  referencePostId?: string;
  exerciseTag?: string;
}

export async function createPost(input: CreatePostInput): Promise<{ id: string }> {
  const form = new FormData();
  form.set('token', input.token);
  form.set('described', input.described);
  form.set('device_master', 'web');
  if (input.courseId) form.set('course_id', input.courseId);
  if (input.exerciseId) form.set('exercise_id', input.exerciseId);
  if (input.referencePostId) form.set('reference_post_id', input.referencePostId);
  if (input.exerciseTag) form.set('exercise_tag', input.exerciseTag);
  if (input.left) form.set('left_video', input.left);
  if (input.right) form.set('right_video', input.right);
  return legacyRequest<{ id: string }>(
    '/add_post',
    { method: 'POST', headers: { 'X-User-Token': input.token }, body: form },
    UPLOAD_TIMEOUT_MS,
  );
}

export interface EditPostInput {
  token: string;
  id: string;
  described?: string;
  videoIndices?: string;
  left?: File | null;
  right?: File | null;
}

export async function editPost(input: EditPostInput): Promise<{ id: string }> {
  const form = new FormData();
  form.set('token', input.token);
  form.set('id', input.id);
  if (input.described !== undefined) form.set('described', input.described);
  if (input.videoIndices) form.set('video_indices', input.videoIndices);
  if (input.left) form.set('left_video', input.left);
  if (input.right) form.set('right_video', input.right);
  return legacyRequest<{ id: string }>(
    '/edit_post',
    { method: 'POST', headers: { 'X-User-Token': input.token }, body: form },
    UPLOAD_TIMEOUT_MS,
  );
}

export async function deletePost(token: string, postId: string): Promise<void> {
  await legacyRequest(`/delete_post/${encodeURIComponent(postId)}`, {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      'X-User-Token': token,
    },
    body: JSON.stringify({ token }),
  });
}

// ── Social Interactions (Like, Comments, Report, Block) ─────────────────────

export async function likePost(
  token: string,
  postId: string,
): Promise<{ like: string; is_liked: string }> {
  return legacyRequest<{ like: string; is_liked: string }>('/like_post', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, id: postId }),
  });
}

export async function getComments(
  token: string,
  postId: string,
  index = 0,
  count = 30,
): Promise<CommentItem[]> {
  try {
    const res = await legacyRequest<{ data: CommentItem[] }>('/get_comment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        id: postId,
        index: String(index),
        count: String(count),
      }),
    });
    return res.data || [];
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') return [];
    throw error;
  }
}

export async function setComment(
  token: string,
  postId: string,
  comment: string,
): Promise<CommentItem[]> {
  await legacyRequest('/set_comment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token,
      id: postId,
      comment: comment.trim(),
      index: '0',
      count: '30',
    }),
  });
  // Re-fetch with get_comment so SystemBot score/detail_mistakes remain hydrated
  return getComments(token, postId, 0, 30);
}

export async function reportPost(
  token: string,
  postId: string,
  subject: string,
  details: string,
): Promise<void> {
  await legacyRequest('/report_post', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token,
      id: postId,
      subject: subject.trim(),
      details: details.trim(),
    }),
  });
}

export async function setBlockUser(
  token: string,
  userId: string,
  type: '0' | '1', // '0' = block, '1' = unblock
): Promise<void> {
  await legacyRequest('/set_block', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, userId, type }),
  });
}

export async function getBlockedUsers(
  token: string,
  index = 0,
  count = 50,
): Promise<BlockedUserItem[]> {
  try {
    const res = await legacyRequest<{ users: BlockedUserItem[] }>('/get_list_blocks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, index: String(index), count: String(count) }),
    });
    return res.users || [];
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') return [];
    throw error;
  }
}

// ── Courses & Enrollment ────────────────────────────────────────────────────

export async function getListCourses(
  token: string,
  index = 0,
  count = 50,
): Promise<CourseListingItem[]> {
  try {
    const res = await legacyRequest<{ courses: CourseListingItem[] }>('/get_list_courses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, index: String(index), count: String(count) }),
    });
    return res.courses || [];
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') return [];
    throw error;
  }
}

export async function getStudentCourses(
  token: string,
  studentId: string,
  index = 0,
  count = 50,
): Promise<EnrolledCourseItem[]> {
  try {
    const res = await legacyRequest<{ courses: EnrolledCourseItem[] }>(
      '/get_list_courses_of_student',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          user_id: studentId,
          index: String(index),
          count: String(count),
        }),
      },
    );
    return res.courses || [];
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') return [];
    throw error;
  }
}

export async function requestCourseEnrollment(
  token: string,
  courseId: string,
  studentId: string,
): Promise<void> {
  await legacyRequest('/set_request_course', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, course_id: courseId, user_id: studentId }),
  });
}

export async function getRequestedEnrollments(
  token: string,
  index = 0,
  count = 50,
): Promise<EnrollmentRequestItem[]> {
  try {
    const res = await legacyRequest<{ data: EnrollmentRequestItem[] }>(
      '/get_requested_enrollment',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, index: String(index), count: String(count) }),
      },
    );
    return res.data || [];
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') return [];
    throw error;
  }
}

export async function approveEnrollment(
  token: string,
  studentId: string,
  isAccept: '0' | '1',
): Promise<void> {
  await legacyRequest('/set_approve_enrollment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, user_id: studentId, is_accept: isAccept }),
  });
}

export async function getListStudents(
  token: string,
  index = 0,
  count = 50,
): Promise<StudentRosterItem[]> {
  try {
    const res = await legacyRequest<{ students: StudentRosterItem[] }>('/get_list_students', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, index: String(index), count: String(count) }),
    });
    return res.students || [];
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') return [];
    throw error;
  }
}

// ── 1-on-1 Messenger Chat ───────────────────────────────────────────────────

export async function getListConversations(
  token: string,
  index = 0,
  count = 30,
): Promise<ConversationListResponse> {
  try {
    const res = await legacyRequest<ConversationListResponse>('/get_list_conversation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, index: String(index), count: String(count) }),
    });
    return {
      data: res.data || [],
      numNewMessage: res.numNewMessage || '0',
    };
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') {
      return { data: [], numNewMessage: '0' };
    }
    throw error;
  }
}

export async function getConversation(
  token: string,
  target: { conversationId?: string; partnerId?: string },
  index = 0,
  count = 100,
): Promise<ConversationThreadResponse> {
  try {
    const res = await legacyRequest<ConversationThreadResponse>('/get_conversation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        index: String(index),
        count: String(count),
        ...(target.conversationId ? { conversationId: target.conversationId } : {}),
        ...(target.partnerId ? { partnerId: target.partnerId } : {}),
      }),
    });
    return {
      conversation: res.conversation || null,
      data: res.data || [],
    };
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') {
      return { conversation: null, data: [] };
    }
    throw error;
  }
}

export async function sendMessage(
  token: string,
  message: string,
  target: { conversationId?: string; partnerId?: string },
): Promise<{ messageId: string; conversationId: string; createdAt: string }> {
  return legacyRequest<{ messageId: string; conversationId: string; createdAt: string }>(
    '/set_send_message',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        message: message.trim(),
        ...(target.conversationId ? { conversationId: target.conversationId } : {}),
        ...(target.partnerId ? { partnerId: target.partnerId } : {}),
      }),
    },
  );
}

export async function markMessagesRead(
  token: string,
  target: { conversationId?: string; partnerId?: string },
): Promise<void> {
  try {
    await legacyRequest('/set_read_message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        ...(target.conversationId ? { conversationId: target.conversationId } : {}),
        ...(target.partnerId ? { partnerId: target.partnerId } : {}),
      }),
    });
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') return;
    throw error;
  }
}

export async function deleteMessage(token: string, messageId: string): Promise<void> {
  await legacyRequest('/delete_message', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, messageId }),
  });
}

export async function deleteConversation(
  token: string,
  target: { conversationId?: string; partnerId?: string },
): Promise<void> {
  await legacyRequest('/delete_conversation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      token,
      ...(target.conversationId ? { conversationId: target.conversationId } : {}),
      ...(target.partnerId ? { partnerId: target.partnerId } : {}),
    }),
  });
}

// ── Admin Management (Reports, Users CRUD, Post Inspection) ─────────────────

export async function getListReports(
  token: string,
  index = 0,
  count = 50,
): Promise<ReportRecord[]> {
  try {
    const res = await legacyRequest<ReportRecord[]>('/get_list_reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, index: String(index), count: String(count) }),
    });
    return Array.isArray(res) ? res : [];
  } catch (error) {
    if (error instanceof ApiError && error.code === '9994') return [];
    throw error;
  }
}

export async function getPostById(token: string, postId: string): Promise<PostItem | null> {
  try {
    const res = await legacyRequest<{
      id: string;
      described?: string;
      video?: { url: string; thumb: string; side?: 'left' | 'right' }[];
      left_video?: string | null;
      right_video?: string | null;
      created?: string;
      like?: string;
      comment?: string;
      is_liked?: string;
      exercise_id?: string;
      author?: { id: string; name: string; avatar: string; role?: Role };
    }>(`/get_post/${encodeURIComponent(postId)}`, {
      method: 'GET',
      headers: { 'X-User-Token': token },
    });
    return {
      post_id: res.id,
      described: res.described || '',
      video: res.video || [],
      left_video: res.left_video ?? null,
      right_video: res.right_video ?? null,
      created: res.created || '',
      like: res.like || '0',
      comment: res.comment || '0',
      is_liked: res.is_liked || '0',
      exercise_id: res.exercise_id || '',
      author: {
        id: res.author?.id || '',
        username: res.author?.name || 'SkillSocial User',
        avatar: res.author?.avatar || '',
        role: res.author?.role || 'HV',
      },
    };
  } catch (error) {
    if (error instanceof ApiError && (error.code === '9992' || error.code === '9994')) {
      return null;
    }
    throw error;
  }
}

export async function listAdminUsers(token: string): Promise<AdminUserRecord[]> {
  const res = await legacyRequest<AdminUserRecord[]>('/users', {
    method: 'GET',
    headers: { accept: 'application/json', 'X-User-Token': token },
  });
  return Array.isArray(res) ? res : [];
}

export interface CreateAdminUserInput {
  phonenumber: string;
  password: string;
  role: Role;
  username?: string;
  description?: string;
}

export async function createAdminUser(
  token: string,
  input: CreateAdminUserInput,
): Promise<AdminUserRecord> {
  return legacyRequest<AdminUserRecord>('/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-User-Token': token },
    body: JSON.stringify({
      phonenumber: input.phonenumber.trim(),
      password: input.password,
      role: input.role,
      ...(input.username?.trim() ? { username: input.username.trim() } : {}),
      ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    }),
  });
}

export interface UpdateAdminUserInput {
  phonenumber?: string;
  password?: string;
  role?: Role;
  username?: string;
  description?: string;
  status?: UserAccountStatus;
}

export async function updateAdminUser(
  token: string,
  userId: string,
  input: UpdateAdminUserInput,
): Promise<AdminUserRecord> {
  return legacyRequest<AdminUserRecord>(`/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', 'X-User-Token': token },
    body: JSON.stringify(input),
  });
}

export async function deleteAdminUser(token: string, userId: string): Promise<void> {
  await legacyRequest(`/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: { 'X-User-Token': token },
  });
}
