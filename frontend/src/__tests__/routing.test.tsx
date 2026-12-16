import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppContent } from '../App';
import type { Session } from '../types';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const STUDENT_SESSION: Session = {
  id: 'student-1',
  username: 'Demo Student',
  token: 'tok-hv',
  avatar: '',
  role: 'HV',
};

const ADMIN_SESSION: Session = {
  id: 'admin-1',
  username: 'System Admin',
  token: 'tok-admin',
  avatar: '',
  role: 'ADMIN',
};

function LocationProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <output data-testid="current-path">{location.pathname}</output>
      <button type="button" onClick={() => navigate(-1)}>
        Test Back
      </button>
      <button type="button" onClick={() => navigate(1)}>
        Test Forward
      </button>
    </div>
  );
}

function mockBackendApi(session: Session) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = String(input);
    if (url.includes('/ai-jobs/health')) {
      return Promise.resolve(
        jsonResponse({
          backendOnline: true,
          aiServiceReachable: false,
          mode: 'UNREACHABLE',
          workerState: 'OFFLINE',
          deviceName: null,
          queueDepth: 0,
          lanUrls: [],
          lastError: null,
          checkedAt: '2026-12-16T00:00:00Z',
          status: 'offline',
          gpuAvailable: false,
          queuedJobs: 0,
          runningJobs: 0,
          version: null,
        }),
      );
    }
    if (url.endsWith('/get_user_info')) {
      return Promise.resolve(
        jsonResponse({
          code: '1000',
          data: {
            id: session.id,
            username: session.username,
            role: session.role,
            avatar: '',
            description: 'Bio',
            isBlocked: '0',
          },
        }),
      );
    }
    if (url.endsWith('/get_list_posts')) {
      return Promise.resolve(
        jsonResponse({
          code: '1000',
          data: {
            posts: [
              {
                post_id: 'lesson-1',
                described: '#contemporary_dance Swan Lake Reference',
                created: String(Date.now()),
                modified: String(Date.now()),
                like: '0',
                comment: '0',
                is_liked: '0',
                is_blocked: '0',
                can_edit: '0',
                can_comment: '1',
                left_video: 'http://localhost:3000/v/left.mp4',
                right_video: null,
                video: [],
                exercise_id: '',
                author: { id: 'teacher-1', username: 'Ms. Minh Anh', avatar: '', role: 'GV' },
              },
            ],
            last_id: 'lesson-1',
          },
        }),
      );
    }
    if (url.endsWith('/get_list_courses')) {
      return Promise.resolve(
        jsonResponse({
          code: '1000',
          data: {
            data: [
              {
                course_id: 'teacher-1',
                username: 'Ms. Minh Anh',
                description: 'Contemporary & Ballet #contemporary_dance',
                avatar: '',
                left_video: '',
                right_video: '',
                left_video_thumb: '',
                right_video_thumb: '',
                is_enrolled: '1',
                is_requested: '0',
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
          data: {
            total: '1',
            courses: [{ id: 'teacher-1', name: 'Ms. Minh Anh', avatar: '' }],
          },
        }),
      );
    }
    if (url.endsWith('/get_list_conversation')) {
      return Promise.resolve(
        jsonResponse({
          code: '1000',
          data: {
            data: [
              {
                id: 'conv-1',
                partner: { id: 'teacher-1', username: 'Ms. Minh Anh', avatar: '' },
                lastMessage: { message: 'Hello student!', created: String(Date.now()), unread: '1' },
              },
            ],
            numNewMessage: '1',
          },
        }),
      );
    }
    if (url.endsWith('/get_conversation')) {
      return Promise.resolve(
        jsonResponse({
          code: '1000',
          data: {
            conversation: {
              id: 'conv-1',
              partner: { id: 'teacher-1', username: 'Ms. Minh Anh', avatar: '' },
              isBlocked: '0',
            },
            data: [
              {
                messageId: 'm-1',
                message: 'Hello student!',
                unread: '1',
                created: String(Date.now()),
                sender: { id: 'teacher-1', username: 'Ms. Minh Anh', avatar: '' },
              },
            ],
          },
        }),
      );
    }
    if (url.endsWith('/get_notification')) {
      return Promise.resolve(jsonResponse({ code: '1000', data: { data: [], badge: '0' } }));
    }
    if (url.endsWith('/get_push_settings')) {
      return Promise.resolve(jsonResponse({ code: '1000', data: { soundOn: '1' } }));
    }
    if (url.endsWith('/get_list_reports')) {
      return Promise.resolve(jsonResponse({ code: '1000', data: { data: [] } }));
    }
    if (url.includes('/users')) {
      return Promise.resolve(jsonResponse({ code: '1000', data: [] }));
    }
    return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
  });
}

describe('React Router URL-based navigation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('supports direct URLs, course deep link, and Back/Forward navigation', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dance-skill-session', JSON.stringify(STUDENT_SESSION));
    mockBackendApi(STUDENT_SESSION);

    render(
      <MemoryRouter initialEntries={['/courses/teacher-1']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );

    // Direct /courses/:courseId renders Course Lessons
    expect(screen.getByTestId('current-path')).toHaveTextContent('/courses/teacher-1');
    expect(await screen.findByText(/Swan Lake Reference/i)).toBeInTheDocument();

    // Back to Courses updates URL to /courses
    await user.click(screen.getByRole('button', { name: /back to courses/i }));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/courses');
    expect(await screen.findByRole('heading', { name: /^courses$/i })).toBeInTheDocument();

    // Browser Back returns to /courses/teacher-1; Forward returns to /courses
    await user.click(screen.getByRole('button', { name: 'Test Back' }));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/courses/teacher-1');
    await user.click(screen.getByRole('button', { name: 'Test Forward' }));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/courses');
  });

  it('keeps /messages unselected without marking read and supports /messages/:partnerId deep link', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dance-skill-session', JSON.stringify(STUDENT_SESSION));
    const fetchSpy = mockBackendApi(STUDENT_SESSION);

    const { unmount } = render(
      <MemoryRouter initialEntries={['/messages']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/your messages/i)).toBeInTheDocument();
    expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/set_read_message'))).toBe(false);

    // Selecting conversation updates URL to /messages/teacher-1
    await user.click(await screen.findByRole('button', { name: /ms\. minh anh/i }));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/messages/teacher-1');
    expect((await screen.findAllByText('Hello student!')).length).toBeGreaterThan(0);
    unmount();

    // Simulated refresh directly on /messages/teacher-1 restores the selected thread
    render(
      <MemoryRouter initialEntries={['/messages/teacher-1']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('current-path')).toHaveTextContent('/messages/teacher-1');
    expect((await screen.findAllByText('Hello student!')).length).toBeGreaterThan(0);
  });

  it('enforces auth on protected routes, redirects non-ADMIN away from /admin, and allows ADMIN', async () => {
    // Unauthenticated user sees AuthScreen
    render(
      <MemoryRouter initialEntries={['/courses']}>
        <AppContent />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /log in/i })).toBeInTheDocument();

    // Non-ADMIN (HV) visiting /admin is redirected to /
    localStorage.setItem('dance-skill-session', JSON.stringify(STUDENT_SESSION));
    mockBackendApi(STUDENT_SESSION);
    const { unmount } = render(
      <MemoryRouter initialEntries={['/admin']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId('current-path')).toHaveTextContent('/'));
    expect(screen.getByRole('heading', { name: /learning feed/i })).toBeInTheDocument();
    unmount();

    // ADMIN visiting /admin renders Admin Dashboard
    localStorage.setItem('dance-skill-session', JSON.stringify(ADMIN_SESSION));
    mockBackendApi(ADMIN_SESSION);
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('current-path')).toHaveTextContent('/admin');
    expect(await screen.findByRole('heading', { name: /admin dashboard/i })).toBeInTheDocument();
  });

  it('supports /profile and /users/:userId routed pages and persists multipart avatar/cover uploads', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dance-skill-session', JSON.stringify(STUDENT_SESSION));
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview-img');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    let savedAvatar = '';
    let savedCover = '';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = String(input);
      if (url.includes('/ai-jobs/health')) {
        return Promise.resolve(jsonResponse({ backendOnline: true, aiServiceReachable: false, mode: 'UNREACHABLE', workerState: 'OFFLINE', deviceName: null, queueDepth: 0, lanUrls: [], lastError: null, checkedAt: '2026-12-16T00:00:00Z', status: 'offline', gpuAvailable: false, queuedJobs: 0, runningJobs: 0, version: null }));
      }
      if (url.endsWith('/get_user_info')) {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        if (body.userId === 'teacher-1') {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                id: 'teacher-1',
                username: 'Ms. Minh Anh',
                role: 'GV',
                avatar: 'http://localhost:3000/it4788/videos/teacher-avatar.png/stream',
                coverImage: '',
                description: 'Ballet & Contemporary',
                listing: '5',
                followed: '4',
                isBlocked: '0',
              },
            }),
          );
        }
        return Promise.resolve(
          jsonResponse({
            code: '1000',
            data: {
              id: STUDENT_SESSION.id,
              username: STUDENT_SESSION.username,
              phonenumber: '0900000002',
              role: 'HV',
              avatar: savedAvatar,
              coverImage: savedCover,
              description: 'Practicing daily',
              listing: '4',
              followed: '2',
              isBlocked: '0',
            },
          }),
        );
      }
      if (url.endsWith('/set_user_info')) {
        const form = init?.body as FormData;
        if (form?.get('avatar')) savedAvatar = 'http://localhost:3000/it4788/videos/new-avatar.png/stream';
        if (form?.get('coverImage')) savedCover = 'http://localhost:3000/it4788/videos/new-cover.jpg/stream';
        // Mirror real backend behavior: set_user_info returns listing='0' & followed='0'
        return Promise.resolve(
          jsonResponse({
            code: '1000',
            data: {
              id: STUDENT_SESSION.id,
              username: STUDENT_SESSION.username,
              phonenumber: '0900000002',
              role: 'HV',
              avatar: savedAvatar,
              coverImage: savedCover,
              description: 'Practicing daily',
              listing: '0',
              followed: '0',
              isBlocked: '0',
            },
          }),
        );
      }
      if (url.endsWith('/get_list_posts')) {
        return Promise.resolve(
          jsonResponse({
            code: '1000',
            data: {
              posts: [
                {
                  post_id: 'own-post-1',
                  described: 'My practice video',
                  created: String(Date.now()),
                  modified: String(Date.now()),
                  like: '0',
                  comment: '0',
                  is_liked: '0',
                  is_blocked: '0',
                  can_edit: '1',
                  can_comment: '1',
                  left_video: 'http://localhost:3000/v/left.mp4',
                  right_video: null,
                  video: [],
                  exercise_id: 'ref-1',
                  author: { id: STUDENT_SESSION.id, username: STUDENT_SESSION.username, avatar: savedAvatar, role: 'HV' },
                },
              ],
              last_id: 'own-post-1',
            },
          }),
        );
      }
      if (url.endsWith('/get_list_courses') || url.endsWith('/get_list_conversation') || url.endsWith('/get_notification')) {
        return Promise.resolve(jsonResponse({ code: '1000', data: { data: [], badge: '0', numNewMessage: '0' } }));
      }
      if (url.endsWith('/get_list_courses_of_student')) {
        return Promise.resolve(jsonResponse({ code: '1000', data: { total: '0', courses: [] } }));
      }
      return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
    });

    // 1. Direct /users/:userId renders public routed profile without private phone
    const { unmount: unmountPublic } = render(
      <MemoryRouter initialEntries={['/users/teacher-1']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('current-path')).toHaveTextContent('/users/teacher-1');
    expect(await screen.findByRole('heading', { name: 'Ms. Minh Anh' })).toBeInTheDocument();
    expect(screen.queryByText(/phone:/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /block user/i })).toBeInTheDocument();
    // Public profile route must not highlight News Feed or Profile & Password
    expect(screen.getByRole('button', { name: /profile & password/i })).not.toHaveClass('active');
    unmountPublic();

    // 2. Direct /profile renders own routed profile, highlights Profile & Password, and preserves stats after save
    const { unmount: unmountOwn } = render(
      <MemoryRouter initialEntries={['/profile']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('current-path')).toHaveTextContent('/profile');
    expect(screen.getByRole('button', { name: /profile & password/i })).toHaveClass('active');
    const statsRegion = await screen.findByLabelText('Profile statistics');
    expect(statsRegion).toHaveTextContent('4Posts');
    expect(statsRegion).toHaveTextContent('2Courses');

    await user.click(await screen.findByRole('button', { name: /edit profile/i }));

    // Reject oversized image (>5 MB)
    const oversized = new File([new Uint8Array(5 * 1024 * 1024 + 10)], 'huge.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText(/profile photo \(avatar\)/i), oversized);
    expect(screen.getByRole('alert')).toHaveTextContent(/5 MB or smaller/i);

    // Upload valid avatar + cover image
    const avatarPng = new File(['pngdata'], 'avatar.png', { type: 'image/png' });
    const coverJpg = new File(['jpgdata'], 'cover.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText(/profile photo \(avatar\)/i), avatarPng);
    await user.upload(screen.getByLabelText(/cover image/i), coverJpg);
    await user.click(screen.getByRole('button', { name: /save profile/i }));

    expect(await screen.findByText(/profile updated successfully/i)).toBeInTheDocument();
    expect(fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/set_user_info'))).toBe(true);
    // Statistics must remain 4 Posts & 2 Courses (NOT reset to 0!)
    expect(screen.getByLabelText('Profile statistics')).toHaveTextContent('4Posts');
    expect(screen.getByLabelText('Profile statistics')).toHaveTextContent('2Courses');
    // User's own post avatar must sync immediately to the newly uploaded avatar URL
    const syncedPostImgs = document.querySelectorAll('.fb-post-card img.fb-avatar-img');
    expect(syncedPostImgs.length).toBeGreaterThan(0);
    expect(syncedPostImgs[0]).toHaveAttribute('src', 'http://localhost:3000/it4788/videos/new-avatar.png/stream');
    unmountOwn();

    // 3. Simulated page refresh on /profile restores persisted avatar and cover from backend
    render(
      <MemoryRouter initialEntries={['/profile']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );
    const avatarImg = await screen.findByAltText(/demo student avatar/i);
    expect(avatarImg).toHaveAttribute('src', 'http://localhost:3000/it4788/videos/new-avatar.png/stream');
    expect(screen.getByLabelText('Profile cover')).toHaveStyle({
      backgroundImage: 'url(http://localhost:3000/it4788/videos/new-cover.jpg/stream)',
    });
  });

  it('Module 15C.2: omits reference fields for GV composer, refreshes Course Lessons, and shows AI JobProgress/ResultPanel on /courses/:courseId', async () => {
    const user = userEvent.setup();
    const teacherSession: Session = {
      id: 'teacher-1',
      token: 'tok-gv',
      username: 'Ms. Minh Anh',
      role: 'GV',
      avatar: '',
    };
    localStorage.setItem('dance-skill-session', JSON.stringify(teacherSession));

    const addPostBodies: FormData[] = [];
    let teacherLessonCreated = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/ai-jobs/health')) {
        return Promise.resolve(jsonResponse({ backendOnline: true, aiServiceReachable: true, mode: 'CONFIGURED_MOCK', workerState: 'IDLE', queueDepth: 0 }));
      }
      if (url.endsWith('/get_list_posts')) {
        const posts = [
          {
            post_id: 'ref-old-1',
            described: 'Old Reference Lesson',
            created: '1700000000',
            modified: '1700000000',
            like: '0',
            comment: '0',
            is_liked: '0',
            is_blocked: '0',
            can_edit: '0',
            can_comment: '1',
            left_video: 'http://localhost:3000/v/old.mp4',
            right_video: null,
            video: [],
            exercise_id: null,
            author: { id: 'teacher-1', username: 'Ms. Minh Anh', avatar: '', role: 'GV' },
          },
          ...(teacherLessonCreated
            ? [
                {
                  post_id: 'ref-new-v2',
                  described: '#course_teacher1 #ex_refnewv2 Acceptance Test — Teacher Reference V2',
                  created: '1700000500',
                  modified: '1700000500',
                  like: '0',
                  comment: '0',
                  is_liked: '0',
                  is_blocked: '0',
                  can_edit: '0',
                  can_comment: '1',
                  left_video: 'http://localhost:3000/v/new.mp4',
                  right_video: null,
                  video: [],
                  exercise_id: null,
                  author: { id: 'teacher-1', username: 'Ms. Minh Anh', avatar: '', role: 'GV' },
                },
              ]
            : []),
        ];
        return Promise.resolve(jsonResponse({ code: '1000', data: { posts, last_id: posts[posts.length - 1].post_id } }));
      }
      if (url.endsWith('/add_post')) {
        const form = init?.body as FormData;
        addPostBodies.push(form);
        teacherLessonCreated = true;
        return Promise.resolve(jsonResponse({ code: '1000', data: { id: 'ref-new-v2' } }));
      }
      if (url.includes('/ai-jobs/posts/')) {
        return Promise.resolve(
          jsonResponse({
            id: 'job-v2',
            postId: 'ref-new-v2',
            jobType: 'reference',
            status: 'completed',
            stage: 'completed',
            progress: 100,
            score: null,
            mistakes: [],
            timeline: [],
          }),
        );
      }
      if (url.endsWith('/get_list_students') || url.endsWith('/get_requested_enrollment')) {
        return Promise.resolve(jsonResponse({ code: '1000', data: { data: [] } }));
      }
      if (url.endsWith('/get_user_info')) {
        return Promise.resolve(jsonResponse({ code: '1000', data: { id: 'teacher-1', username: 'Ms. Minh Anh', role: 'GV' } }));
      }
      if (url.endsWith('/get_list_courses') || url.endsWith('/get_list_conversation') || url.endsWith('/get_notification')) {
        return Promise.resolve(jsonResponse({ code: '1000', data: { data: [], badge: '0', numNewMessage: '0' } }));
      }
      return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
    });

    render(
      <MemoryRouter initialEntries={['/courses/teacher-1']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Old Reference Lesson')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /\+ create reference lesson/i }));

    const dialog = screen.getByRole('dialog');
    const videoFile = new File(['video-bytes'], 'ref-v2.mp4', { type: 'video/mp4' });
    await user.upload(within(dialog).getByLabelText(/left view/i), videoFile);
    await user.type(within(dialog).getByRole('textbox'), 'Acceptance Test — Teacher Reference V2');
    await user.click(within(dialog).getByRole('button', { name: /publish reference/i }));

    // 1. GV payload must NOT contain exercise_id or reference_post_id
    await waitFor(() => expect(addPostBodies.length).toBe(1));
    expect(addPostBodies[0].get('exercise_id')).toBeNull();
    expect(addPostBodies[0].get('reference_post_id')).toBeNull();

    // 2. Current route /courses/teacher-1 is preserved and Course Lessons refreshes with the new lesson
    expect(screen.getByTestId('current-path')).toHaveTextContent('/courses/teacher-1');
    expect(await screen.findByText(/Acceptance Test — Teacher Reference V2/i)).toBeInTheDocument();

    // 3. ResultPanel / AI status is visible directly on /courses/:courseId without navigating to News Feed
    expect(await screen.findByText(/teacher reference ready/i)).toBeInTheDocument();
    expect(screen.getByText(/your ai analysis is complete/i)).toBeInTheDocument();

    // 4. Navigating away after completion clears the banner so it does not reopen on unrelated navigation
    await user.click(screen.getByRole('button', { name: /news feed/i }));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/');
    expect(screen.queryByText(/teacher reference ready/i)).not.toBeInTheDocument();
  });

  it('Module 15C.3: guards duplicate submission clicks, shows Practice Again for known attempts, and respects ResultPanel Close', async () => {
    const user = userEvent.setup();
    localStorage.setItem('dance-skill-session', JSON.stringify(STUDENT_SESSION));

    let resolveAddPost!: (res: Response) => void;
    const addPostDeferred = new Promise<Response>((resolve) => {
      resolveAddPost = resolve;
    });
    let addPostCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/ai-jobs/health')) {
        return Promise.resolve(jsonResponse({ backendOnline: true, aiServiceReachable: true, mode: 'CONFIGURED_MOCK', workerState: 'IDLE', queueDepth: 0 }));
      }
      if (url.endsWith('/get_list_posts')) {
        return Promise.resolve(
          jsonResponse({
            code: '1000',
            data: {
              posts: [
                {
                  post_id: 'ref-practiced',
                  described: 'Practiced Lesson',
                  created: '1700000000',
                  modified: '1700000000',
                  like: '0',
                  comment: '0',
                  is_liked: '0',
                  is_blocked: '0',
                  can_edit: '0',
                  can_comment: '1',
                  left_video: 'http://localhost:3000/v/ref1.mp4',
                  right_video: null,
                  video: [],
                  exercise_id: null,
                  author: { id: 'teacher-1', username: 'Ms. Minh Anh', avatar: '', role: 'GV' },
                },
                {
                  post_id: 'sub-existing',
                  described: 'My first attempt',
                  created: '1700000100',
                  modified: '1700000100',
                  like: '0',
                  comment: '0',
                  is_liked: '0',
                  is_blocked: '0',
                  can_edit: '1',
                  can_comment: '1',
                  left_video: 'http://localhost:3000/v/sub1.mp4',
                  right_video: null,
                  video: [],
                  exercise_id: 'ref-practiced',
                  author: { id: STUDENT_SESSION.id, username: STUDENT_SESSION.username, avatar: '', role: 'HV' },
                },
                {
                  post_id: 'ref-other',
                  described: 'Another Lesson',
                  created: '1700000200',
                  modified: '1700000200',
                  like: '0',
                  comment: '0',
                  is_liked: '0',
                  is_blocked: '0',
                  can_edit: '0',
                  can_comment: '1',
                  left_video: 'http://localhost:3000/v/ref2.mp4',
                  right_video: null,
                  video: [],
                  exercise_id: null,
                  author: { id: 'teacher-1', username: 'Ms. Minh Anh', avatar: '', role: 'GV' },
                },
              ],
              last_id: 'ref-other',
            },
          }),
        );
      }
      if (url.endsWith('/add_post')) {
        addPostCalls += 1;
        return addPostDeferred;
      }
      if (url.includes('/ai-jobs/posts/')) {
        return Promise.resolve(
          jsonResponse({
            id: 'job-repeat-1',
            postId: 'sub-new-2',
            jobType: 'grading',
            status: 'completed',
            stage: 'completed',
            progress: 100,
            score: 88.5,
            summaryComment: 'Great repeat attempt!',
            mistakes: [],
            timeline: [],
          }),
        );
      }
      if (url.endsWith('/get_list_courses') || url.endsWith('/get_list_conversation') || url.endsWith('/get_notification')) {
        return Promise.resolve(jsonResponse({ code: '1000', data: { data: [], badge: '0', numNewMessage: '0' } }));
      }
      if (url.endsWith('/get_list_courses_of_student')) {
        return Promise.resolve(jsonResponse({ code: '1000', data: { total: '0', courses: [] } }));
      }
      return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
    });

    render(
      <MemoryRouter initialEntries={['/']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );

    // 1. Lesson with a known attempt in feed shows Practiced + Practice Again; other lesson retains Submit Practice
    expect(await screen.findByText('Practiced')).toBeInTheDocument();
    const practiceAgainBtn = screen.getByRole('button', { name: /practice again/i });
    expect(screen.getByRole('button', { name: /^↗ submit practice$/i })).toBeInTheDocument();

    // 2. Open SubmitAssignmentModal and double-click submit while request is pending -> only 1 add_post call
    await user.click(practiceAgainBtn);
    const dialog = screen.getByRole('dialog');
    const videoFile = new File(['video-bytes'], 'repeat.mp4', { type: 'video/mp4' });
    await user.upload(within(dialog).getByLabelText(/left view/i), videoFile);

    const submitBtn = within(dialog).getByRole('button', { name: /submit practice/i });
    await user.dblClick(submitBtn);
    expect(addPostCalls).toBe(1);

    // Resolve submission -> ResultPanel appears, and Close dismisses it
    resolveAddPost(jsonResponse({ code: '1000', data: { id: 'sub-new-2' } }));
    expect(await screen.findByText('Great repeat attempt!')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^close$/i }));
    expect(screen.queryByText('Great repeat attempt!')).not.toBeInTheDocument();
  });

  it('Module 15C.3 follow-up: Course Lessons consistently shows Practiced and Practice Again from positive submission evidence', async () => {
    localStorage.setItem('dance-skill-session', JSON.stringify(STUDENT_SESSION));

    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/ai-jobs/health')) {
        return Promise.resolve(jsonResponse({ backendOnline: true, aiServiceReachable: true, mode: 'CONFIGURED_MOCK', workerState: 'IDLE', queueDepth: 0 }));
      }
      if (url.endsWith('/get_list_posts')) {
        const body = init?.body ? (JSON.parse(String(init.body)) as { user_id?: string }) : {};
        if (body.user_id === 'teacher-1') {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              data: {
                posts: [
                  {
                    post_id: 'ref-practiced',
                    described: 'Lesson 1 Practiced',
                    created: '1700000000',
                    modified: '1700000000',
                    like: '0',
                    comment: '0',
                    is_liked: '0',
                    is_blocked: '0',
                    can_edit: '0',
                    can_comment: '1',
                    left_video: 'http://localhost:3000/v/ref1.mp4',
                    right_video: null,
                    video: [],
                    exercise_id: null,
                    author: { id: 'teacher-1', username: 'Ms. Minh Anh', avatar: '', role: 'GV' },
                  },
                  {
                    post_id: 'ref-other',
                    described: 'Lesson 2 Unseen Submission',
                    created: '1700000200',
                    modified: '1700000200',
                    like: '0',
                    comment: '0',
                    is_liked: '0',
                    is_blocked: '0',
                    can_edit: '0',
                    can_comment: '1',
                    left_video: 'http://localhost:3000/v/ref2.mp4',
                    right_video: null,
                    video: [],
                    exercise_id: null,
                    author: { id: 'teacher-1', username: 'Ms. Minh Anh', avatar: '', role: 'GV' },
                  },
                ],
                last_id: 'ref-other',
              },
            }),
          );
        }
        return Promise.resolve(
          jsonResponse({
            code: '1000',
            data: {
              posts: [
                {
                  post_id: 'sub-existing',
                  described: 'My first attempt',
                  created: '1700000100',
                  modified: '1700000100',
                  like: '0',
                  comment: '0',
                  is_liked: '0',
                  is_blocked: '0',
                  can_edit: '1',
                  can_comment: '1',
                  left_video: 'http://localhost:3000/v/sub1.mp4',
                  right_video: null,
                  video: [],
                  exercise_id: 'ref-practiced',
                  author: { id: STUDENT_SESSION.id, username: STUDENT_SESSION.username, avatar: '', role: 'HV' },
                },
              ],
              last_id: 'sub-existing',
            },
          }),
        );
      }
      if (url.endsWith('/get_list_courses') || url.endsWith('/get_list_conversation') || url.endsWith('/get_notification')) {
        return Promise.resolve(jsonResponse({ code: '1000', data: { data: [], badge: '0', numNewMessage: '0' } }));
      }
      if (url.endsWith('/get_list_courses_of_student')) {
        return Promise.resolve(jsonResponse({ code: '1000', data: { total: '1', courses: [{ id: 'teacher-1', name: 'Ms. Minh Anh' }] } }));
      }
      return Promise.resolve(jsonResponse({ code: '1000', data: {} }));
    });

    render(
      <MemoryRouter initialEntries={['/courses/teacher-1']}>
        <LocationProbe />
        <AppContent />
      </MemoryRouter>,
    );

    expect(await screen.findByText('Lesson 1 Practiced')).toBeInTheDocument();
    expect(screen.getByText('Lesson 2 Unseen Submission')).toBeInTheDocument();
    expect(screen.getByText('Practiced')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /practice again/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^↗ submit practice$/i })).toBeInTheDocument();
  });
});
