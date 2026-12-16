import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Navbar } from '../components/Navbar';
import type { AiHealthStatus, Session } from '../types';

const SESSION: Session = {
  id: 'health-user',
  username: 'Health Tester',
  token: 'health-token-123456789012345678901234567890',
  role: 'GV',
};

const BASE_HEALTH: AiHealthStatus = {
  backendOnline: true,
  aiServiceReachable: true,
  mode: 'REAL_CPU',
  workerState: 'IDLE',
  deviceName: 'CPU',
  queueDepth: 0,
  lanUrls: [],
  lastError: null,
  checkedAt: '2026-12-15T00:00:00.000Z',
  status: 'ok',
  gpuAvailable: false,
  queuedJobs: 0,
  runningJobs: 0,
  version: '0.1.0',
};

function response(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function navbar() {
  return (
    <Navbar
      session={SESSION}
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
    />
  );
}

function mockRequests(getHealth: () => AiHealthStatus | Promise<AiHealthStatus>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    if (String(input).endsWith('/ai-jobs/health')) {
      return Promise.resolve(getHealth()).then(response);
    }
    return Promise.resolve(response({ code: '1000', message: 'OK', data: {} }));
  });
}

describe('Navbar Phase 3 health telemetry', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders badges for all five health modes', async () => {
    let current = BASE_HEALTH;
    mockRequests(() => current);
    const cases: Array<[AiHealthStatus['mode'], string, Partial<AiHealthStatus>]> = [
      ['REAL_GPU', 'Real GPU', { gpuAvailable: true, deviceName: 'RTX 4060' }],
      ['REAL_CPU', 'Real CPU', {}],
      ['CONFIGURED_MOCK', 'Mock Mode', { deviceName: 'Deterministic Mock' }],
      ['FALLBACK_MOCK', 'Fallback Mock', { deviceName: 'Fallback Mock' }],
      [
        'UNREACHABLE',
        'Offline',
        { aiServiceReachable: false, workerState: 'OFFLINE', status: 'offline', deviceName: null },
      ],
    ];

    for (const [mode, label, overrides] of cases) {
      current = { ...BASE_HEALTH, mode, ...overrides };
      const view = render(navbar());
      const statusButton = screen.getByRole('button', { name: /system & ai worker status/i });
      await waitFor(() => expect(statusButton).toHaveTextContent(label));
      view.unmount();
    }
  });

  it('shows Local Host: Offline fallback when the health fetch fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      if (String(input).endsWith('/ai-jobs/health')) {
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return Promise.resolve(response({ code: '1000', message: 'OK', data: {} }));
    });

    render(navbar());
    const statusButton = await screen.findByRole('button', { name: /system & ai worker status/i });
    expect(statusButton).toHaveTextContent('Offline');
    fireEvent.click(statusButton);

    const dialog = screen.getByRole('dialog', { name: /system & ai worker status/i });
    expect(within(dialog).getByText('AI Service Status')).toBeInTheDocument();
    const backendLabel = within(dialog).getByText('Backend');
    expect(backendLabel.nextElementSibling).toHaveTextContent('Offline');
    const aiWorkerLabel = within(dialog).getByText('AI Worker');
    expect(aiWorkerLabel.nextElementSibling).toHaveTextContent('Offline');
    const techDetails = within(dialog).getByText('Technical Details').closest('details');
    expect(techDetails).not.toHaveAttribute('open');
  });

  it('pauses health polling while document.hidden is true and resumes when visible', async () => {
    vi.useFakeTimers();
    let hidden = true;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    const fetchSpy = mockRequests(() => BASE_HEALTH);
    const healthCalls = () =>
      fetchSpy.mock.calls.filter(([input]) => String(input).endsWith('/ai-jobs/health'));

    render(navbar());
    expect(healthCalls()).toHaveLength(0);
    act(() => vi.advanceTimersByTime(30_000));
    expect(healthCalls()).toHaveLength(0);

    hidden = false;
    fireEvent(document, new Event('visibilitychange'));
    await act(async () => Promise.resolve());
    expect(healthCalls()).toHaveLength(1);
  });

  it('distinguishes red Local Host: Offline and AI Error pills from calm neutral AI Offline pill', async () => {
    let current: AiHealthStatus = {
      ...BASE_HEALTH,
      backendOnline: true,
      aiServiceReachable: false,
      mode: 'UNREACHABLE',
      workerState: 'OFFLINE',
      status: 'offline',
      deviceName: null,
    };
    mockRequests(() => current);

    // 1) Backend online, AI worker stopped -> neutral gray pill ("AI Offline", NOT red tone-offline)
    const u1 = render(navbar());
    const btn1 = await screen.findByRole('button', { name: /system & ai worker status/i });
    await waitFor(() => expect(btn1).toHaveTextContent('AI Offline'));
    expect(btn1.className).toContain('tone-neutral');
    expect(btn1.className).not.toContain('tone-offline');
    u1.unmount();

    // 2) Backend online, AI worker ERROR -> red alert pill ("AI Error", tone-offline)
    current = {
      ...BASE_HEALTH,
      backendOnline: true,
      aiServiceReachable: true,
      mode: 'REAL_CPU',
      workerState: 'ERROR',
      status: 'degraded',
      lastError: 'Checkpoint missing',
    };
    const u2 = render(navbar());
    const btn2 = await screen.findByRole('button', { name: /system & ai worker status/i });
    await waitFor(() => expect(btn2).toHaveTextContent('AI Error'));
    expect(btn2.className).toContain('tone-offline');
    u2.unmount();

    // 3) Backend unreachable -> red alert pill ("Local Host: Offline", tone-offline)
    current = {
      ...BASE_HEALTH,
      backendOnline: false,
      aiServiceReachable: false,
      mode: 'UNREACHABLE',
      workerState: 'OFFLINE',
      status: 'offline',
    };
    const u3 = render(navbar());
    const btn3 = await screen.findByRole('button', { name: /system & ai worker status/i });
    await waitFor(() => expect(btn3).toHaveTextContent('Local Host: Offline'));
    expect(btn3.className).toContain('tone-offline');
    u3.unmount();
  });

  it('provides an accessible Account menu dropdown with keyboard navigation, Escape close, and outside-click close', async () => {
    mockRequests(() => BASE_HEALTH);
    const onOpenBlockedUsers = vi.fn();
    const onOpenOwnProfile = vi.fn();
    const onLogout = vi.fn();

    for (const role of ['HV', 'ADMIN', 'GV'] as const) {
      const view = render(
        <Navbar
          session={{ ...SESSION, role }}
          activeTab="home"
          searchQuery=""
          activeSearchKeyword=""
          searching={false}
          onSelectTab={vi.fn()}
          onSearchQueryChange={vi.fn()}
          onSearchSubmit={vi.fn()}
          onClearSearch={vi.fn()}
          onOpenBlockedUsers={onOpenBlockedUsers}
          onOpenOwnProfile={onOpenOwnProfile}
          onLogout={onLogout}
        />,
      );
      // Standalone Blocked and Log Out buttons must not appear in top bar when menu is closed
      expect(screen.queryByRole('button', { name: /^blocked$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /log out/i })).not.toBeInTheDocument();

      const trigger = screen.getByRole('button', { name: /account menu/i });
      expect(trigger).toHaveAttribute('aria-expanded', 'false');

      if (role !== 'GV') {
        fireEvent.click(trigger);
        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        expect(
          screen.getByText(role === 'ADMIN' ? 'System Admin' : 'Student Account'),
        ).toBeInTheDocument();
        fireEvent.mouseDown(document.body);
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
        view.unmount();
      }
    }

    // Keyboard ArrowDown on trigger opens menu, ArrowDown/ArrowUp cycles items, Escape closes & restores focus
    const trigger = screen.getByRole('button', { name: /account menu/i });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu', { name: /account menu/i });
    const items = within(menu).getAllByRole('menuitem');
    await waitFor(() => expect(document.activeElement).toBe(items[0]));

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[2]);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);

    // Click actions invoke callbacks and close menu
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /profile & password/i }));
    expect(onOpenOwnProfile).toHaveBeenCalledTimes(1);

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /blocked users/i }));
    expect(onOpenBlockedUsers).toHaveBeenCalledTimes(1);

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /log out/i }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
