import { render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { AdminPanel } from '../components/AdminPanel';
import type { Session } from '../types';

const SESSION_KEY = 'dance-skill-session';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeSession(role: Session['role'], overrides: Partial<Session> = {}): Session {
  return {
    id: `${role.toLowerCase()}-user-1`,
    username: `Demo ${role}`,
    token: `tok-${role.toLowerCase()}-123456789012345678901234567890`,
    role,
    ...overrides,
  };
}

function mockDashboardFetch(options: {
  hydratedRole?: Session['role'];
  failUserInfo?: boolean;
  adminEndpointsForbidden?: boolean;
}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();

    if (url.endsWith('/ai-jobs/health')) {
      return Promise.resolve(jsonResponse({ status: 'ok', mode: 'mock' }));
    }
    if (url.endsWith('/get_user_info')) {
      if (options.failUserInfo) {
        return Promise.reject(new Error('Temporary network error'));
      }
      return Promise.resolve(
        jsonResponse({
          code: '1000',
          message: 'OK',
          data: {
            id: 'hv-user-1',
            username: 'Hydrated User',
            role: options.hydratedRole ?? 'HV',
            avatar: '',
          },
        }),
      );
    }
    if (url.endsWith('/get_list_posts')) {
      return Promise.resolve(
        jsonResponse({ code: '1000', message: 'OK', data: { posts: [], last_id: '' } }),
      );
    }
    if (url.endsWith('/get_list_courses') || url.endsWith('/get_list_courses_of_student')) {
      return Promise.resolve(
        jsonResponse({ code: '1000', message: 'OK', data: { courses: [], total: '0' } }),
      );
    }
    if (url.endsWith('/get_requested_enrollment') || url.endsWith('/get_list_students')) {
      return Promise.resolve(
        jsonResponse({ code: '1000', message: 'OK', data: { data: [], students: [], total: '0' } }),
      );
    }
    if (url.endsWith('/get_list_conversation')) {
      return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: [] }));
    }
    if (url.endsWith('/get_notification')) {
      return Promise.resolve(
        jsonResponse({
          code: '1000',
          message: 'OK',
          data: { data: [], badge: '0', lastUpdate: new Date().toISOString() },
        }),
      );
    }
    if (url.endsWith('/get_push_settings')) {
      return Promise.resolve(
        jsonResponse({ code: '1000', message: 'OK', data: { sound_on: '1', notification_on: '1' } }),
      );
    }
    if (url.endsWith('/users') && method === 'GET') {
      if (options.adminEndpointsForbidden) {
        return Promise.resolve(jsonResponse({ code: '1009', message: 'Not access' }, 403));
      }
      return Promise.resolve(
        jsonResponse({
          code: '1000',
          message: 'OK',
          data: [
            {
              id: 'secret-u-1',
              phonenumber: '0900000001',
              username: 'Sensitive User Record',
              avatar: null,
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
    if (url.endsWith('/get_list_reports')) {
      if (options.adminEndpointsForbidden) {
        return Promise.resolve(jsonResponse({ code: '1009', message: 'Not access' }, 403));
      }
      return Promise.resolve(
        jsonResponse({
          code: '1000',
          message: 'OK',
          data: [
            {
              id: 'rep-secret-1',
              postId: 'post-1',
              subject: 'Confidential Report',
              details: 'Moderation details',
              createdAt: new Date().toISOString(),
              reporter: { id: 'u2', username: 'Reporter', phonenumber: '0900000002' },
              post: { id: 'post-1', described: 'Flagged post', authorName: 'Author', isLocked: false },
            },
          ],
        }),
      );
    }

    return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
  });
}

describe('Phase 1 Frontend RBAC & Tampered-Session Security Tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('shows the consolidated Admin navigation item only for ADMIN', async () => {
    for (const role of ['HV', 'GV'] as const) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(makeSession(role)));
      mockDashboardFetch({ hydratedRole: role });

      const { unmount } = render(<App />);

      await waitFor(() => {
        expect(screen.getByRole('button', { name: /news feed/i })).toBeInTheDocument();
      });

      const mainNav = screen.getByRole('navigation', { name: /main navigation/i });
      expect(within(mainNav).queryByRole('button', { name: /^admin$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^admin$/i })).not.toBeInTheDocument();
      unmount();
      vi.restoreAllMocks();
    }

    // ADMIN sees one destination in the consolidated navigation rail
    localStorage.setItem(SESSION_KEY, JSON.stringify(makeSession('ADMIN')));
    mockDashboardFetch({ hydratedRole: 'ADMIN' });

    render(<App />);

    await waitFor(() => {
      const mainNav = screen.getByRole('navigation', { name: /main navigation/i });
      const admin = within(mainNav).getByRole('button', { name: /^admin$/i });
      expect(screen.getAllByRole('button', { name: /^admin$/i })).toEqual([admin]);
    });
    expect(screen.queryByText(/enrolled students/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /manage my course/i })).not.toBeInTheDocument();
  });

  it('blocks direct navigation to /admin for HV and GV and never renders AdminPanel', async () => {
    for (const role of ['HV', 'GV'] as const) {
      window.history.replaceState(null, '', '/admin');
      localStorage.setItem(SESSION_KEY, JSON.stringify(makeSession(role)));
      const fetchSpy = mockDashboardFetch({ hydratedRole: role });

      const { unmount } = render(<App />);

      await waitFor(() => {
        expect(window.location.pathname).toBe('/');
      });

      expect(screen.queryByText(/admin management dashboard/i)).not.toBeInTheDocument();
      const mainNav = screen.getByRole('navigation', { name: /main navigation/i });
      expect(within(mainNav).queryByRole('button', { name: /^admin$/i })).not.toBeInTheDocument();
      expect(
        fetchSpy.mock.calls.some(([url]) => String(url).endsWith('/users')),
      ).toBe(false);
      expect(
        fetchSpy.mock.calls.some(([url]) => String(url).endsWith('/get_list_reports')),
      ).toBe(false);

      unmount();
      vi.restoreAllMocks();
    }
  });

  it('neutralizes tampered localStorage role=ADMIN for an HV user via backend 403/1009 and role hydration without exposing admin data', async () => {
    // 1) Direct AdminPanel probe with a tampered HV session when backend enforces HTTP 403 / code 1009
    const tamperedHvSession = makeSession('ADMIN', {
      id: 'hv-user-1',
      username: 'Tampered HV',
      token: 'hv-real-token-12345678901234567890123456',
    });
    mockDashboardFetch({ adminEndpointsForbidden: true });

    const { unmount } = render(
      <AdminPanel session={tamperedHvSession} onDataChanged={vi.fn()} />,
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/not access/i);
    });
    expect(screen.queryByText(/sensitive user record/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/confidential report/i)).not.toBeInTheDocument();
    unmount();
    vi.restoreAllMocks();

    // 2) Full App boot on /admin with tampered localStorage { role: 'ADMIN' } for a real HV user:
    //    backend get_user_info returns role='HV' AND /users + /get_list_reports return 403/1009.
    window.history.replaceState(null, '', '/admin');
    localStorage.setItem(SESSION_KEY, JSON.stringify(tamperedHvSession));
    mockDashboardFetch({ hydratedRole: 'HV', adminEndpointsForbidden: true });

    render(<App />);

    await waitFor(() => {
      const stored = JSON.parse(localStorage.getItem(SESSION_KEY) || '{}') as Session;
      expect(stored.role).toBe('HV');
      expect(window.location.pathname).toBe('/');
    });

    const mainNav = screen.getByRole('navigation', { name: /main navigation/i });
    expect(within(mainNav).queryByRole('button', { name: /^admin$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^admin$/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/sensitive user record/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/confidential report/i)).not.toBeInTheDocument();
  });
});
