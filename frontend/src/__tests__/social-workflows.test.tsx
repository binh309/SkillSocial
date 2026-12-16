import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { ChatPanel } from '../components/ChatPanel';
import { CommentSection } from '../components/CommentSection';
import { CoursePanel } from '../components/CoursePanel';
import { PostCard } from '../components/PostCard';
import { PostComposerModal } from '../components/PostComposerModal';
import { ProfileModal } from '../components/ProfileModal';
import { ProfileView } from '../components/ProfileView';
import { SubmitAssignmentModal } from '../components/SubmitAssignmentModal';
import { SYSTEM_BOT_USER_ID, type CommentItem, type PostItem, type Session } from '../types';
import { VALIDATION_MESSAGES } from '../utils/validation';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeWords(count: number, style: 'plain' | 'mixed' = 'plain'): string {
  if (count <= 0) return '';
  if (style === 'mixed') {
    const tokens = Array.from({ length: count }, (_, idx) =>
      idx % 5 === 0 ? `độngtác${idx}` : `word${idx}`,
    );
    return tokens
      .map((token, idx) => {
        if (idx === tokens.length - 1) return token;
        if (idx % 10 === 0) return `${token}\n\n`;
        if (idx % 3 === 0) return `${token}   `;
        return `${token} `;
      })
      .join('');
  }
  return Array.from({ length: count }, (_, idx) => `w${idx}`).join(' ');
}

const TEACHER_SESSION: Session = {
  id: 'teacher-1',
  username: 'Demo Teacher',
  token: 'tok-gv-123456789012345678901234567890123456',
  role: 'GV',
};

const STUDENT_SESSION: Session = {
  id: 'student-1',
  username: 'Demo Student',
  token: 'tok-hv-123456789012345678901234567890123456',
  role: 'HV',
};

function makeTeacherPost(overrides: Partial<PostItem> = {}): PostItem {
  return {
    post_id: 'post-gv-1',
    described: '#course_demo_teacher #ex_swan Basic Swan Lake arm wave sequence',
    video: [{ url: 'http://localhost:3000/v/left.mp4', thumb: '', side: 'left' }],
    left_video: 'http://localhost:3000/v/left.mp4',
    right_video: null,
    created: String(Math.floor(Date.now() / 1000)),
    comment: '1',
    like: '4',
    is_liked: '0',
    author: {
      id: TEACHER_SESSION.id,
      username: TEACHER_SESSION.username,
      avatar: '',
      role: 'GV',
    },
    exercise_id: '',
    ...overrides,
  };
}

describe('Suite B — Social, Courses, Role Views, Chat & Block (Slides 6, 25–31, 34)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  // ── 3-Point Character Truncation on "See more" (Slide 30) ──
  describe('3-Point Character Truncation on "See more" (Slide 30)', () => {
    it('does not truncate 199-char or 200-char descriptions and truncates 201-char with expand-only "See more" (never "See less")', async () => {
      const user = userEvent.setup();

      const desc199 = 'a'.repeat(199);
      const { unmount: unmount199 } = render(
        <PostCard session={STUDENT_SESSION} post={makeTeacherPost({ described: desc199 })} />,
      );
      expect(screen.getByText(desc199)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /see more/i })).not.toBeInTheDocument();
      unmount199();

      const desc200 = 'b'.repeat(200);
      const { unmount: unmount200 } = render(
        <PostCard session={STUDENT_SESSION} post={makeTeacherPost({ described: desc200 })} />,
      );
      expect(screen.getByText(desc200)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /see more/i })).not.toBeInTheDocument();
      unmount200();

      const desc201 = 'c'.repeat(201);
      render(
        <PostCard session={STUDENT_SESSION} post={makeTeacherPost({ described: desc201 })} />,
      );
      const seeMoreBtn = screen.getByRole('button', { name: /see more/i });
      expect(seeMoreBtn).toBeInTheDocument();
      expect(screen.queryByText(desc201)).not.toBeInTheDocument();

      await user.click(seeMoreBtn);

      expect(screen.getByText(desc201)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /see more/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /see less|thu gọn/i })).not.toBeInTheDocument();
    });
  });

  // ── 500-Word Limit Across All 3 Composers (Slides 24–25) ──
  describe('500-Word Limit Across All 3 Composers (Slides 24–25)', () => {
    it('PostComposerModal enforces 0, 499, 500 (mixed spaces/newlines/Vietnamese) and blocks 501 words with 0 fetch calls', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonResponse({ code: '1000', message: 'OK', data: { id: 'new-p1' } }));
      const onCreated = vi.fn();

      render(
        <PostComposerModal
          session={TEACHER_SESSION}
          availableReferences={[]}
          onClose={vi.fn()}
          onCreated={onCreated}
        />,
      );

      const textarea = screen.getByLabelText(/description/i);
      const fileInputs = document.querySelectorAll('input[type="file"]');
      const sampleFile = new File(['video'], 'lesson.mp4', { type: 'video/mp4' });
      fireEvent.change(fileInputs[0], { target: { files: [sampleFile] } });

      // 0 words (whitespace-only) counter shows 0/500
      fireEvent.change(textarea, { target: { value: '   \n\n  ' } });
      expect(screen.getByText(/0\/500 words/i)).toBeInTheDocument();

      // 501 words -> blocked client-side, 0 fetch calls
      fireEvent.change(textarea, { target: { value: makeWords(501) } });
      expect(screen.getByText(/501\/500 words/i)).toBeInTheDocument();
      fireEvent.submit(textarea.closest('form')!);
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.WORD_LIMIT_EXCEEDED);
      expect(fetchSpy).toHaveBeenCalledTimes(0);

      // 499 words -> valid
      fireEvent.change(textarea, { target: { value: makeWords(499) } });
      expect(screen.getByText(/499\/500 words/i)).toBeInTheDocument();

      // 500 words with multiple consecutive spaces, \n\n newlines, and Vietnamese diacritics -> accepted
      fireEvent.change(textarea, { target: { value: makeWords(500, 'mixed') } });
      expect(screen.getByText(/500\/500 words/i)).toBeInTheDocument();
      fireEvent.submit(textarea.closest('form')!);

      await waitFor(() => expect(onCreated).toHaveBeenCalledWith('new-p1'));
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('CommentSection enforces 0, 499, 500 (mixed spaces/newlines/Vietnamese) and blocks 501 words with 0 set_comment fetch calls', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonResponse({ code: '1000', message: 'OK', data: { data: [] } }));

      render(
        <CommentSection
          session={STUDENT_SESSION}
          postId="post-gv-1"
          initialComments={[]}
        />,
      );

      const textarea = screen.getByPlaceholderText(/write a comment/i);
      const form = textarea.closest('form')!;

      // 0 words (whitespace-only) -> rejected with 0 fetch calls
      fireEvent.change(textarea, { target: { value: '   \n  ' } });
      fireEvent.submit(form);
      expect(screen.getByRole('alert')).toHaveTextContent(/cannot be empty/i);
      expect(fetchSpy).toHaveBeenCalledTimes(0);

      // 501 words -> rejected with 0 fetch calls
      fireEvent.change(textarea, { target: { value: makeWords(501) } });
      expect(screen.getByText(/501\/500 words/i)).toBeInTheDocument();
      fireEvent.submit(form);
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.WORD_LIMIT_EXCEEDED);
      expect(fetchSpy).toHaveBeenCalledTimes(0);

      // 499 words -> valid counter
      fireEvent.change(textarea, { target: { value: makeWords(499) } });
      expect(screen.getByText(/499\/500 words/i)).toBeInTheDocument();

      // 500 words with spaces/newlines/Vietnamese diacritics -> submits cleanly
      fireEvent.change(textarea, { target: { value: makeWords(500, 'mixed') } });
      expect(screen.getByText(/500\/500 words/i)).toBeInTheDocument();
      fireEvent.submit(form);

      await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    });

    it('SubmitAssignmentModal displays read-only auto-hashtags and enforces 0, 499, 500, and 501 combined word limits', async () => {
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue(jsonResponse({ code: '1000', message: 'OK', data: { id: 'sub-1' } }));
      const onSubmitted = vi.fn();

      // Reference post has 2 auto-attached hashtags (#course_demo_teacher, #ex_swan)
      const refPost = makeTeacherPost({
        described: '#course_demo_teacher #ex_swan Swan Lake lesson',
      });

      render(
        <SubmitAssignmentModal
          session={STUDENT_SESSION}
          referencePost={refPost}
          onClose={vi.fn()}
          onSubmitted={onSubmitted}
        />,
      );

      // Verify read-only auto-attached hashtags displayed
      expect(screen.getByText('#course_demo_teacher')).toBeInTheDocument();
      expect(screen.getByText('#ex_swan')).toBeInTheDocument();

      const textarea = screen.getByLabelText(/practice notes/i);
      const form = textarea.closest('form')!;
      const fileInputs = document.querySelectorAll('input[type="file"]');
      fireEvent.change(fileInputs[0], {
        target: { files: [new File(['vid'], 'student.mp4', { type: 'video/mp4' })] },
      });

      // 0 note words
      fireEvent.change(textarea, { target: { value: '   ' } });
      expect(screen.getByText(/0\/500 words/i)).toBeInTheDocument();

      // 501 combined words (2 hashtags + 499 note words = 501) -> blocked with 0 fetch calls
      fireEvent.change(textarea, { target: { value: makeWords(499) } });
      expect(screen.getByText(/total with tags: 501\/500/i)).toBeInTheDocument();
      fireEvent.submit(form);
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.WORD_LIMIT_EXCEEDED);
      expect(fetchSpy).toHaveBeenCalledTimes(0);

      // 499 combined words (2 hashtags + 497 note words = 499) -> valid
      fireEvent.change(textarea, { target: { value: makeWords(497) } });
      expect(screen.getByText(/total with tags: 499\/500/i)).toBeInTheDocument();

      // 500 combined words (2 hashtags + 498 mixed note words = 500) -> exact boundary accepted
      fireEvent.change(textarea, { target: { value: makeWords(498, 'mixed') } });
      expect(screen.getByText(/total with tags: 500\/500/i)).toBeInTheDocument();
      fireEvent.submit(form);

      await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith('sub-1'));
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  // ── Network Call Discipline & Blocked Chat Enforcement (Slides 26 & 28) ──
  describe('Network call discipline & blocked chat safety', () => {
    it('prevents duplicate in-flight Like API calls on rapid double-click and shows count only (no liker list)', async () => {
      let resolveLike!: (res: Response) => void;
      const likePromise = new Promise<Response>((resolve) => {
        resolveLike = resolve;
      });
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockReturnValue(likePromise);

      render(<PostCard session={STUDENT_SESSION} post={makeTeacherPost({ like: '4', is_liked: '0' })} />);

      const likeBtn = screen.getByRole('button', { name: /like/i });
      fireEvent.click(likeBtn);
      fireEvent.click(likeBtn);

      // Only 1 in-flight API call issued
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      // Total count displayed without any liker list
      expect(screen.getByText(/5 likes/i)).toBeInTheDocument();
      expect(screen.queryByText(/liked by/i)).not.toBeInTheDocument();

      resolveLike(jsonResponse({ code: '1000', message: 'OK', data: { like: '5', is_liked: '1' } }));
      await waitFor(() => expect(screen.getByRole('button', { name: /liked/i })).toBeEnabled());
    });

    it('disables chat input/send in ChatPanel when conversation is blocked and calls 0 send fetches (Slide 26)', async () => {
      let convFetchCount = 0;
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/get_list_conversation')) {
          convFetchCount += 1;
          if (convFetchCount > 15) {
            // Stop microtask starvation so Vitest can assert & fail cleanly on the infinite loop bug
            return new Promise<Response>(() => {});
          }
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                numNewMessage: '0',
                data: [
                  {
                    id: 'conv-blocked-1',
                    partner: { id: 'teacher-1', username: 'Demo Teacher', avatar: '' },
                    lastmessage: { message: 'Hello', created: new Date().toISOString(), unread: '0' },
                    created: new Date().toISOString(),
                  },
                ],
              },
            }),
          );
        }
        if (url.endsWith('/get_conversation')) {
          if (convFetchCount > 15) {
            return new Promise<Response>(() => {});
          }
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                conversation: {
                  id: 'conv-blocked-1',
                  partner: { id: 'teacher-1', username: 'Demo Teacher', avatar: '' },
                  isBlocked: '1',
                },
                data: [],
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });

      render(
        <ChatPanel
          session={STUDENT_SESSION}
          initialPartner={{
            id: TEACHER_SESSION.id,
            username: TEACHER_SESSION.username,
            avatar: '',
            role: 'GV',
          }}
          knownContacts={[]}
        />,
      );

      expect(await screen.findByText(/messaging disabled/i)).toBeInTheDocument();
      expect(screen.getByText('Blocked')).toBeInTheDocument();
      expect(convFetchCount).toBeLessThanOrEqual(3);
      expect(screen.queryByLabelText(/write a message/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^send$/i })).not.toBeInTheDocument();

      const sendCalls = fetchSpy.mock.calls.filter(([u]) => String(u).includes('/set_send_message'));
      expect(sendCalls).toHaveLength(0);
    });
  });

  // ── Social, Comment & Profile Constraints (Slides 26–31) ──
  describe('Comment immutability & ProfileView privacy/policy rules', () => {
    it('renders SystemBot grading card with HTML/ZIP actions and enforces zero edit/delete/reaction buttons on comments', () => {
      const sampleComments: CommentItem[] = [
        {
          id: 'c-bot',
          comment: 'Score: 88.5/100. Great form overall.',
          score: '88.5',
          detail_mistakes: JSON.stringify({
            schemaVersion: '1.0',
            mistakes: [{ code: 'ELBOW', joint: 'left_elbow', severity: 'medium', message: 'Lift left elbow' }],
            artifacts: {
              reportHtmlUrl: '/it4788/ai-artifacts/jobs/j1/report.html',
              reportZipUrl: '/it4788/ai-artifacts/jobs/j1/report.zip',
            },
          }),
          created: new Date().toISOString(),
          poster: { id: SYSTEM_BOT_USER_ID, name: 'SystemBot', avatar: '' },
        },
        {
          id: 'c-user',
          comment: 'Nice rhythm!',
          created: new Date().toISOString(),
          poster: { id: STUDENT_SESSION.id, name: STUDENT_SESSION.username, avatar: '' },
        },
      ];

      render(
        <CommentSection
          session={STUDENT_SESSION}
          postId="post-hv-1"
          initialComments={sampleComments}
        />,
      );

      expect(screen.getByText('88.5')).toBeInTheDocument();
      expect(screen.getByText(/score: 88\.5\/100/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /view full report/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /download zip/i })).toBeInTheDocument();
      expect(screen.getByText('Nice rhythm!')).toBeInTheDocument();

      // Slide 27 & 28: No edit, delete, or reaction buttons on comments
      expect(screen.queryByRole('button', { name: /edit comment|delete comment|like comment/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^edit$|^delete$|^like$/i })).not.toBeInTheDocument();
    });

    it('ProfileView for self allows Edit Profile & Change Password with NO self-delete account button (Slide 31)', async () => {
      const user = userEvent.setup();
      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                id: STUDENT_SESSION.id,
                username: STUDENT_SESSION.username,
                phonenumber: '0900000002',
                description: 'Practicing daily',
                role: 'HV',
                listing: '1',
                followed: '1',
                isBlocked: '0',
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: { posts: [] } }));
      });

      render(
        <ProfileView
          session={STUDENT_SESSION}
          targetUserId={STUDENT_SESSION.id}
          onClose={vi.fn()}
          onProfileUpdated={vi.fn()}
        />,
      );

      const editBtn = await screen.findByRole('button', { name: /edit profile/i });
      const cover = screen.getByLabelText('Profile cover');
      expect(cover).toContainElement(screen.getByRole('button', { name: /close profile/i }));
      const pwBtn = screen.getByRole('button', { name: /change password/i });
      expect(editBtn).toBeInTheDocument();
      expect(pwBtn).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /delete account/i })).not.toBeInTheDocument();

      await user.click(editBtn);
      expect(screen.getByRole('button', { name: /save profile/i })).toBeInTheDocument();

      await user.click(pwBtn);
      expect(screen.getByRole('button', { name: /update password/i })).toBeInTheDocument();
    });

    it('ProfileModal keeps the AN avatar and close button inside a clipped cover layout', async () => {
      const user = userEvent.setup();
      const alexSession = { ...STUDENT_SESSION, username: 'Alex Nguyen' };
      const profileData = {
        id: alexSession.id,
        username: alexSession.username,
        phonenumber: '0900000002',
        description: 'Practicing daily',
        role: 'HV',
        listing: '1',
        followed: '1',
        isBlocked: '0',
      };
      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/change_password')) {
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
        }
        return Promise.resolve(
          jsonResponse({ code: '1000', message: 'OK', data: profileData }),
        );
      });

      render(
        <ProfileModal
          session={alexSession}
          targetUserId={alexSession.id}
          onClose={vi.fn()}
          onProfileUpdated={vi.fn()}
        />,
      );

      expect(await screen.findByText('AN')).toHaveClass('profile-overlap-avatar');
      const cover = screen.getByLabelText('Profile cover');
      expect(cover.closest('.profile-view-modal')).toHaveClass('profile-modal');
      expect(cover).toContainElement(screen.getByRole('button', { name: /^close$/i }));

      const usernameInput = screen.getByLabelText(/username/i);
      await user.clear(usernameInput);
      await user.click(screen.getByRole('button', { name: /save profile/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/username cannot be empty/i);

      await user.type(usernameInput, 'Alex-123');
      await user.click(screen.getByRole('button', { name: /save profile/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/letters and underscores/i);

      await user.clear(usernameInput);
      await user.type(usernameInput, 'Alex_Nguyen');
      await user.click(screen.getByRole('button', { name: /save profile/i }));
      expect(await screen.findByText(/profile updated successfully/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /change password/i }));
      const currentPassword = screen.getByLabelText(/current password/i);
      const newPassword = screen.getByLabelText(/new password/i);
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/current password: password is required/i);

      await user.type(currentPassword, 'Dance123');
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/new password: password is required/i);

      await user.type(newPassword, 'Dance123');
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/must be different/i);

      await user.clear(newPassword);
      await user.type(newPassword, 'Dance124');
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(await screen.findByText(/password changed successfully/i)).toBeInTheDocument();
    });
  });

  // ── Role-Based UI & Course Workflows (Slides 6, 25, 27–28, 34) ──
  describe('Role-based UI, Course workflows, Logout & 9998 Expired Token', () => {
    it('renders Teacher (GV) course management & pending enrollment approval controls', async () => {
      const user = userEvent.setup();
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/get_requested_enrollment')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                data: [
                  {
                    request: {
                      id: 'student-pending-1',
                      user_name: 'Pending Student',
                      avatar: '',
                      created: new Date().toISOString(),
                    },
                  },
                ],
                total: 1,
              },
            }),
          );
        }
        if (url.endsWith('/get_list_students')) {
          return Promise.resolve(
            jsonResponse({ code: '1000', message: 'OK', data: { total: '0', students: [] } }),
          );
        }
        if (url.endsWith('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: { id: TEACHER_SESSION.id, username: TEACHER_SESSION.username, description: 'Ballet 101' },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });

      render(<CoursePanel session={TEACHER_SESSION} posts={[makeTeacherPost()]} />);

      expect(await screen.findByText(/your course \(1\/1\)/i)).toBeInTheDocument();
      expect(screen.getByText('Pending Student')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /^approve$/i }));
      await waitFor(() =>
        expect(
          fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/set_approve_enrollment')),
        ).toBe(true),
      );
    });

    it('deduplicates enrolled courses, prioritizes course focus, requests enrollment, and opens lessons', async () => {
      const user = userEvent.setup();
      const onSubmitAssignment = vi.fn();
      let enrollmentRequested = false;

      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/get_list_courses')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                total: '3',
                courses: [
                  {
                    course_id: 'teacher-1',
                    description: 'Ballet Basics',
                    username: 'Demo Teacher',
                    avatar: '',
                    left_video: '',
                    right_video: '',
                    left_video_thumb: '',
                    right_video_thumb: '',
                    is_enrolled: '1',
                    is_requested: '0',
                  },
                  {
                    course_id: 'teacher-2',
                    description: 'Hip Hop Lab',
                    username: 'Coach Two',
                    avatar: '',
                    left_video: '',
                    right_video: '',
                    left_video_thumb: '',
                    right_video_thumb: '',
                    is_enrolled: '0',
                    is_requested: enrollmentRequested ? '1' : '0',
                  },
                  {
                    course_id: 'teacher-2',
                    description: 'Hip Hop Lab',
                    username: 'Coach Two',
                    avatar: '',
                    left_video: '',
                    right_video: '',
                    left_video_thumb: '',
                    right_video_thumb: '',
                    is_enrolled: '0',
                    is_requested: enrollmentRequested ? '1' : '0',
                  },
                ],
              },
            }),
          );
        }
        if (url.endsWith('/get_list_courses_of_student')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: { total: '1', courses: [{ id: 'teacher-1', name: 'Demo Teacher', avatar: '' }] },
            }),
          );
        }
        if (url.endsWith('/get_list_posts')) {
          return Promise.resolve(
            jsonResponse({ code: '1000', message: 'OK', data: { posts: [makeTeacherPost()] } }),
          );
        }
        if (url.endsWith('/set_request_course')) {
          enrollmentRequested = true;
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });

      render(
        <CoursePanel
          session={STUDENT_SESSION}
          posts={[makeTeacherPost()]}
          onSubmitAssignment={onSubmitAssignment}
        />,
      );

      const requestButton = await screen.findByRole('button', { name: /request to join/i });
      expect(screen.getAllByText('Ballet Basics')).toHaveLength(1);
      expect(screen.getByText('Hip Hop Lab')).toBeInTheDocument();
      expect(screen.getByText('Coach Two')).toBeInTheDocument();
      await user.click(requestButton);
      expect(await screen.findByText('Pending')).toBeInTheDocument();
      expect(screen.getByText('Waiting for teacher approval')).toBeInTheDocument();
      const viewLessonsBtns = screen.getAllByRole('button', { name: /view lessons/i });
      await user.click(viewLessonsBtns[0]);

      const submitBtn = await screen.findByRole('button', { name: /submit practice/i });
      await user.click(submitBtn);
      expect(onSubmitAssignment).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole('button', { name: /back to courses/i }));
      expect(await screen.findByRole('heading', { name: /^courses$/i })).toBeInTheDocument();
    });

    it('clears session state cleanly on Log Out and returns to AuthScreen', async () => {
      const user = userEvent.setup();
      localStorage.setItem('dance-skill-session', JSON.stringify(STUDENT_SESSION));

      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/ai-jobs/health')) {
          return Promise.resolve(jsonResponse({ status: 'ok', mode: 'mock', gpuAvailable: false }));
        }
        if (url.endsWith('/get_list_posts')) {
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: { posts: [] } }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: { data: [], badge: '0', courses: [] } }));
      });

      render(<App />);
      const sideNav = await screen.findByRole('navigation', { name: /quick navigation/i });
      expect(within(sideNav).queryByRole('button', { name: /my courses/i })).not.toBeInTheDocument();
      expect(within(sideNav).queryByRole('button', { name: /^messages$/i })).not.toBeInTheDocument();
      expect(screen.queryByText(/camera & recording tips/i)).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /^submit practice$/i }));
      const composer = screen.getByRole('dialog', { name: /create post/i });
      expect(within(composer).getByText(/camera & recording tips/i)).toBeInTheDocument();
      await user.click(within(composer).getByRole('button', { name: /close/i }));

      const mainNav = screen.getByRole('navigation', { name: /main navigation/i });
      await user.click(within(mainNav).getByRole('button', { name: /^courses$/i }));
      expect(screen.queryByText(/camera & recording tips/i)).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /account menu/i }));
      const logoutBtn = screen.getByRole('menuitem', { name: /log out/i });
      await user.click(logoutBtn);

      expect(localStorage.getItem('dance-skill-session')).toBeNull();
      expect(await screen.findByRole('button', { name: /^log in$/i })).toBeInTheDocument();
    });

    it('redirects back to AuthScreen and clears session when backend returns 9998 (expired/invalid token)', async () => {
      localStorage.setItem('dance-skill-session', JSON.stringify(STUDENT_SESSION));

      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/ai-jobs/health')) {
          return Promise.resolve(jsonResponse({ status: 'ok', mode: 'mock', gpuAvailable: false }));
        }
        return Promise.resolve(
          jsonResponse({ code: '9998', message: 'Token is invalid' }, 200),
        );
      });

      render(<App />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /^log in$/i })).toBeInTheDocument();
      });
      expect(localStorage.getItem('dance-skill-session')).toBeNull();
    });
  });
});
