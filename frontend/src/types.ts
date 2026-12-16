export type Role = 'GV' | 'HV' | 'ADMIN';

export const SYSTEM_BOT_USER_ID = '00000000-0000-0000-0000-000000000001';

export interface Session {
  id: string;
  username: string;
  token: string;
  avatar?: string;
  role: Role;
}

export interface VideoItem {
  url: string;
  thumb: string;
  side?: 'left' | 'right';
}

export interface PostItem {
  post_id: string;
  described: string;
  video: VideoItem[];
  left_video?: string | null;
  right_video?: string | null;
  created: string;
  comment: string;
  like?: string;
  is_liked?: string;
  can_edit?: string;
  can_comment?: string;
  author: {
    id: string;
    username: string;
    avatar: string;
    role: Role;
  };
  exercise_id: string;
}

export interface Mistake {
  code: string;
  joint: string;
  startMs?: number;
  endMs?: number;
  severity?: 'low' | 'medium' | 'high';
  deviation?: number;
  unit?: string;
  message?: string;
}

export interface TimelinePoint {
  timeMs: number;
  score: number;
  worstJoint: string | null;
}

export interface AiJobStatus {
  id: string;
  externalJobId: string | null;
  jobType: 'reference' | 'grading';
  status: 'queued' | 'processing' | 'completed' | 'failed';
  stage: string;
  progress: number;
  score: number | null;
  summaryComment: string | null;
  mistakes: Mistake[];
  timeline: TimelinePoint[];
  error: { message?: string; code?: string } | null;
  hasReportHtml: boolean;
  hasReportZip: boolean;
  completedResult?: AiJobStatus;
}

export type AiHealthMode =
  | 'REAL_GPU'
  | 'REAL_CPU'
  | 'CONFIGURED_MOCK'
  | 'FALLBACK_MOCK'
  | 'UNREACHABLE';

export type AiWorkerState = 'IDLE' | 'BUSY' | 'ERROR' | 'OFFLINE';

export interface AiHealthStatus {
  backendOnline: boolean;
  aiServiceReachable: boolean;
  mode: AiHealthMode;
  workerState: AiWorkerState;
  deviceName: string | null;
  queueDepth: number;
  lanUrls: string[];
  lastError: string | null;
  checkedAt: string;
  // Backward-compatible legacy fields
  status: 'ok' | 'degraded' | 'offline';
  gpuAvailable: boolean;
  queuedJobs: number;
  runningJobs: number;
  version: string | null;
}

export interface SignupResult {
  verifyCode: string;
}

export interface CheckVerifyCodeResult {
  id: string;
  token: string;
}

export interface ChangeInfoAfterSignupResult {
  id: string;
  username: string;
  phonenumber: string;
  created: string;
  avatar: string;
}

export interface CommentDetailMistakes {
  schemaVersion?: string;
  jobId?: string;
  summaryComment?: string | null;
  mistakes?: Mistake[];
  timeline?: TimelinePoint[];
  artifacts?: {
    pose3dUrl?: string | null;
    reportHtmlUrl?: string | null;
    reportZipUrl?: string | null;
    pose3dPath?: string | null;
    reportHtmlPath?: string | null;
    reportZipPath?: string | null;
  };
}

export interface CommentItem {
  id: string;
  comment: string | null;
  score?: string | null;
  detail_mistakes?: string | null;
  created: string;
  poster: {
    id: string;
    name: string;
    avatar: string;
  };
}

export interface CourseListingItem {
  course_id: string;
  description: string;
  username: string;
  avatar: string;
  left_video: string;
  right_video: string;
  left_video_thumb: string;
  right_video_thumb: string;
  is_enrolled: string;
  is_requested: string;
}

export interface EnrolledCourseItem {
  id: string;
  name: string;
  avatar: string;
}

export interface StudentRosterItem {
  id: string;
  name: string;
  avatar: string;
}

export interface EnrollmentRequestItem {
  request: {
    id: string;
    user_name: string;
    avatar: string;
    created: string;
  };
}

export interface BlockedUserItem {
  id: string;
  name: string;
  avatar: string;
}

export interface SearchUserItem {
  id: string;
  username: string;
  avatar: string;
  role: Role;
}

export interface SearchResult {
  posts: PostItem[];
  users: SearchUserItem[];
}

export interface UserProfileInfo {
  id: string;
  username: string;
  phonenumber?: string;
  description?: string;
  avatar?: string;
  coverImage?: string;
  role?: Role;
  online?: string;
  created?: string;
  isRelated?: string;
  listing?: string;
  followed?: string;
  isBlocked?: string;
}

export interface NotificationItem {
  type: string;
  objectId: string;
  title: string;
  notificationId: string;
  created: string;
  avatar: string;
  group: string;
  read: string;
}

export interface NotificationsResponse {
  data: NotificationItem[];
  badge: string;
  lastUpdate: string;
}

export interface PushSettings {
  likeComment: string;
  fromFriends: string;
  requestedFriend: string;
  suggestedFriend: string;
  birthday: string;
  video: string;
  report: string;
  soundOn: string;
  notificationOn: string;
  vibrantOn: string;
  ledOn: string;
}

export type SoundAlertMode = 'off' | 'chime' | 'voice' | 'recorded';

export interface ChatPartner {
  id: string;
  username: string;
  avatar: string;
  role?: Role;
}

export interface ConversationSummary {
  id: string;
  partner: ChatPartner;
  lastmessage: {
    message: string;
    created: string;
    unread: string;
  } | null;
  created: string;
}

export interface ConversationListResponse {
  data: ConversationSummary[];
  numNewMessage: string;
}

export interface ChatMessageItem {
  messageId: string;
  message: string;
  unread: string;
  created: string;
  sender: {
    id: string;
    username: string;
    avatar: string;
  };
}

export interface ConversationThreadResponse {
  conversation: {
    id: string;
    partner: ChatPartner;
    isBlocked: string;
  } | null;
  data: ChatMessageItem[];
}

export type UserAccountStatus = 'ACTIVE' | 'LOCKED';

export interface AdminUserRecord {
  id: string;
  phonenumber: string;
  username: string | null;
  avatar: string | null;
  description: string | null;
  role: Role;
  status: UserAccountStatus;
  online: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface ReportRecord {
  id: string;
  subject: string;
  details: string;
  created: string;
  reporter: {
    id: string;
    username: string | null;
    avatar: string | null;
  };
  post: {
    id: string;
    content: string | null;
    media: string[];
  };
}

export interface SavedSearchItem {
  id: string;
  keyword: string;
  user_id: string;
  duration_min: string;
  duration_max: string;
  created: string;
}
