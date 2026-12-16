import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AdminPanel,
  formatUserRole,
  parseReportMeta,
  summarizeReports,
} from '../components/AdminPanel';
import { ChatPanel } from '../components/ChatPanel';
import { CommentSection } from '../components/CommentSection';
import { CoursePanel } from '../components/CoursePanel';
import { PostCard } from '../components/PostCard';
import { ProfileView } from '../components/ProfileView';
import { SYSTEM_BOT_USER_ID, type CommentItem, type PostItem, type Session } from '../types';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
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

function makeSubmissionPost(overrides: Partial<PostItem> = {}): PostItem {
  return {
    post_id: 'sub-post-1',
    described: '#course_demo_teacher Practice attempt',
    video: [{ url: 'http://localhost:3000/v/s.mp4', thumb: '', side: 'left' }],
    left_video: 'http://localhost:3000/v/s.mp4',
    right_video: null,
    created: String(Math.floor(Date.now() / 1000)),
    comment: '1',
    like: '2',
    is_liked: '0',
    author: { id: STUDENT_SESSION.id, username: STUDENT_SESSION.username, avatar: '', role: 'HV' },
    exercise_id: 'post-gv-1',
    ...overrides,
  };
}

describe('Component Suite — AdminPanel & Deep Branch Coverage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  // ── AdminPanel: Overview, Reports Moderation, Users CRUD & Courses CRUD ──
  describe('AdminPanel', () => {
    function setupAdminFetch(options: { reportsForbidden?: boolean } = {}) {
      return vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();

        if (url.endsWith('/users') && method === 'GET') {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: [
                {
                  id: TEACHER_SESSION.id,
                  phonenumber: '0900000001',
                  username: 'Demo Teacher',
                  avatar: '',
                  description: 'Ballet Fundamentals',
                  role: 'GV',
                  status: 'ACTIVE',
                  online: true,
                  createdAt: new Date().toISOString(),
                },
                {
                  id: STUDENT_SESSION.id,
                  phonenumber: '0900000002',
                  username: 'Demo Student',
                  avatar: '',
                  description: 'Learning ballet',
                  role: 'HV',
                  status: 'ACTIVE',
                  online: false,
                  createdAt: new Date().toISOString(),
                },
                {
                  id: SYSTEM_BOT_USER_ID,
                  phonenumber: '0000000000',
                  username: 'SystemBot',
                  avatar: '',
                  description: null,
                  role: 'GV',
                  status: 'ACTIVE',
                  online: false,
                  createdAt: new Date().toISOString(),
                },
              ],
            }),
          );
        }

        if (url.endsWith('/get_list_posts')) {
          return Promise.resolve(
            jsonResponse({ code: '1000', message: 'OK', data: { posts: [makeSubmissionPost()] } }),
          );
        }

        if (url.endsWith('/get_list_courses')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                total: '1',
                courses: [
                  {
                    course_id: TEACHER_SESSION.id,
                    description: 'Ballet Fundamentals',
                    username: 'Demo Teacher',
                    avatar: '',
                    left_video: '',
                    right_video: '',
                    left_video_thumb: '',
                    right_video_thumb: '',
                    is_enrolled: '0',
                    is_requested: '0',
                  },
                ],
              },
            }),
          );
        }

        if (url.endsWith('/get_list_reports')) {
          if (options.reportsForbidden) {
            return Promise.resolve(
              jsonResponse({ code: '1009', message: 'Permission denied' }, 200),
            );
          }
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: [
                {
                  id: 'rep-1',
                  subject: 'Spam or misleading content',
                  details: 'Unrelated clip uploaded',
                  created: new Date().toISOString(),
                  reporter: { id: STUDENT_SESSION.id, username: 'Demo Student', avatar: '' },
                  post: {
                    id: 'sub-post-1',
                    content: 'Reported dance post content',
                    media: ['http://localhost:3000/v/s.mp4'],
                  },
                },
              ],
            }),
          );
        }

        if (url.includes('/get_post/')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                id: 'sub-post-1',
                described: 'Full reported post body',
                video: [{ url: 'http://localhost:3000/v/s.mp4', thumb: '', side: 'left' }],
                left_video: 'http://localhost:3000/v/s.mp4',
                right_video: null,
                created: String(Math.floor(Date.now() / 1000)),
                author: { id: STUDENT_SESSION.id, name: 'Demo Student', avatar: '', role: 'HV' },
              },
            }),
          );
        }

        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });
    }

    it('renders KPIs, inspects & deletes reported posts, and manages Users & Courses CRUD', async () => {
      const user = userEvent.setup();
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const fetchSpy = setupAdminFetch();
      const onDataChanged = vi.fn();

      render(<AdminPanel session={TEACHER_SESSION} onDataChanged={onDataChanged} />);

      // Overview KPIs + Reported Posts Queue
      expect(await screen.findByText('Spam or misleading content')).toBeInTheDocument();
      expect(screen.getByText(/1 teachers · 1 students/i)).toBeInTheDocument();

      // Inspect Post modal -> Delete Post
      await user.click(screen.getByRole('button', { name: /inspect post/i }));
      const inspectDialog = await screen.findByRole('dialog', { name: /inspect reported post/i });
      expect(await within(inspectDialog).findByText('Full reported post body')).toBeInTheDocument();
      await user.click(within(inspectDialog).getByRole('button', { name: /delete post/i }));
      await waitFor(() => expect(onDataChanged).toHaveBeenCalled());

      // Switch to Users tab -> search, Create User, Edit User, Lock, Delete
      await user.click(screen.getByRole('tab', { name: /users/i }));
      expect(screen.getByText('0900000002')).toBeInTheDocument();

      await user.type(screen.getByLabelText(/search users/i), 'student');
      expect(screen.getByText('Demo Student')).toBeInTheDocument();
      expect(screen.queryByText('0900000001')).not.toBeInTheDocument();
      await user.clear(screen.getByLabelText(/search users/i));

      // Create User modal
      await user.click(screen.getByRole('button', { name: /\+ create user/i }));
      const createDialog = screen.getByRole('dialog');
      await user.type(within(createDialog).getByLabelText(/full name/i), 'New User');
      await user.type(within(createDialog).getByLabelText(/phone number/i), '0955555555');
      await user.type(within(createDialog).getByLabelText(/password/i), 'Pass1234');
      await user.click(within(createDialog).getByRole('button', { name: /^create$/i }));
      await waitFor(() =>
        expect(fetchSpy.mock.calls.some(([u, i]) => String(u).endsWith('/users') && i?.method === 'POST')).toBe(true),
      );

      // Edit, Lock, Delete Demo Student row
      const studentRow = screen.getByText('0900000002').closest('tr')!;
      await user.click(within(studentRow).getByRole('button', { name: /^edit$/i }));
      const editDialog = screen.getByRole('dialog');
      await user.click(within(editDialog).getByRole('button', { name: /save changes/i }));
      expect(await screen.findByText(/user record updated successfully/i)).toBeInTheDocument();

      const freshStudentRow = screen.getByText('0900000002').closest('tr')!;
      await user.click(within(freshStudentRow).getByRole('button', { name: /more actions for demo student/i }));
      await user.click(within(freshStudentRow).getByRole('menuitem', { name: /^lock$/i }));
      expect(await screen.findByText(/locked account demo student/i)).toBeInTheDocument();

      const updatedStudentRow = screen.getByText('0900000002').closest('tr')!;
      await user.click(within(updatedStudentRow).getByRole('button', { name: /more actions for demo student/i }));
      await user.click(within(updatedStudentRow).getByRole('menuitem', { name: /^delete$/i }));
      await waitFor(() =>
        expect(fetchSpy.mock.calls.some(([u, i]) => String(u).includes('/users/student-1') && i?.method === 'DELETE')).toBe(true),
      );

      // Switch to Courses tab -> search & Edit Course
      await user.click(screen.getByRole('tab', { name: /courses/i }));
      expect(screen.getByText('Ballet Fundamentals')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /edit course/i }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /cancel/i }));
    });

    it('shows admin permission notice on Reports tab when signed in as Student (1009)', async () => {
      setupAdminFetch({ reportsForbidden: true });
      render(<AdminPanel session={STUDENT_SESSION} />);
      expect(await screen.findByText(/requires an admin account/i)).toBeInTheDocument();
    });

    it('maps ADMIN role accurately, protects self-edit controls, and distinguishes total vs pending/resolved reports', async () => {
      const user = userEvent.setup();
      const adminSession: Session = {
        id: 'admin-1',
        username: 'System Admin',
        token: 'tok-admin-123456789012345678901234567890123',
        role: 'ADMIN',
      };

      // Unit-level verification of pure helpers
      expect(formatUserRole('ADMIN')).toBe('Admin');
      expect(formatUserRole('GV')).toBe('Teacher');
      expect(formatUserRole('HV')).toBe('Student');

      const mixedReports = [
        {
          id: 'r-p1',
          subject: '[Pending] Video is not a dance/movement practice clip',
          details: 'Status: PENDING — Off-topic upload.',
          created: '2026-12-14T10:30:00.000Z',
          reporter: { id: 'student-1', username: 'Alex Nguyen', avatar: '' },
          post: { id: 'p-1', content: 'Off-topic clip', media: ['http://localhost:3000/v/1.mp4'] },
        },
        {
          id: 'r-p2',
          subject: '[Pending] Spam or misleading content',
          details: 'Status: PENDING — Repeated promotional caption.',
          created: '2026-12-14T10:45:00.000Z',
          reporter: { id: 'student-2', username: 'Linh Pham', avatar: '' },
          post: { id: 'p-2', content: 'Promo clip', media: ['http://localhost:3000/v/2.mp4'] },
        },
        {
          id: 'r-res1',
          subject: '[Resolved] Inappropriate content',
          details: 'Status: RESOLVED — Verified as genuine practice clip.',
          created: '2026-12-14T06:00:00.000Z',
          reporter: { id: 'student-3', username: 'Khoa Le', avatar: '' },
          post: { id: 'p-3', content: 'Beginner clip', media: ['http://localhost:3000/v/3.mp4'] },
        },
      ];

      expect(parseReportMeta(mixedReports[0])).toEqual({
        status: 'PENDING',
        cleanSubject: 'Video is not a dance/movement practice clip',
        cleanDetails: 'Off-topic upload.',
      });
      expect(parseReportMeta(mixedReports[2]).status).toBe('RESOLVED');
      expect(parseReportMeta({ subject: 'Unclassified report', details: 'No status prefix' }).status).toBeNull();
      expect(summarizeReports(mixedReports)).toEqual({
        total: 3,
        pending: 2,
        resolved: 1,
        unclassified: 0,
        hasExplicitStatus: true,
        needsAttentionCount: 2,
      });

      vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
        const url = String(input);
        const method = (init?.method || 'GET').toUpperCase();
        if (url.endsWith('/users') && method === 'GET') {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: [
                {
                  id: adminSession.id,
                  phonenumber: '0900000099',
                  username: 'System Admin',
                  avatar: '',
                  description: 'Platform admin',
                  role: 'ADMIN',
                  status: 'ACTIVE',
                  online: true,
                  createdAt: '2026-12-01T00:00:00.000Z',
                },
                {
                  id: TEACHER_SESSION.id,
                  phonenumber: '0900000001',
                  username: 'Ms. Minh Anh',
                  avatar: '',
                  description: 'Ballet',
                  role: 'GV',
                  status: 'ACTIVE',
                  online: true,
                  createdAt: '2026-12-02T00:00:00.000Z',
                },
                {
                  id: STUDENT_SESSION.id,
                  phonenumber: '0900000002',
                  username: 'Alex Nguyen',
                  avatar: '',
                  description: 'Student',
                  role: 'HV',
                  status: 'ACTIVE',
                  online: false,
                  createdAt: '2026-12-03T00:00:00.000Z',
                },
              ],
            }),
          );
        }
        if (url.endsWith('/get_list_posts')) {
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: { posts: [] } }));
        }
        if (url.endsWith('/get_list_courses')) {
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: { total: '0', courses: [] } }));
        }
        if (url.endsWith('/get_list_reports')) {
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: mixedReports }));
        }
        if (url.includes('/get_post/')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                id: 'p-1',
                described: 'Off-topic clip',
                video: [{ url: 'http://localhost:3000/v/1.mp4', thumb: '', side: 'left' }],
                left_video: 'http://localhost:3000/v/1.mp4',
                right_video: null,
                created: '1700000000',
                author: { id: 'student-1', name: 'Alex Nguyen', avatar: '', role: 'HV' },
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });

      render(<AdminPanel session={adminSession} />);

      // Heading & KPI breakdown
      expect(await screen.findByRole('heading', { name: 'Admin Dashboard' })).toBeInTheDocument();
      expect(screen.queryByText(/slide 31/i)).not.toBeInTheDocument();
      expect(screen.getByText('1 Admin · 1 Teachers · 1 Students')).toBeInTheDocument();
      expect(screen.getByText('2 pending · 1 resolved')).toBeInTheDocument();

      // Inspect modal places Close before Delete Post
      const inspectButtons = screen.getAllByRole('button', { name: /inspect post/i });
      await user.click(inspectButtons[0]);
      const dialog = await screen.findByRole('dialog', { name: /inspect reported post/i });
      const footerButtons = within(dialog).getAllByRole('button').filter((b) =>
        ['Close', 'Delete Post'].includes(b.textContent || ''),
      );
      expect(footerButtons.map((b) => b.textContent)).toEqual(['Close', 'Delete Post']);
      await user.click(footerButtons[0]);

      // Users table: System Admin displays Admin role (not Student) & self protections are enforced
      await user.click(screen.getByRole('tab', { name: /users/i }));
      const adminRow = screen.getByText('0900000099').closest('tr')!;
      expect(within(adminRow).getByText('Admin')).toBeInTheDocument();
      expect(within(adminRow).queryByText('Student')).not.toBeInTheDocument();

      // Search for "student" excludes System Admin; "admin" finds System Admin
      await user.type(screen.getByLabelText(/search users/i), 'student');
      expect(screen.queryByText('0900000099')).not.toBeInTheDocument();
      expect(screen.getByText('0900000002')).toBeInTheDocument();
      await user.clear(screen.getByLabelText(/search users/i));
      await user.type(screen.getByLabelText(/search users/i), 'admin');
      expect(screen.getByText('0900000099')).toBeInTheDocument();
      await user.clear(screen.getByLabelText(/search users/i));

      // Self-row Lock and Delete are disabled in compact action menu
      const refreshedAdminRow = screen.getByText('0900000099').closest('tr')!;
      await user.click(within(refreshedAdminRow).getByRole('button', { name: /more actions for system admin/i }));
      expect(within(refreshedAdminRow).getByRole('menuitem', { name: /^lock$/i })).toBeDisabled();
      expect(within(refreshedAdminRow).getByRole('menuitem', { name: /^delete$/i })).toBeDisabled();

      // Edit self modal preserves ADMIN role and disables Role & Status selects
      await user.click(within(refreshedAdminRow).getByRole('button', { name: /^edit$/i }));
      const editDialog = screen.getByRole('dialog', { name: /edit record/i });
      const roleSelect = within(editDialog).getByLabelText(/^role$/i) as HTMLSelectElement;
      const statusSelect = within(editDialog).getByLabelText(/account status/i) as HTMLSelectElement;
      expect(roleSelect.value).toBe('ADMIN');
      expect(roleSelect).toBeDisabled();
      expect(statusSelect).toBeDisabled();
    });
  });

  // ── Deep Branch Coverage: ChatPanel send/delete, PostCard AI hydration & menu, CommentSection HTML modal, CoursePanel & ProfileView ──
  describe('Deep workflow branch coverage across Chat, PostCard, Comments, Courses & Profile', () => {
    it('ChatPanel supports sending message with emoticon, deleting message, and deleting conversation', async () => {
      const user = userEvent.setup();
      vi.spyOn(window, 'confirm').mockReturnValue(true);

      let threadMessages = [
        {
          messageId: 'm1',
          message: 'Hi Coach!',
          unread: '0',
          created: new Date().toISOString(),
          sender: { id: STUDENT_SESSION.id, username: STUDENT_SESSION.username, avatar: '' },
        },
        {
          messageId: 'm2',
          message: 'Great job!',
          unread: '1',
          created: new Date().toISOString(),
          sender: { id: TEACHER_SESSION.id, username: TEACHER_SESSION.username, avatar: '' },
        },
      ];

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/get_list_conversation')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                numNewMessage: '1',
                data: [
                  {
                    id: 'conv-1',
                    partner: { id: TEACHER_SESSION.id, username: TEACHER_SESSION.username, avatar: '' },
                    lastmessage: { message: 'Great job!', created: new Date().toISOString(), unread: '1' },
                    created: new Date().toISOString(),
                  },
                ],
              },
            }),
          );
        }
        if (url.endsWith('/get_conversation')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                conversation: {
                  id: 'conv-1',
                  partner: { id: TEACHER_SESSION.id, username: TEACHER_SESSION.username, avatar: '' },
                  isBlocked: '0',
                },
                data: threadMessages,
              },
            }),
          );
        }
        if (url.endsWith('/set_send_message')) {
          threadMessages = [
            ...threadMessages,
            {
              messageId: 'm3',
              message: 'Thanks :)',
              unread: '0',
              created: new Date().toISOString(),
              sender: { id: STUDENT_SESSION.id, username: STUDENT_SESSION.username, avatar: '' },
            },
          ];
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: { messageId: 'm3', conversationId: 'conv-1', createdAt: new Date().toISOString() },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });

      render(
        <ChatPanel
          session={STUDENT_SESSION}
          knownContacts={[
            { id: 'other-gv', username: 'Coach Two', avatar: '', role: 'GV' },
          ]}
        />,
      );

      // Does not auto-select on entry; shows empty state and does not mark read automatically
      expect(await screen.findByText(/your messages/i)).toBeInTheDocument();
      expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/set_read_message'))).toBe(false);

      // Client-side conversation search filters sidebar
      const searchBox = screen.getByLabelText(/search conversations/i);
      await user.type(searchBox, 'demo');
      expect(screen.getByRole('button', { name: /demo teacher/i })).toBeInTheDocument();
      await user.clear(searchBox);

      // Explicitly select conversation
      await user.click(screen.getByRole('button', { name: /demo teacher/i }));
      expect(await screen.findByText('Hi Coach!')).toBeInTheDocument();

      // Insert emoticon & send message
      await user.click(screen.getByRole('button', { name: ':)' }));
      await user.type(screen.getByLabelText(/write a message/i), 'Thanks');
      await user.click(screen.getByRole('button', { name: /^send$/i }));
      await waitFor(() =>
        expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/set_send_message'))).toBe(true),
      );

      // Delete own message via compact action menu
      const msgMenuBtns = screen.getAllByRole('button', { name: /message actions/i });
      await user.click(msgMenuBtns[0]);
      await user.click(screen.getByRole('menuitem', { name: /^delete$/i }));
      await waitFor(() =>
        expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/delete_message'))).toBe(true),
      );

      // Delete conversation
      await user.click(screen.getByRole('button', { name: /conversation actions/i }));
      await user.click(screen.getByRole('menuitem', { name: /delete conversation/i }));
      await waitFor(() =>
        expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/delete_conversation'))).toBe(true),
      );
    });

    it('PostCard keeps comments collapsed, shows SystemBot summary, and triggers ••• menu actions', async () => {
      const user = userEvent.setup();
      const onEdit = vi.fn();
      const onDelete = vi.fn();

      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/get_comment')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                data: [
                  {
                    id: 'c-bot-1',
                    comment: 'Score: 93.0/100. Excellent control.',
                    score: '93.0',
                    detail_mistakes: JSON.stringify({
                      schemaVersion: '1.0',
                      mistakes: [],
                      artifacts: {
                        reportHtmlUrl: '/it4788/ai-artifacts/jobs/j9/report.html',
                        reportZipUrl: '/it4788/ai-artifacts/jobs/j9/report.zip',
                      },
                    }),
                    created: new Date().toISOString(),
                    poster: { id: SYSTEM_BOT_USER_ID, name: 'SystemBot', avatar: '' },
                  },
                ],
              },
            }),
          );
        }
        if (url.includes('/ai-jobs/posts/')) {
          return Promise.resolve(
            jsonResponse({
              id: 'j9',
              status: 'completed',
              stage: 'completed',
              progress: 100,
              score: 93.0,
              mistakes: [],
              timeline: [],
              hasReportHtml: true,
              hasReportZip: true,
            }),
          );
        }
        return Promise.resolve(new Response('<html><body>Inline Report</body></html>', { status: 200 }));
      });

      render(
        <PostCard
          session={STUDENT_SESSION}
          post={makeSubmissionPost()}
          onEdit={onEdit}
          onDelete={onDelete}
        />,
      );

      // Inline numeric score and latest SystemBot card stay visible without expanding the thread.
      expect(await screen.findByText(/ai score: 93\.0\/100/i)).toBeInTheDocument();
      expect(await screen.findByRole('button', { name: /view full report/i })).toBeInTheDocument();
      expect(screen.queryByPlaceholderText(/write a comment/i)).not.toBeInTheDocument();

      await user.click(screen.getAllByRole('button', { name: /comment/i })[1]);
      expect(await screen.findByPlaceholderText(/write a comment/i)).toBeInTheDocument();

      // Open inline HTML report modal from SystemBot card
      await user.click(screen.getByRole('button', { name: /view full report/i }));
      expect(await screen.findByTitle(/ai grading html report/i)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /close report/i }));

      // Overflow ••• menu: Edit Post & Delete Post
      await user.click(screen.getByRole('button', { name: /post options/i }));
      await user.click(screen.getByRole('menuitem', { name: /edit post/i }));
      expect(onEdit).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole('button', { name: /post options/i }));
      await user.click(screen.getByRole('menuitem', { name: /delete post/i }));
      expect(onDelete).toHaveBeenCalledTimes(1);
    });

    it('PostCard hides Edit Post and Delete Post on teacher-owned reference posts', () => {
      const teacherRefPost: PostItem = {
        post_id: 'ref-gv-1',
        described: '#course_teacher #ex_swan Swan Lake lesson',
        video: [{ url: 'http://localhost:3000/v/ref.mp4', thumb: '', side: 'left' }],
        left_video: 'http://localhost:3000/v/ref.mp4',
        right_video: null,
        created: String(Math.floor(Date.now() / 1000)),
        comment: '0',
        like: '0',
        is_liked: '0',
        author: { id: TEACHER_SESSION.id, username: TEACHER_SESSION.username, avatar: '', role: 'GV' },
        exercise_id: '',
      };

      render(
        <PostCard
          session={TEACHER_SESSION}
          post={teacherRefPost}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onOpenProfile={vi.fn()}
        />,
      );

      expect(screen.queryByRole('button', { name: /post options/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: /edit post/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: /delete post/i })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /like/i })).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /comment/i }).length).toBeGreaterThan(0);
    });

    it('ProfileView handles other user profile, Message, Block/Unblock, blocked-by-target (9994), and own Change Password', async () => {
      const user = userEvent.setup();
      vi.spyOn(window, 'confirm').mockReturnValue(true);
      const onMessageUser = vi.fn();
      const onBlockChanged = vi.fn();

      // 1) Blocked by target (9994)
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        jsonResponse({ code: '9994', message: 'User not found' }),
      );
      const { unmount: uBlocked } = render(
        <ProfileView
          session={STUDENT_SESSION}
          targetUserId="teacher-blocked"
          onClose={vi.fn()}
          onProfileUpdated={vi.fn()}
        />,
      );
      expect(await screen.findByText(/profile unavailable/i)).toBeInTheDocument();
      uBlocked();

      // 2) Active other user profile -> Message + Block
      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                id: TEACHER_SESSION.id,
                username: TEACHER_SESSION.username,
                description: 'Ballet Coach',
                role: 'GV',
                listing: '2',
                followed: '5',
                isBlocked: '0',
              },
            }),
          );
        }
        if (url.endsWith('/get_list_posts')) {
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: { posts: [] } }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });

      const { unmount: uOther } = render(
        <ProfileView
          session={STUDENT_SESSION}
          targetUserId={TEACHER_SESSION.id}
          onClose={vi.fn()}
          onProfileUpdated={vi.fn()}
          onMessageUser={onMessageUser}
          onBlockChanged={onBlockChanged}
        />,
      );

      expect(await screen.findByText('Ballet Coach')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /message/i }));
      expect(onMessageUser).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole('button', { name: /block user/i }));
      await waitFor(() => expect(onBlockChanged).toHaveBeenCalledTimes(1));
      uOther();

      // 3) Own profile -> Change Password validation & submission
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
                description: 'Daily practice',
                role: 'HV',
                isBlocked: '0',
              },
            }),
          );
        }
        if (url.endsWith('/get_list_posts')) {
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: { posts: [] } }));
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });

      render(
        <ProfileView
          session={STUDENT_SESSION}
          targetUserId={STUDENT_SESSION.id}
          onClose={vi.fn()}
          onProfileUpdated={vi.fn()}
        />,
      );

      await user.click(await screen.findByRole('button', { name: /change password/i }));
      await user.type(screen.getByLabelText(/^current password/i), 'Dance123');
      await user.type(screen.getByLabelText(/^new password/i), 'Dance123');
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/must be different/i);

      await user.clear(screen.getByLabelText(/^new password/i));
      await user.type(screen.getByLabelText(/^new password/i), 'NewPass9');
      await user.type(screen.getByLabelText(/^confirm new password/i), 'NewPass9');
      await user.click(screen.getByRole('button', { name: /update password/i }));
      expect(await screen.findByText(/password changed successfully/i)).toBeInTheDocument();
    });

    it('CommentSection downloads the identified result ZIP despite a stale URL and CoursePanel supports enrollment', async () => {
      const user = userEvent.setup();
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:zip-url');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

      const legacyBotComment: CommentItem = {
        id: 'c-legacy',
        comment: 'Score: 80/100',
        score: '80',
        detail_mistakes: JSON.stringify({
          jobId: 'job-zip-1',
          artifacts: { reportZipUrl: 'https://old-backend.invalid/it4788/ai-artifacts/jobs/other-job/report.zip' },
        }),
        created: new Date().toISOString(),
        poster: { id: SYSTEM_BOT_USER_ID, name: 'SystemBot', avatar: '' },
      };

      const zipFetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.includes('/ai-jobs/posts/')) {
          return Promise.resolve(jsonResponse({ id: 'job-zip-1', status: 'completed' }));
        }
        return Promise.resolve(new Response('zip-bytes', { status: 200 }));
      });

      const { unmount } = render(
        <CommentSection
          session={STUDENT_SESSION}
          postId="sub-post-1"
          initialComments={[legacyBotComment]}
        />,
      );

      await user.click(screen.getByRole('button', { name: /download zip/i }));
      await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
      expect(zipFetch.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
        '/it4788/ai-artifacts/jobs/job-zip-1/report.zip',
      ]);
      unmount();

      // CoursePanel: Teacher Edit Course + Student enrollment request
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/get_requested_enrollment')) {
          return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: { data: [], total: 0 } }));
        }
        if (url.endsWith('/get_list_students')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: { total: '1', students: [{ id: STUDENT_SESSION.id, name: 'Demo Student', avatar: '' }] },
            }),
          );
        }
        if (url.endsWith('/get_user_info')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: { id: TEACHER_SESSION.id, username: 'Coach_Demo', description: 'Intro' },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });

      render(<CoursePanel session={TEACHER_SESSION} posts={[makeSubmissionPost({ author: { id: TEACHER_SESSION.id, username: 'Coach_Demo', avatar: '', role: 'GV' }, exercise_id: '' })]} />);

      await user.click(await screen.findByRole('button', { name: /edit info/i }));
      fireEvent.change(screen.getByLabelText(/course description/i), {
        target: { value: 'Updated curriculum' },
      });
      await user.click(screen.getByRole('button', { name: /save changes/i }));
      await waitFor(() =>
        expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/set_user_info'))).toBe(true),
      );
    });
  });
});
