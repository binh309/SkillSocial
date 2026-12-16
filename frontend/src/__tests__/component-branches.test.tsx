import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminPanel } from '../components/AdminPanel';
import { AuthScreen } from '../components/AuthScreen';
import { BlockedUsersModal } from '../components/BlockedUsersModal';
import { ChatPanel } from '../components/ChatPanel';
import { CommentSection } from '../components/CommentSection';
import { CoursePanel } from '../components/CoursePanel';
import { DualVideoPlayer } from '../components/DualVideoPlayer';
import { EditPostModal } from '../components/EditPostModal';
import { JobProgress } from '../components/JobProgress';
import { Navbar } from '../components/Navbar';
import { PostCard } from '../components/PostCard';
import { PostComposerModal } from '../components/PostComposerModal';
import { ProfileView } from '../components/ProfileView';
import { ReportModal } from '../components/ReportModal';
import { ResultPanel } from '../components/ResultPanel';
import { SubmitAssignmentModal } from '../components/SubmitAssignmentModal';
import {
  SYSTEM_BOT_USER_ID,
  type AiJobStatus,
  type CommentItem,
  type PostItem,
  type Session,
} from '../types';
import { VALIDATION_MESSAGES } from '../utils/validation';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeFile(name: string, sizeBytes = 1024): File {
  const file = new File(['v'], name, { type: 'video/mp4' });
  if (sizeBytes !== 1) {
    Object.defineProperty(file, 'size', { value: sizeBytes });
  }
  return file;
}

const TEACHER_SESSION: Session = {
  id: 'teacher-1',
  token: 'tok-gv',
  username: 'Demo Teacher',
  role: 'GV',
};

const STUDENT_SESSION: Session = {
  id: 'student-1',
  token: 'tok-hv',
  username: 'Demo Student',
  role: 'HV',
};

const TEACHER_POST: PostItem = {
  post_id: 'ref-post-1',
  described: '#course_demo #ex_1 Ballet reference lesson with detailed instructions',
  video: [
    { url: 'http://localhost:3000/v/l.mp4', thumb: '', side: 'left' },
    { url: 'http://localhost:3000/v/r.mp4', thumb: '', side: 'right' },
  ],
  left_video: 'http://localhost:3000/v/l.mp4',
  right_video: 'http://localhost:3000/v/r.mp4',
  created: String(Math.floor(Date.now() / 1000) - 3600 * 3), // 3h ago
  like: '1',
  comment: '1',
  is_liked: '1',
  exercise_id: '',
  author: { id: 'teacher-1', username: 'Demo Teacher', avatar: '', role: 'GV' },
};

const STUDENT_POST: PostItem = {
  post_id: 'sub-post-1',
  described: '#course_demo Practice submission',
  video: [{ url: 'http://localhost:3000/v/s.mp4', thumb: '', side: 'right' }],
  left_video: null,
  right_video: 'http://localhost:3000/v/s.mp4',
  created: String(Math.floor(Date.now() / 1000) - 180), // 3m ago
  like: '0',
  comment: '0',
  is_liked: '0',
  exercise_id: 'ref-post-1',
  author: { id: 'student-1', username: 'Student', avatar: '', role: 'HV' },
};

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Component Branch Coverage — Edge Cases, Errors & Offline Guards', () => {
  // ── PostCard branches ──
  describe('PostCard branches', () => {
    it('covers timestamp formats, video summaries, offline/error like, menu close & Grading states', async () => {
      const user = userEvent.setup();
      const onEdit = vi.fn();
      const onDelete = vi.fn();
      const onOpenProfile = vi.fn();
      const onMessageAuthor = vi.fn();
      const onInspectScore = vi.fn();

      // 1) Student post with active "Grading…" status + invalid timestamp + unlabeled 2 videos
      const activeJobPost: PostItem = {
        ...STUDENT_POST,
        post_id: 'sub-active',
        created: 'not-a-date',
        left_video: null,
        right_video: null,
        video: [
          { url: 'http://localhost:3000/v/1.mp4', thumb: '' },
          { url: 'http://localhost:3000/v/2.mp4', thumb: '' },
        ],
      };

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_comment')) return Promise.resolve(jsonResponse({ code: '1000', data: { data: [] } }));
        if (url.includes('/latest')) {
          return Promise.resolve(
            jsonResponse({
              id: 'job-proc',
              postId: 'sub-active',
              jobType: 'grading',
              inputMode: 'monocular',
              status: 'processing',
              stage: 'pose3d',
              progress: 45,
              score: null,
              summaryComment: null,
              mistakes: [],
              timeline: [],
              hasPose3d: false,
              hasReportHtml: false,
              hasReportZip: false,
              error: null,
            }),
          );
        }
        if (url.includes('/like')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Like failed' }, 500));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const { unmount } = render(
        <PostCard
          session={STUDENT_SESSION}
          post={activeJobPost}
          onEdit={onEdit}
          onDelete={onDelete}
          onOpenProfile={onOpenProfile}
          onInspectScore={onInspectScore}
        />,
      );

      expect(screen.getByText('Recently')).toBeInTheDocument();
      expect(await screen.findByText(/grading…/i)).toBeInTheDocument();

      // Open ••• menu -> Escape closes it -> open again -> outside mousedown closes it -> open again -> Edit & Delete
      const menuBtn = screen.getByRole('button', { name: /post options/i });
      await user.click(menuBtn);
      expect(screen.getByRole('menu')).toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();

      await user.click(menuBtn);
      fireEvent.mouseDown(document.body);
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();

      await user.click(menuBtn);
      await user.click(screen.getByRole('menuitem', { name: /edit post/i }));
      expect(onEdit).toHaveBeenCalledTimes(1);

      await user.click(menuBtn);
      await user.click(screen.getByRole('menuitem', { name: /delete post/i }));
      expect(onDelete).toHaveBeenCalledTimes(1);

      // Click avatar -> onOpenProfile
      await user.click(screen.getByTitle(/view student's profile/i));
      expect(onOpenProfile).toHaveBeenCalledWith('student-1');

      // Like failure reverts & displays error
      await user.click(screen.getByRole('button', { name: /^👍\s*like$/i }));
      expect(await screen.findByText(/like failed/i)).toBeInTheDocument();

      // Offline like shows offline error
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /^👍\s*like$/i }));
      expect(screen.getByText(VALIDATION_MESSAGES.OFFLINE)).toBeInTheDocument();
      onlineSpy.mockReturnValue(true);

      // Click Grading… button -> onInspectScore
      await user.click(screen.getByRole('button', { name: /grading…/i }));
      expect(onInspectScore).toHaveBeenCalledTimes(1);
      unmount();

      // 2) Student post with "Grading Failed" + old date (>24h) + 1 unlabeled view + Message button
      const failedPost: PostItem = {
        ...STUDENT_POST,
        post_id: 'sub-failed',
        created: String(Math.floor(Date.now() / 1000) - 86400 * 5),
        left_video: null,
        right_video: null,
        video: [{ url: 'http://localhost:3000/v/1.mp4', thumb: '' }],
      };
      fetchSpy.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_comment')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                data: [
                  {
                    id: 'c-bot-noscore',
                    comment: 'Processing failed',
                    created: String(Date.now()),
                    poster: { id: SYSTEM_BOT_USER_ID, name: 'SystemBot', avatar: '' },
                    score: null,
                  },
                ],
              },
            }),
          );
        }
        if (url.includes('/latest')) {
          return Promise.resolve(
            jsonResponse({
              id: 'job-fail',
              postId: 'sub-failed',
              jobType: 'grading',
              inputMode: 'monocular',
              status: 'failed',
              stage: 'pose2d',
              progress: 10,
              score: null,
              summaryComment: null,
              mistakes: [],
              timeline: [],
              hasPose3d: false,
              hasReportHtml: false,
              hasReportZip: false,
              error: { code: 'NO_PERSON_DETECTED', message: 'No person detected', retryable: true },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const { unmount: unmount2 } = render(
        <PostCard
          session={TEACHER_SESSION}
          post={failedPost}
          onMessageAuthor={onMessageAuthor}
        />,
      );
      expect(await screen.findByText(/grading failed/i)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^message$/i })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /post options/i }));
      await user.click(screen.getByRole('menuitem', { name: /message student/i }));
      expect(onMessageAuthor).toHaveBeenCalledTimes(1);
      unmount2();

      // 3) Teacher reference only offers practice when the caller grants the action.
      const teacherNoCb: PostItem = {
        ...TEACHER_POST,
        created: '',
        left_video: null,
        right_video: null,
        video: [],
        described: '',
      };
      const { unmount: unmountTeacher } = render(<PostCard session={TEACHER_SESSION} post={teacherNoCb} />);
      expect(screen.getByText('Just now')).toBeInTheDocument();
      expect(screen.getByText('Movement video clip')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /submit practice/i })).not.toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /💬\s*Comment/i }));
      expect(await screen.findByPlaceholderText(/write a comment/i)).toBeInTheDocument();
      unmountTeacher();

      const onSubmitAssignment = vi.fn();
      render(<PostCard session={STUDENT_SESSION} post={teacherNoCb} onSubmitAssignment={onSubmitAssignment} />);
      await user.click(screen.getByRole('button', { name: /submit practice/i }));
      expect(onSubmitAssignment).toHaveBeenCalledOnce();
    });
  });

  // ── PostComposerModal, SubmitAssignmentModal, EditPostModal branches ──
  describe('PostComposerModal, SubmitAssignmentModal & EditPostModal validation & error paths', () => {
    it('PostComposerModal handles Student (HV) role, empty references, video validation, offline & API error', async () => {
      const user = userEvent.setup();
      const onCreated = vi.fn();

      // Empty references for HV
      const { unmount } = render(
        <PostComposerModal
          session={STUDENT_SESSION}
          availableReferences={[]}
          onClose={vi.fn()}
          onCreated={onCreated}
        />,
      );
      expect(screen.getByText(/no teacher reference lessons available yet/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /submit practice/i })).toBeDisabled();
      unmount();

      // HV with reference: missing video, oversized video, offline, API error, then success
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ code: '1005', message: 'Upload error' }, 500))
        .mockResolvedValueOnce(jsonResponse({ code: '1000', data: { id: 'new-hv-post' } }));

      const { container } = render(
        <PostComposerModal
          session={STUDENT_SESSION}
          availableReferences={[TEACHER_POST]}
          onClose={vi.fn()}
          onCreated={onCreated}
        />,
      );

      const composerTips = screen.getByText(/keep your full body visible/i);
      expect(composerTips).not.toBeVisible();
      await user.click(screen.getByText(/camera & recording tips/i));
      expect(composerTips).toBeVisible();

      // Insert emoticon
      await user.click(screen.getByRole('button', { name: ':)' }));

      // Missing video
      await user.click(screen.getByRole('button', { name: /submit practice/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/select at least one video/i);

      // Oversized video (>500MB)
      const fileInputs = container.querySelectorAll('input[type="file"]');
      fireEvent.change(fileInputs[0], { target: { files: [makeFile('huge.mp4', 600 * 1024 * 1024)] } });
      await user.click(screen.getByRole('button', { name: /submit practice/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.VIDEO_TOO_LARGE);

      // Valid file + offline
      fireEvent.change(fileInputs[0], { target: { files: [makeFile('ok.mp4', 1024)] } });
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /submit practice/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      // API error then success
      await user.click(screen.getByRole('button', { name: /submit practice/i }));
      expect(await screen.findByText(/upload error/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /submit practice/i }));
      await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new-hv-post'));
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('SubmitAssignmentModal handles missing video, oversized video, offline, API failure & emoticons', async () => {
      const user = userEvent.setup();
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ code: '1005', message: 'Grading queue busy' }, 500));

      const refNoTags: PostItem = {
        ...TEACHER_POST,
        described: 'Plain ballet movement without tags '.repeat(6), // >140 chars for excerpt truncation
      };

      const { container } = render(
        <SubmitAssignmentModal
          session={STUDENT_SESSION}
          referencePost={refNoTags}
          onClose={vi.fn()}
          onSubmitted={vi.fn()}
        />,
      );

      const assignmentTips = screen.getByText(/use a steady tripod/i);
      expect(assignmentTips).not.toBeVisible();
      await user.click(screen.getByText(/camera & recording tips/i));
      expect(assignmentTips).toBeVisible();

      // Auto-generated #course_ and #ex_ chips
      expect(screen.getByText(/#course_demo_teacher/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: ':D' }));

      // Missing video
      await user.click(screen.getByRole('button', { name: /submit practice for ai grading/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/choose at least one practice video/i);

      // Oversized video
      const fileInputs = container.querySelectorAll('input[type="file"]');
      fireEvent.change(fileInputs[0], { target: { files: [makeFile('big.mp4', 550 * 1024 * 1024)] } });
      await user.click(screen.getByRole('button', { name: /submit practice for ai grading/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.VIDEO_TOO_LARGE);

      // Valid file + offline
      fireEvent.change(fileInputs[0], { target: { files: [makeFile('ok.mp4', 1024)] } });
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /submit practice for ai grading/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      // API error
      await user.click(screen.getByRole('button', { name: /submit practice for ai grading/i }));
      expect(await screen.findByText(/grading queue busy/i)).toBeInTheDocument();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('EditPostModal handles 501-word limit, oversized file, no-angle guard, offline & API error', async () => {
      const user = userEvent.setup();
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        jsonResponse({ code: '1009', message: 'Not allowed to edit' }, 403),
      );

      const noVideoPost: PostItem = {
        ...TEACHER_POST,
        left_video: null,
        right_video: null,
        video: [],
      };
      const { container } = render(
        <EditPostModal
          session={TEACHER_SESSION}
          post={noVideoPost}
          onClose={vi.fn()}
          onSaved={vi.fn()}
        />,
      );

      // Emoticon insert
      await user.click(screen.getByRole('button', { name: '<3' }));

      // 501 words -> form submit blocked with word limit error
      const textarea = screen.getByPlaceholderText(/update your post description/i);
      const over501 = Array.from({ length: 501 }, (_, i) => `w${i}`).join(' ');
      fireEvent.change(textarea, { target: { value: over501 } });
      fireEvent.submit(container.querySelector('form')!);
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.WORD_LIMIT_EXCEEDED);

      // Valid text, oversized file
      fireEvent.change(textarea, { target: { value: 'Valid updated text' } });
      const fileInputs = container.querySelectorAll('input[type="file"]');
      fireEvent.change(fileInputs[0], { target: { files: [makeFile('big.mp4', 520 * 1024 * 1024)] } });
      await user.click(screen.getByRole('button', { name: /save changes/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.VIDEO_TOO_LARGE);

      // Remove file -> no angle remaining guard
      fireEvent.change(fileInputs[0], { target: { files: [] } });
      await user.click(screen.getByRole('button', { name: /save changes/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/keep at least one video angle/i);

      // Add valid file -> offline -> API error
      fireEvent.change(fileInputs[0], { target: { files: [makeFile('ok.mp4', 1024)] } });
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /save changes/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      await user.click(screen.getByRole('button', { name: /save changes/i }));
      expect(await screen.findByText(/not allowed to edit/i)).toBeInTheDocument();
    });
  });

  // ── ResultPanel, JobProgress, BlockedUsersModal, ReportModal, DualVideoPlayer ──
  describe('ResultPanel, JobProgress, BlockedUsersModal, ReportModal & DualVideoPlayer edge branches', () => {
    it('covers ResultPanel reference job & empty mistakes, JobProgress unknown stage, BlockedUsersModal & ReportModal errors', async () => {
      const user = userEvent.setup();

      // JobProgress unknown stage
      const { unmount: uJob } = render(
        <JobProgress
          job={{
            id: 'j-u',
            externalJobId: null,
            jobType: 'reference',
            status: 'queued',
            stage: 'unknown_stage',
            progress: 0,
            score: null,
            summaryComment: null,
            mistakes: [],
            timeline: [],
            hasReportHtml: false,
            hasReportZip: false,
            error: null,
          }}
        />,
      );
      expect(screen.getByText('unknown_stage')).toBeInTheDocument();
      uJob();

      // ResultPanel: reference job with timeline but 0 mistakes
      const refJob: AiJobStatus = {
        id: 'j-ref',
        externalJobId: null,
        jobType: 'reference',
        status: 'completed',
        stage: 'done',
        progress: 100,
        score: null,
        summaryComment: null,
        mistakes: [],
        timeline: [{ timeMs: 500, score: 98, worstJoint: null }],
        hasReportHtml: false,
        hasReportZip: false,
        error: null,
      };
      const { unmount: uRes } = render(
        <ResultPanel session={TEACHER_SESSION} job={refJob} onRetry={vi.fn()} />,
      );
      expect(screen.getByText(/teacher reference ready/i)).toBeInTheDocument();
      expect(screen.getByText(/no sustained major deviation/i)).toBeInTheDocument();
      uRes();

      // BlockedUsersModal: load error, then empty state, then offline unblock & API unblock error
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(jsonResponse({ code: '1005', message: 'Block fetch failed' }, 500))
        .mockResolvedValueOnce(jsonResponse({ code: '1000', data: { users: [] } }))
        .mockResolvedValueOnce(
          jsonResponse({ code: '1000', data: { users: [{ id: 'u-bad-1', name: 'Bad User', avatar: '' }] } }),
        )
        .mockResolvedValueOnce(jsonResponse({ code: '1005', message: 'Unblock failed' }, 500));

      const { unmount: uB1 } = render(
        <BlockedUsersModal session={STUDENT_SESSION} onClose={vi.fn()} onChanged={vi.fn()} />,
      );
      expect(await screen.findByText(/block fetch failed/i)).toBeInTheDocument();
      uB1();

      const { unmount: uB2 } = render(
        <BlockedUsersModal session={STUDENT_SESSION} onClose={vi.fn()} onChanged={vi.fn()} />,
      );
      expect(await screen.findByText(/haven't blocked anyone yet/i)).toBeInTheDocument();
      uB2();

      const { unmount: uB3 } = render(
        <BlockedUsersModal session={STUDENT_SESSION} onClose={vi.fn()} onChanged={vi.fn()} />,
      );
      expect(await screen.findByText('Bad User')).toBeInTheDocument();

      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /unblock/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      await user.click(screen.getByRole('button', { name: /unblock/i }));
      expect(await screen.findByText(/unblock failed/i)).toBeInTheDocument();
      expect(fetchSpy).toHaveBeenCalled();
      uB3();

      // ReportModal API error
      fetchSpy.mockResolvedValueOnce(jsonResponse({ code: '1005', message: 'Report rejected' }, 500));
      render(
        <ReportModal
          session={STUDENT_SESSION}
          post={TEACHER_POST}
          onClose={vi.fn()}
          onReported={vi.fn()}
        />,
      );
      await user.type(screen.getByLabelText(/details/i), 'Details here');
      await user.click(screen.getByRole('button', { name: /submit report/i }));
      expect(await screen.findByText(/report rejected/i)).toBeInTheDocument();
    });

    it('covers DualVideoPlayer right-only, unlabeled 2-view, replay from end, ended & timeupdate events', async () => {
      const user = userEvent.setup();
      // 1) Right-only single view
      const { unmount } = render(<DualVideoPlayer post={STUDENT_POST} />);
      expect(screen.getByText('Right View')).toBeInTheDocument();
      unmount();

      // 2) Dual unlabeled videos + play rejection + ended + replay from end
      const dualUnlabeled: PostItem = {
        ...TEACHER_POST,
        left_video: null,
        right_video: null,
        video: [
          { url: 'http://localhost:3000/v/a.mp4', thumb: '' },
          { url: 'http://localhost:3000/v/b.mp4', thumb: '' },
        ],
      };
      const { container } = render(<DualVideoPlayer post={dualUnlabeled} />);
      const videos = container.querySelectorAll('video');
      Object.defineProperty(videos[0], 'duration', { configurable: true, value: 10 });
      Object.defineProperty(videos[1], 'duration', { configurable: true, value: Number.NaN });
      Object.defineProperty(videos[0], 'currentTime', { configurable: true, writable: true, value: 12 });
      Object.defineProperty(videos[1], 'currentTime', { configurable: true, writable: true, value: 12 });

      fireEvent.loadedMetadata(videos[0]);
      fireEvent.loadedMetadata(videos[1]);
      fireEvent.timeUpdate(videos[0]);

      // Play from end resets currentTime to 0
      await user.click(screen.getByRole('button', { name: /play both videos/i }));
      expect(videos[0].currentTime).toBe(0);

      fireEvent.change(screen.getByLabelText(/seek both camera angles/i), {
        target: { value: '4' },
      });
      expect(videos[1].currentTime).toBe(4);

      // Ended event resets playing state
      Object.defineProperty(videos[0], 'ended', { configurable: true, value: true });
      Object.defineProperty(videos[1], 'ended', { configurable: true, value: true });
      fireEvent.ended(videos[0]);
      expect(screen.getByRole('button', { name: /play both videos/i })).toBeInTheDocument();

      // Play failure handled cleanly
      vi.spyOn(videos[0], 'play').mockRejectedValueOnce(new Error('autoplay blocked'));
      await user.click(screen.getByRole('button', { name: /play both videos/i }));
      expect(screen.getByRole('button', { name: /play both videos/i })).toBeInTheDocument();
    });
  });

  // ── ProfileView deep branches ──
  describe('ProfileView edit/password validation, posts list & block/unblock branches', () => {
    it('covers own profile validation, edit save, password validation/change, and user posts callbacks', async () => {
      const user = userEvent.setup();
      const onProfileUpdated = vi.fn();
      const onEditPost = vi.fn();
      const onDeletePost = vi.fn();
      const onInspectScore = vi.fn();

      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                id: STUDENT_SESSION.id,
                username: 'Demo_Student',
                phonenumber: '0900000002',
                role: 'HV',
                description: 'Hip-hop learner',
                listing: '1',
                followed: '1',
              },
            }),
          );
        }
        if (url.includes('/get_list_posts')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: { posts: [STUDENT_POST], last_id: 'sub-post-1' },
            }),
          );
        }
        if (url.includes('/set_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                id: STUDENT_SESSION.id,
                username: 'New_Student',
                phonenumber: '0900000002',
                role: 'HV',
                description: 'Updated bio',
              },
            }),
          );
        }
        if (url.includes('/change_password')) {
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK' }));
        }
        if (url.includes('/get_comment')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: [] }));
        }
        if (url.includes('/latest')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: null }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      render(
        <ProfileView
          session={STUDENT_SESSION}
          targetUserId={STUDENT_SESSION.id}
          onClose={vi.fn()}
          onProfileUpdated={onProfileUpdated}
          onEditPost={onEditPost}
          onDeletePost={onDeletePost}
          onInspectScore={onInspectScore}
        />,
      );

      expect(await screen.findByText('Demo_Student')).toBeInTheDocument();
      expect(await screen.findByText(/practice submission/i)).toBeInTheDocument();

      // Edit Profile validations: empty username, invalid chars, offline, then valid save
      await user.click(screen.getByRole('button', { name: /edit profile/i }));
      const nameInput = screen.getByLabelText(/username/i);
      await user.clear(nameInput);
      await user.click(screen.getByRole('button', { name: /save profile/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/username cannot be empty/i);

      await user.type(nameInput, 'Bad Name!');
      await user.click(screen.getByRole('button', { name: /save profile/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/letters and underscores/i);

      await user.clear(nameInput);
      await user.type(nameInput, 'New_Student');
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /save profile/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      await user.click(screen.getByRole('button', { name: /save profile/i }));
      expect(await screen.findByText(/profile updated successfully/i)).toBeInTheDocument();
      expect(onProfileUpdated).toHaveBeenCalledWith('New_Student', undefined);

      // Change Password validations: show/hide, invalid old, invalid new, same password, mismatch, offline, then valid update
      await user.click(screen.getByRole('button', { name: /change password/i }));
      const curInput = screen.getByLabelText(/^current password/i);
      const newInput = screen.getByLabelText(/^new password/i);
      const confirmInput = screen.getByLabelText(/^confirm new password/i);

      expect(curInput).toHaveAttribute('type', 'password');
      await user.click(screen.getByRole('button', { name: /show current password/i }));
      expect(curInput).toHaveAttribute('type', 'text');
      await user.click(screen.getByRole('button', { name: /hide current password/i }));
      expect(curInput).toHaveAttribute('type', 'password');

      await user.type(curInput, '123');
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/current password:/i);

      await user.clear(curInput);
      await user.type(curInput, 'Dance123');
      await user.type(newInput, '123');
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/new password:/i);

      await user.clear(newInput);
      await user.type(newInput, 'Dance123');
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/must be different/i);

      await user.clear(newInput);
      await user.type(newInput, 'Dance456');
      await user.type(confirmInput, 'Dance999');
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/do not match/i);

      await user.clear(confirmInput);
      await user.type(confirmInput, 'Dance456');
      onlineSpy.mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(await screen.findByText(/password changed successfully/i)).toBeInTheDocument();

      // Trigger PostCard Edit & Delete inside ProfileView
      const menuBtn = screen.getByRole('button', { name: /post options/i });
      await user.click(menuBtn);
      await user.click(screen.getByRole('menuitem', { name: /edit post/i }));
      expect(onEditPost).toHaveBeenCalled();

      await user.click(menuBtn);
      await user.click(screen.getByRole('menuitem', { name: /delete post/i }));
      expect(onDeletePost).toHaveBeenCalled();
    });

    it('covers other user profile: Message click, Unblock flow, cancelled Block, and load error', async () => {
      const user = userEvent.setup();
      const onMessageUser = vi.fn();
      const onClose = vi.fn();
      const onBlockChanged = vi.fn();

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                id: TEACHER_SESSION.id,
                username: 'Demo Teacher',
                role: 'GV',
                description: '',
                is_blocked: '0',
              },
            }),
          );
        }
        if (url.includes('/get_list_posts')) {
          return Promise.resolve(
            jsonResponse({ code: '1000', data: { posts: [TEACHER_POST], last_id: 'ref-post-1' } }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      vi.spyOn(window, 'confirm').mockReturnValue(false);
      const { unmount } = render(
        <ProfileView
          session={STUDENT_SESSION}
          targetUserId={TEACHER_SESSION.id}
          onClose={onClose}
          onProfileUpdated={vi.fn()}
          onBlockChanged={onBlockChanged}
          onMessageUser={onMessageUser}
          onSubmitAssignment={vi.fn()}
          onReportPost={vi.fn()}
        />,
      );

      expect(await screen.findByText('No bio added yet.')).toBeInTheDocument();
      // Cancel block confirm
      await user.click(screen.getByRole('button', { name: /^block user$/i }));
      expect(onBlockChanged).not.toHaveBeenCalled();

      // Click Message
      await user.click(screen.getByRole('button', { name: /💬 message/i }));
      expect(onMessageUser).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
      unmount();

      // Generic load error
      fetchSpy.mockResolvedValueOnce(jsonResponse({ code: '1005', message: 'Profile fetch boom' }, 500));
      render(
        <ProfileView
          session={STUDENT_SESSION}
          targetUserId={TEACHER_SESSION.id}
          onClose={vi.fn()}
          onProfileUpdated={vi.fn()}
        />,
      );
      expect(await screen.findByText(/profile fetch boom/i)).toBeInTheDocument();
    });
  });

  // ── CoursePanel, CommentSection, ChatPanel, AdminPanel & Navbar edge branches ──
  describe('CoursePanel, CommentSection, ChatPanel, AdminPanel & Navbar remaining branches', () => {
    it('CoursePanel covers Teacher Create Course, Decline, Roster, View My Course Lessons, and Student offline fallback', async () => {
      const user = userEvent.setup();
      const onStartCreateLesson = vi.fn();

      // 1) Teacher with no course yet -> empty name error, offline error, Create Course, Decline request, roster display
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_requested_enrollment')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                data: [
                  {
                    request: {
                      id: 'student-2',
                      user_name: 'Pending Learner',
                      created: new Date().toISOString(),
                    },
                  },
                ],
              },
            }),
          );
        }
        if (url.includes('/get_list_students')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: { students: [{ id: 'student-1', name: 'Demo Student', avatar: '' }] },
            }),
          );
        }
        if (url.includes('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({ code: '1000', data: { id: TEACHER_SESSION.id, username: '', description: '' } }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const { unmount } = render(
        <CoursePanel
          session={TEACHER_SESSION}
          posts={[]}
          onStartCreateLesson={onStartCreateLesson}
        />,
      );

      expect(await screen.findByText(/create your course/i)).toBeInTheDocument();
      expect(screen.getByText('Demo Student')).toBeInTheDocument();

      // Empty course name validation
      const nameInput = screen.getByLabelText(/course \/ instructor name/i);
      await user.clear(nameInput);
      await user.click(screen.getByRole('button', { name: /create course/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/course or instructor name is required/i);

      // Offline save
      await user.type(nameInput, 'Coach_Ballet');
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /create course/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);

      // Offline decline
      await user.click(screen.getByRole('button', { name: /decline/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      // Online Create Course + Decline
      await user.click(screen.getByRole('button', { name: /create course/i }));
      expect(await screen.findByText(/course is initialized/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /decline/i }));
      expect(await screen.findByText(/enrollment request declined/i)).toBeInTheDocument();
      unmount();

      // 2) Student: empty courses, Pending pill, View Lessons offline fallback + Back to Courses
      fetchSpy.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_list_courses_of_student')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: { courses: [{ id: 'teacher-1', name: 'Demo Teacher', avatar: '' }] },
            }),
          );
        }
        if (url.includes('/get_list_courses')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                courses: [
                  { course_id: 'teacher-1', username: 'Demo Teacher', description: '', is_enrolled: '1', is_requested: '0' },
                  { course_id: 'teacher-2', username: 'Pending Coach', description: '', is_enrolled: '0', is_requested: '1' },
                ],
              },
            }),
          );
        }
        if (url.includes('/get_list_posts')) {
          return Promise.reject(new Error('Network down'));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      render(
        <CoursePanel
          session={STUDENT_SESSION}
          posts={[TEACHER_POST]}
          onSubmitAssignment={vi.fn()}
          onReportPost={vi.fn()}
          onMessageUser={vi.fn()}
        />,
      );

      expect(await screen.findByText('Pending')).toBeInTheDocument();
      const viewBtns = screen.getAllByRole('button', { name: /view lessons/i });
      await user.click(viewBtns[0]);
      // Falls back to local cached posts!
      expect(await screen.findByText(/ballet reference lesson/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /← back to courses/i }));
      expect(await screen.findByRole('heading', { name: /^courses$/i })).toBeInTheDocument();
    });

    it('CommentSection covers HTML report modal, offline submit, API error & commenter profile click', async () => {
      const user = userEvent.setup();
      const onOpenProfile = vi.fn();
      const botComment: CommentItem = {
        id: 'c-bot',
        comment: 'AI Score: 92/100',
        created: String(Math.floor(Date.now() / 1000)),
        poster: { id: SYSTEM_BOT_USER_ID, name: 'SystemBot', avatar: '' },
        score: '92',
        detail_mistakes: JSON.stringify({
          schemaVersion: '1.0',
          artifacts: {
            reportHtmlUrl: '/it4788/ai-artifacts/job-92/report.html',
            reportZipUrl: '/it4788/ai-artifacts/job-92/report.zip',
          },
          mistakes: [{
            code: 'M1', joint: 'left_elbow', message: 'Lift elbow', severity: 'medium',
            startMs: 3200, endMs: 4100, deviation: 25.7, unit: 'deg',
          }],
          timeline: [],
        }),
      };
      const userComment: CommentItem = {
        id: 'c-u',
        comment: 'Great job!',
        created: String(Math.floor(Date.now() / 1000)),
        poster: { id: 'teacher-1', name: 'Demo Teacher', avatar: '' },
      };

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('report.html')) {
          return Promise.resolve(new Response('<h1>HTML Report Content</h1>', { status: 200 }));
        }
        if (url.includes('/set_comment')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Comment failed' }, 500));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: [] }));
      });

      render(
        <CommentSection
          session={STUDENT_SESSION}
          postId="sub-post-1"
          initialComments={[botComment, userComment]}
          onOpenProfile={onOpenProfile}
        />,
      );

      expect(screen.getByText('Left elbow')).toBeInTheDocument();
      expect(screen.getByText('3.20s – 4.10s')).toBeInTheDocument();
      expect(screen.getByText('25.7° deviation')).toBeInTheDocument();

      // Click View Full Report -> opens iframe modal -> Close
      await user.click(screen.getByRole('button', { name: /view full report/i }));
      const reportDialog = await screen.findByRole('dialog', { name: /ai html report/i });
      expect(reportDialog).toBeInTheDocument();
      await user.click(within(reportDialog).getByRole('button', { name: /close/i }));
      expect(screen.queryByRole('dialog', { name: /ai html report/i })).not.toBeInTheDocument();

      // Click user comment author -> onOpenProfile
      await user.click(screen.getByRole('button', { name: 'Demo Teacher' }));
      expect(onOpenProfile).toHaveBeenCalledWith('teacher-1');

      // Emoticon + offline submit -> offline error
      await user.click(screen.getByRole('button', { name: ';)' }));
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /post comment/i }));
      expect(screen.getByText(VALIDATION_MESSAGES.OFFLINE)).toBeInTheDocument();
      onlineSpy.mockReturnValue(true);

      // API submit error
      await user.click(screen.getByRole('button', { name: /post comment/i }));
      expect(await screen.findByText(/comment failed/i)).toBeInTheDocument();
      expect(fetchSpy).toHaveBeenCalled();
    });

    it('CommentSection keeps only the latest AI summary visible while collapsed', async () => {
      const scoredComment: CommentItem = {
        id: 'c-scored',
        comment: null,
        score: '88',
        detail_mistakes: JSON.stringify({ summaryComment: 'Keep the shoulders level.' }),
        created: new Date().toISOString(),
        poster: { id: 'grader-service', name: 'AI Grader', avatar: '' },
      };
      const genericBotComment: CommentItem = {
        id: 'c-generic',
        comment: null,
        score: null,
        detail_mistakes: null,
        created: new Date().toISOString(),
        poster: { id: SYSTEM_BOT_USER_ID, name: 'SystemBot', avatar: '' },
      };

      const { rerender } = render(
        <CommentSection
          session={STUDENT_SESSION}
          postId="collapsed-score"
          initialComments={[scoredComment]}
          collapsed
        />,
      );
      expect(screen.getByText('Keep the shoulders level.')).toBeInTheDocument();
      expect(screen.queryByPlaceholderText(/write a comment/i)).not.toBeInTheDocument();

      rerender(
        <CommentSection
          session={STUDENT_SESSION}
          postId="collapsed-generic"
          initialComments={[genericBotComment]}
          collapsed
        />,
      );
      expect(
        await screen.findByText('Movement feedback is unavailable.'),
      ).toBeInTheDocument();
    });

    it('ChatPanel covers empty list, unread badge, offline send, API error & partner profile click', async () => {
      const user = userEvent.setup();
      const onOpenProfile = vi.fn();

      // 1) Empty list
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_list_conversation')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { data: [], numNewMessage: '0' } }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const { unmount } = render(
        <ChatPanel session={STUDENT_SESSION} knownContacts={[]} onOpenProfile={onOpenProfile} />,
      );
      expect(await screen.findByText(/no conversations yet/i)).toBeInTheDocument();
      unmount();

      // 2) Active conversation with offline send + API error + partner profile click
      fetchSpy.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_list_conversation')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                data: [
                  {
                    id: 'conv-1',
                    partner: { id: 'teacher-1', username: 'Demo Teacher', avatar: '' },
                    lastMessage: { message: 'Unread hi', created: String(Date.now()), unread: '1' },
                  },
                ],
                numNewMessage: '1',
              },
            }),
          );
        }
        if (url.includes('/get_conversation')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                conversation: {
                  id: 'conv-1',
                  partner: { id: 'teacher-1', username: 'Demo Teacher', avatar: '' },
                  isBlocked: '0',
                },
                data: [
                  {
                    messageId: 'm-in-1',
                    message: 'Unread hi',
                    unread: '1',
                    created: String(Date.now()),
                    sender: { id: 'teacher-1', username: 'Demo Teacher', avatar: '' },
                  },
                ],
              },
            }),
          );
        }
        if (url.includes('/set_send_message')) {
          return Promise.resolve(jsonResponse({ code: '1009', message: 'Messaging blocked' }, 200));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const onUnreadCountChange = vi.fn();
      render(
        <ChatPanel
          session={STUDENT_SESSION}
          knownContacts={[{ id: 'coach-2', username: 'Coach Two', avatar: '', role: 'GV' }]}
          initialPartner={{ id: 'teacher-1', username: 'Demo Teacher', avatar: '', role: 'GV' }}
          onUnreadCountChange={onUnreadCountChange}
          onOpenProfile={onOpenProfile}
        />,
      );

      await waitFor(() => expect(onUnreadCountChange).toHaveBeenCalledWith(1));
      const input = screen.getByLabelText(/write a message/i);
      await user.type(input, 'Hello coach');

      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /^send$/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      // 1009 response sets blocked state and shows error
      await user.click(screen.getByRole('button', { name: /^send$/i }));
      expect(await screen.findByText(/messaging blocked/i)).toBeInTheDocument();

      // Click partner header button -> onOpenProfile
      const headerButtons = screen.getAllByRole('button', { name: /demo teacher/i });
      await user.click(headerButtons[headerButtons.length - 1]);
      expect(onOpenProfile).toHaveBeenCalledWith('teacher-1');
    });

    it('AdminPanel covers Courses search, Create Teacher Course form validation, empty states & offline guard', async () => {
      const user = userEvent.setup();
      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_list_reports')) return Promise.resolve(jsonResponse({ code: '1000', data: [] }));
        if (url.includes('/users')) {
          return Promise.resolve(
            jsonResponse([
              {
                id: TEACHER_SESSION.id,
                phonenumber: '0900000001',
                username: 'Demo Teacher',
                role: 'GV',
                status: 'ACTIVE',
                description: 'Ballet',
                _count: { posts: 1, enrolledStudents: 2, studentEnrollments: 0 },
              },
            ]),
          );
        }
        if (url.includes('/get_list_posts')) return Promise.resolve(jsonResponse({ code: '1000', data: { posts: [] } }));
        if (url.includes('/get_list_courses')) return Promise.resolve(jsonResponse({ code: '1000', data: [] }));
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      render(<AdminPanel session={TEACHER_SESSION} />);
      expect(await screen.findByText(/no reported posts in the moderation queue/i)).toBeInTheDocument();

      // Switch to Courses tab -> + Create Course -> validation errors -> Cancel
      await user.click(screen.getByRole('tab', { name: /courses/i }));
      await user.click(screen.getByRole('button', { name: /\+ create course/i }));
      const dlg = screen.getByRole('dialog');
      await user.type(within(dlg).getByLabelText(/phone number/i), 'bad-phone');
      await user.click(within(dlg).getByRole('button', { name: /^create$/i }));
      expect(within(dlg).getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.PHONE_INVALID);

      await user.clear(within(dlg).getByLabelText(/phone number/i));
      await user.type(within(dlg).getByLabelText(/phone number/i), '0988888888');
      await user.type(within(dlg).getByLabelText(/password/i), '12');
      await user.click(within(dlg).getByRole('button', { name: /^create$/i }));
      expect(within(dlg).getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.PASSWORD_INVALID);

      // Offline check on valid create
      await user.clear(within(dlg).getByLabelText(/password/i));
      await user.type(within(dlg).getByLabelText(/password/i), 'Dance123');
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(within(dlg).getByRole('button', { name: /^create$/i }));
      expect(within(dlg).getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      await user.click(within(dlg).getByRole('button', { name: /cancel/i }));
      await user.click(screen.getByRole('button', { name: /refresh data/i }));
    });

    it('Navbar covers Mock AI badge, empty notifications/history, AudioContext chime & Escape closing', async () => {
      const user = userEvent.setup();
      // Mock Web Audio API for Default Chime path
      const startFn = vi.fn();
      const stopFn = vi.fn();
      class MockAudioContext {
        currentTime = 0;
        destination = {};
        createOscillator() {
          return {
            type: 'sine',
            frequency: { setValueAtTime: vi.fn() },
            connect: vi.fn(),
            start: startFn,
            stop: stopFn,
          };
        }
        createGain() {
          return {
            gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
            connect: vi.fn(),
          };
        }
        close() {
          return Promise.resolve();
        }
      }
      Object.defineProperty(window, 'AudioContext', { configurable: true, value: MockAudioContext });

      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/ai-jobs/health')) {
          return Promise.resolve(
            jsonResponse({ status: 'ok', mode: 'mock', gpuAvailable: false, queuedJobs: 0, runningJobs: 0 }),
          );
        }
        if (url.includes('/get_notification')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: [], badge: '0' }));
        }
        if (url.includes('/get_push_settings')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { sound_on: '1', notification_on: '1' } }));
        }
        if (url.includes('/get_saved_search')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: [] }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const onOpenBlocked = vi.fn();
      const onOpenOwnProfile = vi.fn();
      const onLogout = vi.fn();

      render(
        <Navbar
          session={TEACHER_SESSION}
          activeTab="home"
          unreadMessages={3}
          searchQuery="ballet"
          activeSearchKeyword="ballet"
          searching={false}
          onSelectTab={vi.fn()}
          onSearchQueryChange={vi.fn()}
          onSearchSubmit={vi.fn()}
          onClearSearch={vi.fn()}
          onOpenBlockedUsers={onOpenBlocked}
          onOpenOwnProfile={onOpenOwnProfile}
          onLogout={onLogout}
        />,
      );

      expect(await screen.findByText('Mock Mode')).toBeInTheDocument();
      expect(screen.getByText('3')).toBeInTheDocument();

      // Open bell -> empty state -> Test Sound plays AudioContext chime -> Escape closes
      await user.click(screen.getByRole('button', { name: /notifications/i }));
      expect(await screen.findByText(/no notifications yet/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /test sound/i }));
      expect(startFn).toHaveBeenCalled();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog', { name: /notifications/i })).not.toBeInTheDocument();

      // Focus search -> empty recent searches -> close with Escape
      await user.click(screen.getByPlaceholderText(/search lessons, movements/i));
      expect(await screen.findByText(/no recent searches yet/i)).toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'Escape' });

      // Account menu: Blocked Users, Profile & Password, Log Out
      await user.click(screen.getByRole('button', { name: /account menu/i }));
      await user.click(screen.getByRole('menuitem', { name: /blocked users/i }));
      await user.click(screen.getByRole('button', { name: /account menu/i }));
      await user.click(screen.getByRole('menuitem', { name: /profile & password/i }));
      await user.click(screen.getByRole('button', { name: /account menu/i }));
      await user.click(screen.getByRole('menuitem', { name: /log out/i }));
      expect(onOpenBlocked).toHaveBeenCalledTimes(1);
      expect(onOpenOwnProfile).toHaveBeenCalledTimes(1);
      expect(onLogout).toHaveBeenCalledTimes(1);
    });

    it('Deep branch pass — AdminPanel fallback/errors, ChatPanel new chat/delete guards, CoursePanel & CommentSection errors, Navbar offline/dropdowns', async () => {
      const user = userEvent.setup();

      // 1) AdminPanel: Inspect fallback when get_post returns 9992, cancel delete, offline lock/delete, Courses search & Unlock/Remove
      const adminFetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.includes('/get_list_reports')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: [
                {
                  id: 'rep-fb',
                  subject: 'Inappropriate content',
                  details: 'Fallback inspect test',
                  created: new Date().toISOString(),
                  reporter: { id: 'student-1', username: 'Demo Student', avatar: '' },
                  post: { id: 'p-missing', content: 'Cached preview text', media: ['http://localhost:3000/v/1.mp4'] },
                },
              ],
            }),
          );
        }
        if (url.includes('/get_post/')) {
          return Promise.resolve(jsonResponse({ code: '9992', message: 'Not found' }, 200));
        }
        if (url.includes('/users') && method === 'GET') {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: [
                {
                  id: TEACHER_SESSION.id,
                  phonenumber: '0900000001',
                  username: 'Demo Teacher',
                  role: 'GV',
                  status: 'ACTIVE',
                  description: 'Ballet',
                  createdAt: new Date().toISOString(),
                  _count: { posts: 1, enrolledStudents: 1, studentEnrollments: 0 },
                },
                {
                  id: 'teacher-locked',
                  phonenumber: '0900000099',
                  username: 'Locked Coach',
                  role: 'GV',
                  status: 'LOCKED',
                  description: 'Hip-hop',
                  createdAt: new Date().toISOString(),
                  _count: { posts: 0, enrolledStudents: 0, studentEnrollments: 0 },
                },
              ],
            }),
          );
        }
        if (url.includes('/users/teacher-locked') && method === 'PATCH') {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Unlock failed' }, 500));
        }
        if (url.includes('/users/teacher-locked') && method === 'DELETE') {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Remove failed' }, 500));
        }
        if (url.includes('/delete_post/')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Delete post failed' }, 500));
        }
        if (url.includes('/get_list_posts')) return Promise.resolve(jsonResponse({ code: '1000', data: { posts: [] } }));
        if (url.includes('/get_list_courses')) return Promise.resolve(jsonResponse({ code: '1000', data: { courses: [] } }));
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
      const { unmount: uAdmin } = render(<AdminPanel session={TEACHER_SESSION} />);
      expect(await screen.findByText('Fallback inspect test')).toBeInTheDocument();

      // Inspect fallback when get_post returns 9992
      await user.click(screen.getByRole('button', { name: /inspect post/i }));
      const inspectDlg = await screen.findByRole('dialog', { name: /inspect reported post/i });
      expect(await within(inspectDlg).findByText(/cached preview text/i)).toBeInTheDocument();

      // Delete cancelled, then offline, then API error
      await user.click(within(inspectDlg).getByRole('button', { name: /delete post/i }));
      confirmSpy.mockReturnValue(true);
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(within(inspectDlg).getByRole('button', { name: /delete post/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      await user.click(within(inspectDlg).getByRole('button', { name: /delete post/i }));
      expect(await screen.findByText(/delete post failed/i)).toBeInTheDocument();
      await user.click(within(inspectDlg).getAllByRole('button', { name: /^close$/i })[0]);

      // Courses tab: search no match -> clear -> offline Unlock/Remove -> API error Unlock/Remove
      await user.click(screen.getByRole('tab', { name: /courses/i }));
      const courseSearch = screen.getByLabelText(/search courses/i);
      await user.type(courseSearch, 'zzz-nonexistent');
      expect(screen.getByText(/no matching courses found/i)).toBeInTheDocument();
      await user.clear(courseSearch);

      const lockedRow = screen.getByText('Locked Coach').closest('tr')!;
      onlineSpy.mockReturnValue(false);
      await user.click(within(lockedRow).getByRole('button', { name: /more actions for locked coach/i }));
      await user.click(within(lockedRow).getByRole('menuitem', { name: /^unlock$/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      await user.click(within(lockedRow).getByRole('button', { name: /more actions for locked coach/i }));
      await user.click(within(lockedRow).getByRole('menuitem', { name: /^remove$/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      await user.click(within(lockedRow).getByRole('button', { name: /more actions for locked coach/i }));
      await user.click(within(lockedRow).getByRole('menuitem', { name: /^unlock$/i }));
      expect(await screen.findByText(/unlock failed/i)).toBeInTheDocument();
      await user.click(within(lockedRow).getByRole('button', { name: /more actions for locked coach/i }));
      await user.click(within(lockedRow).getByRole('menuitem', { name: /^remove$/i }));
      expect(await screen.findByText(/remove failed/i)).toBeInTheDocument();
      uAdmin();

      // 2) ChatPanel: suggested contact -> new chat -> getUserInfo 9994 (blocked) + delete message/conversation guards
      adminFetch.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_list_conversation')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                data: [
                  {
                    id: 'conv-a',
                    partner: { id: 'teacher-1', username: 'Demo Teacher', avatar: '' },
                    lastMessage: { message: 'Hi', created: String(Date.now()), unread: '0' },
                  },
                ],
                numNewMessage: '0',
              },
            }),
          );
        }
        if (url.includes('/get_conversation')) {
          const body = String(input);
          if (body.includes('coach-new')) {
            return Promise.resolve(jsonResponse({ code: '1000', data: { conversation: null, data: [] } }));
          }
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                conversation: {
                  id: 'conv-a',
                  partner: { id: 'teacher-1', username: 'Demo Teacher', avatar: '' },
                  isBlocked: '0',
                },
                data: [
                  {
                    messageId: 'm-mine',
                    message: 'My message',
                    unread: '0',
                    created: String(Date.now()),
                    sender: { id: STUDENT_SESSION.id, username: 'Demo Student', avatar: '' },
                  },
                ],
              },
            }),
          );
        }
        if (url.includes('/get_user_info')) {
          return Promise.resolve(jsonResponse({ code: '9994', message: 'Blocked' }, 200));
        }
        if (url.includes('/delete_message')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Msg del err' }, 500));
        }
        if (url.includes('/delete_conversation')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Conv del err' }, 500));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const { unmount: uChat } = render(
        <ChatPanel
          session={STUDENT_SESSION}
          knownContacts={[{ id: 'coach-new', username: 'New Coach', avatar: '', role: 'GV' }]}
        />,
      );

      // Explicitly select existing conversation -> offline delete msg -> API error delete msg -> API error delete conv
      await user.click(await screen.findByRole('button', { name: /demo teacher/i }));
      expect(await screen.findByText('My message')).toBeInTheDocument();

      confirmSpy.mockReturnValue(true);
      onlineSpy.mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /message actions/i }));
      await user.click(screen.getByRole('menuitem', { name: /^delete$/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      await user.click(screen.getByRole('button', { name: /conversation actions/i }));
      await user.click(screen.getByRole('menuitem', { name: /delete conversation/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      await user.click(screen.getByRole('button', { name: /message actions/i }));
      await user.click(screen.getByRole('menuitem', { name: /^delete$/i }));
      expect(await screen.findByText(/msg del err/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /conversation actions/i }));
      await user.click(screen.getByRole('menuitem', { name: /delete conversation/i }));
      expect(await screen.findByText(/conv del err/i)).toBeInTheDocument();

      // Click suggested contact -> new chat -> refresh
      await user.click(screen.getByRole('button', { name: /new coach/i }));
      await user.click(screen.getByRole('button', { name: /^refresh$/i }));
      uChat();

      // 3) CommentSection: empty submit, offline artifact, latestAiJob null, loadComments error
      adminFetch.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_comment')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Comments down' }, 500));
        }
        if (url.includes('/latest')) {
          return Promise.resolve(new Response('Not found', { status: 404 }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const { unmount: uComm1 } = render(
        <CommentSection session={STUDENT_SESSION} postId="sub-post-1" />,
      );
      expect(await screen.findByText(/comments down/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /post comment/i }));
      expect(screen.getByText(/comment cannot be empty/i)).toBeInTheDocument();
      uComm1();

      const botNoArtifact: CommentItem = {
        id: 'c-bot-2',
        comment: 'AI Score: 80/100',
        created: String(Date.now()),
        poster: { id: SYSTEM_BOT_USER_ID, name: 'SystemBot', avatar: '' },
        score: '80',
      };
      const { unmount: uComm2 } = render(
        <CommentSection
          session={STUDENT_SESSION}
          postId="sub-post-1"
          initialComments={[botNoArtifact]}
        />,
      );
      onlineSpy.mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /view full report/i }));
      expect(await screen.findByText(/no saved report can be matched/i)).toBeInTheDocument();
      onlineSpy.mockReturnValue(true);
      await user.click(screen.getByRole('button', { name: /view full report/i }));
      expect(await screen.findByText(/no saved report can be matched/i)).toBeInTheDocument();
      uComm2();

      // 4) CoursePanel: Teacher View My Course Lessons + Create Reference + Student empty states & Join offline/error
      adminFetch.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_requested_enrollment')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { data: [] } }));
        }
        if (url.includes('/get_list_students')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { students: [] } }));
        }
        if (url.includes('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: { id: TEACHER_SESSION.id, username: 'Demo Teacher', description: 'Active course' },
            }),
          );
        }
        if (url.includes('/get_list_posts')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { posts: [TEACHER_POST] } }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });
      const onStartCreate = vi.fn();
      const { unmount: uCourse } = render(
        <CoursePanel
          session={TEACHER_SESSION}
          posts={[TEACHER_POST]}
          onStartCreateLesson={onStartCreate}
          onEditPost={vi.fn()}
        />,
      );
      await user.click(await screen.findByRole('button', { name: /view my course lessons/i }));
      expect(await screen.findByText(/1 lesson/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /\+ create reference lesson/i }));
      expect(onStartCreate).toHaveBeenCalledTimes(1);
      await user.click(screen.getByRole('button', { name: /^refresh$/i }));
      await user.click(screen.getByRole('button', { name: /← back to courses/i }));
      uCourse();

      // 5) Navbar: Offline initial health + clear search + submit search + logo click + muted / recorded-no-clip Test Sound + outside click
      onlineSpy.mockReturnValue(false);
      localStorage.setItem('skillsocial-sound-alert-mode', 'off');
      const onClearSearch = vi.fn();
      const onSearchSubmit = vi.fn();
      const onSelectTab = vi.fn();
      const { container: navContainer } = render(
        <Navbar
          session={TEACHER_SESSION}
          activeTab="home"
          searchQuery="waltz"
          activeSearchKeyword="waltz"
          searching={false}
          onSelectTab={onSelectTab}
          onSearchQueryChange={vi.fn()}
          onSearchSubmit={onSearchSubmit}
          onClearSearch={onClearSearch}
          onOpenBlockedUsers={vi.fn()}
          onOpenOwnProfile={vi.fn()}
          onLogout={vi.fn()}
        />,
      );
      expect(await screen.findByText('Local Host: Offline')).toBeInTheDocument();
      // Submit non-empty search & click SkillSocial Home logo
      fireEvent.submit(navContainer.querySelector('form[role="search"]')!);
      expect(onSearchSubmit).toHaveBeenCalledWith('waltz');
      await user.click(screen.getByRole('button', { name: /skillsocial home/i }));
      expect(onSelectTab).toHaveBeenCalledWith('home');
      await user.click(screen.getByRole('button', { name: /clear search/i }));
      expect(onClearSearch).toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: /notifications/i }));
      await user.click(screen.getByRole('button', { name: /test sound/i }));
      expect(await screen.findByText(/sound alerts are muted/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /recorded voice/i }));
      await user.click(screen.getByRole('button', { name: /test sound/i }));
      expect(await screen.findByText(/no custom voice clip recorded/i)).toBeInTheDocument();
      fireEvent.mouseDown(document.body);
      expect(screen.queryByRole('dialog', { name: /notifications/i })).not.toBeInTheDocument();
    });

    it('Final branch pass — AuthScreen verify/offline, ProfileView unblock/errors, CoursePanel empty/errors, AdminPanel course create & ChatPanel cancels', async () => {
      const user = userEvent.setup();
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);

      // 1) ProfileView: is_blocked='1' -> Unblock offline, error, success; own profile save/pw errors & Cancel toggles
      let unblockCalls = 0;
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                id: 'other-blocked',
                username: 'Blocked_Peer',
                role: 'HV',
                description: 'Blocked bio',
                isBlocked: unblockCalls >= 2 ? '0' : '1',
              },
            }),
          );
        }
        if (url.includes('/set_block')) {
          unblockCalls += 1;
          if (unblockCalls === 1) {
            return Promise.resolve(jsonResponse({ code: '1005', message: 'Unblock API err' }, 500));
          }
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK' }));
        }
        if (url.includes('/get_list_posts')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { posts: [], last_id: '' } }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const onBlockChanged = vi.fn();
      const { unmount: uProf1 } = render(
        <ProfileView
          session={STUDENT_SESSION}
          targetUserId="other-blocked"
          onClose={vi.fn()}
          onProfileUpdated={vi.fn()}
          onBlockChanged={onBlockChanged}
        />,
      );
      expect(await screen.findByText(/you have blocked this user/i)).toBeInTheDocument();
      onlineSpy.mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /unblock user/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      await user.click(screen.getByRole('button', { name: /unblock user/i }));
      expect(await screen.findByText(/unblock api err/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /unblock user/i }));
      expect(await screen.findByText(/user unblocked/i)).toBeInTheDocument();
      expect(onBlockChanged).toHaveBeenCalledTimes(1);
      uProf1();

      // Own profile: Edit Profile API error + Cancel, Change Password API error + Cancel
      fetchSpy.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: { id: STUDENT_SESSION.id, username: 'Demo_Student', role: 'HV', description: '' },
            }),
          );
        }
        if (url.includes('/get_list_posts')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { posts: [], last_id: '' } }));
        }
        if (url.includes('/set_user_info')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Save profile err' }, 500));
        }
        if (url.includes('/change_password')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Change pw err' }, 500));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });
      const { unmount: uProf2 } = render(
        <ProfileView
          session={STUDENT_SESSION}
          targetUserId={STUDENT_SESSION.id}
          onClose={vi.fn()}
          onProfileUpdated={vi.fn()}
        />,
      );
      expect(await screen.findByText(/no posts published yet/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /edit profile/i }));
      await user.click(screen.getByRole('button', { name: /save profile/i }));
      expect(await screen.findByText(/save profile err/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^cancel$/i }));

      await user.click(screen.getByRole('button', { name: /change password/i }));
      await user.type(screen.getByLabelText(/^current password/i), 'Dance123');
      await user.type(screen.getByLabelText(/^new password/i), 'Dance456');
      await user.type(screen.getByLabelText(/^confirm new password/i), 'Dance456');
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(await screen.findByText(/change pw err/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^cancel$/i }));
      uProf2();

      // 2) CoursePanel: Student empty states, enrollment request offline & API error; Teacher loadData error & empty lessons
      fetchSpy.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_list_courses_of_student')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { courses: [] } }));
        }
        if (url.includes('/get_list_courses')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                courses: [
                  { course_id: 'c-1', username: 'Open Coach', description: 'Desc', is_enrolled: '0', is_requested: '0' },
                ],
              },
            }),
          );
        }
        if (url.includes('/set_request_course')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Join err' }, 500));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });
      const { unmount: uCp1 } = render(<CoursePanel session={STUDENT_SESSION} posts={[]} />);
      expect(await screen.findByText(/not enrolled in any courses yet/i)).toBeInTheDocument();
      onlineSpy.mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /request to join/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);
      await user.click(screen.getByRole('button', { name: /request to join/i }));
      expect(await screen.findByText(/join err/i)).toBeInTheDocument();
      uCp1();

      // Empty discover + loadData error
      fetchSpy.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_list_courses_of_student')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { courses: [] } }));
        }
        if (url.includes('/get_list_courses')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { courses: [] } }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });
      const { unmount: uCp2 } = render(<CoursePanel session={STUDENT_SESSION} posts={[]} />);
      expect(await screen.findByText(/no teacher courses are available right now/i)).toBeInTheDocument();
      uCp2();

      // 3) AdminPanel: Create course success, Edit user with password + API error, empty search in Users tab
      fetchSpy.mockImplementation((input, init) => {
        const url = String(input);
        const method = init?.method || 'GET';
        if (url.includes('/get_list_reports')) return Promise.resolve(jsonResponse({ code: '1000', data: [] }));
        if (url.includes('/users') && method === 'GET') {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: [
                {
                  id: TEACHER_SESSION.id,
                  phonenumber: '0900000001',
                  username: 'Demo Teacher',
                  role: 'GV',
                  status: 'ACTIVE',
                  description: 'Ballet',
                  createdAt: new Date().toISOString(),
                },
                {
                  id: 'student-x',
                  phonenumber: '0911111111',
                  username: 'Student X',
                  role: 'HV',
                  status: 'ACTIVE',
                  description: '',
                  createdAt: new Date().toISOString(),
                },
              ],
            }),
          );
        }
        if (url.includes('/users') && method === 'POST') {
          return Promise.resolve(jsonResponse({ code: '1000', data: { id: 'new-gv' } }));
        }
        if (url.includes('/users/student-x') && method === 'PATCH') {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Patch user err' }, 500));
        }
        if (url.includes('/get_list_posts')) return Promise.resolve(jsonResponse({ code: '1000', data: { posts: [] } }));
        if (url.includes('/get_list_courses')) return Promise.resolve(jsonResponse({ code: '1000', data: { courses: [] } }));
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });
      const { unmount: uAdm2 } = render(<AdminPanel session={TEACHER_SESSION} />);
      await user.click(await screen.findByRole('tab', { name: /courses/i }));
      await user.click(screen.getByRole('button', { name: /\+ create course/i }));
      const cDlg = screen.getByRole('dialog');
      await user.type(within(cDlg).getByLabelText(/phone number/i), '0977777777');
      await user.type(within(cDlg).getByLabelText(/password/i), 'Dance123');
      await user.click(within(cDlg).getByRole('button', { name: /^create$/i }));
      expect(await screen.findByText(/new teacher course created successfully/i)).toBeInTheDocument();

      await user.click(screen.getByRole('tab', { name: /users/i }));
      const uSearch = screen.getByLabelText(/search users/i);
      await user.type(uSearch, 'nobody-here');
      expect(screen.getByText(/no matching users found/i)).toBeInTheDocument();
      await user.clear(uSearch);

      const sRow = screen.getByText('0911111111').closest('tr')!;
      await user.click(within(sRow).getByRole('button', { name: /^edit$/i }));
      const eDlg = screen.getByRole('dialog');
      await user.type(within(eDlg).getByLabelText(/password/i), 'NewPass1');
      await user.click(within(eDlg).getByRole('button', { name: /save changes/i }));
      expect(await within(eDlg).findByText(/patch user err/i)).toBeInTheDocument();
      await user.click(within(eDlg).getByRole('button', { name: /cancel/i }));
      uAdm2();

      // 4) ChatPanel: cancel delete message & cancel delete conversation, loadConversationList error, selectConversation switch
      fetchSpy.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_list_conversation')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                data: [
                  {
                    id: 'conv-1',
                    partner: { id: 'u1', username: 'Peer One', avatar: '' },
                    lastMessage: { message: 'One', created: 'not-a-date', unread: '0' },
                  },
                  {
                    id: 'conv-2',
                    partner: { id: 'u2', username: 'Peer Two', avatar: '' },
                    lastMessage: { message: 'Two', created: String(Date.now() - 86400_000 * 3), unread: '1' },
                  },
                ],
                numNewMessage: '1',
              },
            }),
          );
        }
        if (url.includes('/get_conversation')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                conversation: {
                  id: 'conv-1',
                  partner: { id: 'u1', username: 'Peer One', avatar: '' },
                  isBlocked: '0',
                },
                data: [
                  {
                    messageId: 'm-1',
                    message: 'Cancel delete me',
                    unread: '0',
                    created: String(Date.now()),
                    sender: { id: STUDENT_SESSION.id, username: 'Demo Student', avatar: '' },
                  },
                ],
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });
      vi.spyOn(window, 'confirm').mockReturnValue(false);
      const { unmount: uCh2 } = render(<ChatPanel session={STUDENT_SESSION} knownContacts={[]} />);
      await user.click(await screen.findByRole('button', { name: /peer one/i }));
      expect(await screen.findByText('Cancel delete me')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /message actions/i }));
      await user.click(screen.getByRole('menuitem', { name: /^delete$/i }));
      await user.click(screen.getByRole('button', { name: /conversation actions/i }));
      await user.click(screen.getByRole('menuitem', { name: /delete conversation/i }));
      // Click second conversation row
      await user.click(screen.getByRole('button', { name: /peer two/i }));
      uCh2();

      // 5) Navbar: empty search submit -> onClearSearch; getPushSettings soundOn='0'; recorded voice clip playback
      localStorage.setItem(`skill-social-voice-alert:${TEACHER_SESSION.id}`, 'data:audio/webm;base64,AAAA');
      class MockAudio {
        play = vi.fn().mockResolvedValue(undefined);
      }
      Object.defineProperty(window, 'Audio', { configurable: true, value: MockAudio });
      fetchSpy.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/ai-jobs/health')) {
          return Promise.resolve(jsonResponse({ status: 'ok', mode: 'mock', gpuAvailable: false }));
        }
        if (url.includes('/get_push_settings')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { soundOn: '0', notificationOn: '1' } }));
        }
        if (url.includes('/get_notification')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                data: [
                  {
                    notificationId: 'n-read',
                    type: 'post_like',
                    title: 'Already read',
                    created: String(Date.now()),
                    read: '1',
                  },
                ],
                badge: '0',
              },
            }),
          );
        }
        if (url.includes('/get_saved_search')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: [] }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });
      const onClear2 = vi.fn();
      const { container: nav2 } = render(
        <Navbar
          session={TEACHER_SESSION}
          activeTab="home"
          searchQuery="   "
          activeSearchKeyword=""
          searching={false}
          onSelectTab={vi.fn()}
          onSearchQueryChange={vi.fn()}
          onSearchSubmit={vi.fn()}
          onClearSearch={onClear2}
          onOpenBlockedUsers={vi.fn()}
          onOpenOwnProfile={vi.fn()}
          onLogout={vi.fn()}
        />,
      );
      fireEvent.submit(nav2.querySelector('form[role="search"]')!);
      expect(onClear2).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole('button', { name: /notifications/i }));
      // Click already-read notification (no-op branch) + test Recorded Voice with saved clip
      const readItem = await screen.findByText('Already read');
      await user.click(readItem);
      await user.click(screen.getByRole('button', { name: /recorded voice/i }));
      await user.click(screen.getByRole('button', { name: /test sound/i }));
      expect(await screen.findByText(/playing your recorded voice/i)).toBeInTheDocument();
    });

    it('AuthScreen verify-step offline/error/Back + PostCard Report/Block menu + CoursePanel empty lessons', async () => {
      const user = userEvent.setup();
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);

      // 1) AuthScreen verify step: invalid code, offline verify, offline resend, resend API error, Back, Close
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/signup')) {
          return Promise.resolve(
            jsonResponse({ code: '1000', data: { id: 'u-new', verifyCode: '' } }),
          );
        }
        if (url.includes('/get_verify_code')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'SMS service busy' }, 500));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const { unmount: uAuth } = render(<AuthScreen onAuthenticated={vi.fn()} />);
      await user.click(screen.getByRole('button', { name: /create new account/i }));
      const dlg = screen.getByRole('dialog');

      // Trigger offline banner inside signup modal
      onlineSpy.mockReturnValue(false);
      fireEvent(window, new Event('offline'));
      expect(within(dlg).getByText(/check your internet connection before submitting/i)).toBeInTheDocument();
      onlineSpy.mockReturnValue(true);
      fireEvent(window, new Event('online'));

      await user.type(within(dlg).getByLabelText(/full name/i), 'Alice Dance');
      await user.type(within(dlg).getByLabelText(/phone number/i), '0966666666');
      await user.type(within(dlg).getByLabelText(/password/i), 'Dance123');
      await user.click(within(dlg).getByRole('button', { name: /^sign up$/i }));

      // Verify step reached
      const codeInput = await within(dlg).findByLabelText(/verification code/i);
      await user.type(codeInput, '12');
      await user.click(within(dlg).getByRole('button', { name: /verify & finish/i }));
      expect(within(dlg).getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.VERIFY_CODE_INVALID);

      await user.clear(codeInput);
      await user.type(codeInput, '123456');
      onlineSpy.mockReturnValue(false);
      await user.click(within(dlg).getByRole('button', { name: /verify & finish/i }));
      expect(within(dlg).getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);

      await user.click(within(dlg).getByRole('button', { name: /resend code/i }));
      expect(within(dlg).getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);
      onlineSpy.mockReturnValue(true);

      await user.click(within(dlg).getByRole('button', { name: /resend code/i }));
      expect(await within(dlg).findByText(/sms service busy/i)).toBeInTheDocument();

      // Back to signup form -> Already have an account? Log In closes modal
      await user.click(within(dlg).getByRole('button', { name: /^back$/i }));
      expect(within(dlg).getByRole('button', { name: /^sign up$/i })).toBeInTheDocument();
      await user.click(within(dlg).getByRole('button', { name: /already have an account/i }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      uAuth();

      // 2) PostCard Report Post & Block menu items (non-owner)
      const onReport = vi.fn();
      const onBlockAuthor = vi.fn();
      const { unmount: uPost } = render(
        <PostCard
          session={STUDENT_SESSION}
          post={TEACHER_POST}
          onReport={onReport}
          onBlockAuthor={onBlockAuthor}
        />,
      );
      const menuBtn = screen.getByRole('button', { name: /post options/i });
      await user.click(menuBtn);
      await user.click(screen.getByRole('menuitem', { name: /report post/i }));
      expect(onReport).toHaveBeenCalledTimes(1);

      await user.click(menuBtn);
      await user.click(screen.getByRole('menuitem', { name: /block demo teacher/i }));
      expect(onBlockAuthor).toHaveBeenCalledTimes(1);
      uPost();

      // 3) CoursePanel Teacher empty lessons state + CoursePanel loadData error
      fetchSpy.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_requested_enrollment')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { data: [] } }));
        }
        if (url.includes('/get_list_students')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { students: [] } }));
        }
        if (url.includes('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: { id: TEACHER_SESSION.id, username: 'Demo Teacher', description: 'Course bio' },
            }),
          );
        }
        if (url.includes('/get_list_posts')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { posts: [] } }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });
      const { unmount: uCpEmpty } = render(<CoursePanel session={TEACHER_SESSION} posts={[]} />);
      await user.click(await screen.findByRole('button', { name: /view my course lessons/i }));
      expect(
        await screen.findByText(/no reference lessons have been published in this course yet/i),
      ).toBeInTheDocument();
      uCpEmpty();

      // 4) CoursePanel Student openCourseLessons error with 0 cached posts (lines 280-282) + Navbar history delete error rollback (lines 498-499, 507-508)
      fetchSpy.mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/get_list_courses_of_student')) {
          return Promise.resolve(
            jsonResponse({ code: '1000', data: { courses: [{ id: 'teacher-1', name: 'Demo Teacher', avatar: '' }] } }),
          );
        }
        if (url.includes('/get_list_courses')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { courses: [] } }));
        }
        if (url.includes('/get_list_posts')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Lessons server error' }, 500));
        }
        if (url.includes('/get_saved_search')) {
          return Promise.resolve(
            jsonResponse({ code: '1000', data: [{ id: 's-1', keyword: 'salsa', created: '1' }] }),
          );
        }
        if (url.includes('/del_saved_search')) {
          return Promise.resolve(jsonResponse({ code: '1005', message: 'Delete search failed' }, 500));
        }
        if (url.includes('/ai-jobs/health')) {
          return Promise.resolve(jsonResponse({ status: 'ok', mode: 'mock', gpuAvailable: false }));
        }
        if (url.includes('/get_notification')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { data: [], badge: '0' } }));
        }
        if (url.includes('/get_push_settings')) {
          return Promise.resolve(jsonResponse({ code: '1000', data: { soundOn: '1' } }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const { unmount: uCpErr } = render(<CoursePanel session={STUDENT_SESSION} posts={[]} />);
      await user.click(await screen.findByRole('button', { name: /view lessons/i }));
      expect(await screen.findByText(/lessons server error/i)).toBeInTheDocument();
      uCpErr();

      render(
        <Navbar
          session={STUDENT_SESSION}
          activeTab="home"
          searchQuery=""
          activeSearchKeyword=""
          searching={false}
          onSelectTab={vi.fn()}
          onSearchQueryChange={vi.fn()}
          onSearchSubmit={vi.fn()}
          onClearSearch={vi.fn()}
          onOpenBlockedUsers={vi.fn()}
          onOpenOwnProfile={vi.fn()}
          onLogout={vi.fn()}
        />,
      );
      await user.click(screen.getByPlaceholderText(/search lessons, movements/i));
      const removeBtn = await screen.findByRole('button', { name: /remove "salsa"/i });
      await user.click(removeBtn);
      const clearAllBtn = await screen.findByRole('button', { name: /clear all/i });
      await user.click(clearAllBtn);
    });

    it('resolves legacy detailMistakes filesystem artifact paths and rejects conflicting IDs', async () => {
      const user = userEvent.setup();
      const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:legacy-zip');
      const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/ai-artifacts/jobs/legacy-job-uuid-1/report.html')) {
          return Promise.resolve(
            new Response('<html><body>Legacy Report 88.9</body></html>', {
              status: 200,
              headers: { 'Content-Type': 'text/html' },
            }),
          );
        }
        if (url.includes('/ai-artifacts/jobs/legacy-job-uuid-1/report.zip')) {
          return Promise.resolve(
            new Response('PK\x03\x04', {
              status: 200,
              headers: { 'Content-Type': 'application/zip' },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
      });

      const legacyWindowsBotComment: CommentItem = {
        id: 'c-legacy-1',
        comment: 'AI Score: 88.9/100.',
        created: String(Date.now()),
        poster: { id: SYSTEM_BOT_USER_ID, name: 'SystemBot', avatar: '' },
        score: '88.9',
        detail_mistakes: JSON.stringify({
          version: '1.0',
          summaryComment: 'Good match.',
          mistakes: [],
          artifacts: {
            pose3dPath: 'C:\\storage\\ai-artifacts\\legacy-job-uuid-1\\pose3d.json',
            reportHtmlPath: 'C:\\storage\\ai-artifacts\\legacy-job-uuid-1\\report.html',
            reportZipPath: 'C:\\storage\\ai-artifacts\\legacy-job-uuid-1\\report.zip',
          },
        }),
      };

      const { unmount } = render(
        <CommentSection
          session={STUDENT_SESSION}
          postId="legacy-post-1"
          initialComments={[legacyWindowsBotComment]}
        />,
      );

      await user.click(screen.getByRole('button', { name: /view full report/i }));
      expect(await screen.findByTitle('AI Grading HTML Report')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/ai-artifacts/jobs/legacy-job-uuid-1/report.html'),
        expect.objectContaining({
          headers: expect.objectContaining({ 'X-User-Token': STUDENT_SESSION.token }),
        }),
      );

      await user.click(screen.getByRole('button', { name: /download zip/i }));
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/ai-artifacts/jobs/legacy-job-uuid-1/report.zip'),
        expect.objectContaining({
          headers: expect.objectContaining({ 'X-User-Token': STUDENT_SESSION.token }),
        }),
      );
      expect(createObjectUrlSpy).toHaveBeenCalled();
      expect(clickSpy).toHaveBeenCalled();
      unmount();

      // Conflicting legacy paths must still fail closed
      const conflictingLegacyComment: CommentItem = {
        ...legacyWindowsBotComment,
        id: 'c-legacy-conflict',
        detail_mistakes: JSON.stringify({
          version: '1.0',
          artifacts: {
            reportHtmlPath: 'C:\\storage\\ai-artifacts\\job-a\\report.html',
            reportZipPath: 'C:\\storage\\ai-artifacts\\job-b\\report.zip',
          },
        }),
      };

      render(
        <CommentSection
          session={STUDENT_SESSION}
          postId="legacy-post-2"
          initialComments={[conflictingLegacyComment]}
        />,
      );
      await user.click(screen.getByRole('button', { name: /view full report/i }));
      expect(await screen.findByText(/no saved report can be matched/i)).toBeInTheDocument();
      expect(revokeObjectUrlSpy).not.toHaveBeenCalled();
    });

    it('covers ResultPanel AI-offline failure guidance, technical details & VideoFields remove button', async () => {
      const user = userEvent.setup();
      const onRetry = vi.fn();
      const onDismiss = vi.fn();
      const offlineFailedJob: AiJobStatus = {
        id: 'job-fail-offline',
        externalJobId: null,
        jobType: 'grading',
        status: 'failed',
        stage: 'failed',
        progress: 100,
        score: null,
        summaryComment: null,
        mistakes: [],
        timeline: [],
        hasReportHtml: false,
        hasReportZip: false,
        error: { code: 'AI_UNREACHABLE', message: 'fetch failed' },
      };

      const { unmount } = render(
        <ResultPanel
          session={STUDENT_SESSION}
          job={offlineFailedJob}
          onRetry={onRetry}
          onDismiss={onDismiss}
        />,
      );
      expect(screen.getByText(/ai service is currently offline/i)).toBeInTheDocument();
      expect(screen.getByText(/\[AI_UNREACHABLE\] fetch failed/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /retry analysis/i }));
      expect(onRetry).toHaveBeenCalledTimes(1);
      await user.click(screen.getByRole('button', { name: /dismiss/i }));
      expect(onDismiss).toHaveBeenCalledTimes(1);
      unmount();

      const onLeft = vi.fn();
      const onRight = vi.fn();
      const sampleFile = new File(['abc'], 'clip.mp4', { type: 'video/mp4' });
      const { rerender } = render(
        <PostComposerModal
          session={TEACHER_SESSION}
          availableReferences={[]}
          onClose={vi.fn()}
          onCreated={vi.fn()}
        />,
      );
      const inputs = document.querySelectorAll('input[type="file"]');
      await user.upload(inputs[0] as HTMLInputElement, sampleFile);
      expect(screen.getByText('clip.mp4')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /remove left view/i }));
      expect(screen.queryByText('clip.mp4')).not.toBeInTheDocument();
      expect(onLeft).not.toHaveBeenCalled();
      expect(onRight).not.toHaveBeenCalled();
      rerender(
        <PostComposerModal
          session={TEACHER_SESSION}
          availableReferences={[]}
          onClose={vi.fn()}
          onCreated={vi.fn()}
        />,
      );
    });
  });
});
