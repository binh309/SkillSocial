import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BlockedUsersModal } from '../components/BlockedUsersModal';
import { DualVideoPlayer } from '../components/DualVideoPlayer';
import { EditPostModal } from '../components/EditPostModal';
import { JobProgress } from '../components/JobProgress';
import { Navbar } from '../components/Navbar';
import { ReportModal } from '../components/ReportModal';
import { ResultPanel } from '../components/ResultPanel';
import type { AiJobStatus, PostItem, Session } from '../types';
import { MAX_VIDEO_BYTES, VALIDATION_MESSAGES } from '../utils/validation';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const SESSION_GV: Session = {
  id: 'gv-1',
  username: 'Demo Teacher',
  token: 'tok-gv-123456789012345678901234567890123456',
  role: 'GV',
};

const SAMPLE_POST: PostItem = {
  post_id: 'post-1',
  described: 'Sample dual-angle routine',
  video: [
    { url: 'http://localhost:3000/v/left.mp4', thumb: '', side: 'left' },
    { url: 'http://localhost:3000/v/right.mp4', thumb: '', side: 'right' },
  ],
  left_video: 'http://localhost:3000/v/left.mp4',
  right_video: 'http://localhost:3000/v/right.mp4',
  created: String(Math.floor(Date.now() / 1000)),
  comment: '0',
  like: '0',
  is_liked: '0',
  author: { id: 'gv-1', username: 'Demo Teacher', avatar: '', role: 'GV' },
  exercise_id: '',
};

describe('Component Suite — Navbar, DualVideoPlayer, Modals, JobProgress & ResultPanel', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  // ── Navbar: AI Health, Notifications Bell, 4 Sound Modes + Recorded Voice, Search History ──
  describe('Navbar', () => {
    function setupNavbarFetch(healthPayload: Record<string, unknown>) {
      return vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/ai-jobs/health')) {
          return Promise.resolve(jsonResponse(healthPayload));
        }
        if (url.endsWith('/get_push_settings')) {
          return Promise.resolve(
            jsonResponse({ code: '1000', message: 'OK', data: { soundOn: '1', notificationOn: '1' } }),
          );
        }
        if (url.endsWith('/get_notification')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: {
                badge: '2',
                lastUpdate: new Date().toISOString(),
                data: [
                  {
                    type: 'like',
                    objectId: 'p1',
                    title: 'Demo Student liked your post',
                    notificationId: 'n1',
                    created: new Date().toISOString(),
                    avatar: '',
                    group: '1',
                    read: '0',
                  },
                  {
                    type: 'login_alert',
                    objectId: 'u1',
                    title: 'Account signed in from another device',
                    notificationId: 'n2',
                    created: new Date().toISOString(),
                    avatar: '',
                    group: '0',
                    read: '0',
                  },
                  {
                    type: 'comment',
                    objectId: 'p1',
                    title: 'Comment notification',
                    notificationId: 'n3',
                    created: new Date().toISOString(),
                    avatar: '',
                    group: '1',
                    read: '1',
                  },
                  {
                    type: 'course_accept',
                    objectId: 'c1',
                    title: 'Course enrollment notification',
                    notificationId: 'n4',
                    created: new Date().toISOString(),
                    avatar: '',
                    group: '1',
                    read: '1',
                  },
                  {
                    type: 'message',
                    objectId: 'm1',
                    title: 'Message notification',
                    notificationId: 'n5',
                    created: new Date().toISOString(),
                    avatar: '',
                    group: '1',
                    read: '1',
                  },
                  {
                    type: 'other',
                    objectId: 'o1',
                    title: 'General activity',
                    notificationId: 'n6',
                    created: new Date().toISOString(),
                    avatar: '',
                    group: '1',
                    read: '1',
                  },
                ],
              },
            }),
          );
        }
        if (url.endsWith('/set_read_notification')) {
          return Promise.resolve(
            jsonResponse({ code: '1000', message: 'OK', data: { badge: '1', lastUpdate: '' } }),
          );
        }
        if (url.endsWith('/get_saved_search')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: [
                { id: 's1', keyword: 'swan lake', user_id: 'gv-1', duration_min: '0', duration_max: '0', created: '' },
                { id: 's2', keyword: 'arm wave', user_id: 'gv-1', duration_min: '0', duration_max: '0', created: '' },
              ],
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });
    }

    it('renders Real GPU / Real CPU / Degraded / Offline health badges and navigates tabs', async () => {
      const user = userEvent.setup();
      const onSelectTab = vi.fn();
      setupNavbarFetch({ status: 'ok', mode: 'real', gpuAvailable: true, queuedJobs: 0, runningJobs: 1, version: '0.1.0' });

      const { unmount } = render(
        <Navbar
          session={SESSION_GV}
          activeTab="home"
          unreadMessages={3}
          searchQuery=""
          activeSearchKeyword=""
          searching={false}
          onSelectTab={onSelectTab}
          onSearchQueryChange={vi.fn()}
          onSearchSubmit={vi.fn()}
          onClearSearch={vi.fn()}
          onOpenBlockedUsers={vi.fn()}
          onOpenOwnProfile={vi.fn()}
          onLogout={vi.fn()}
        />,
      );

      expect(await screen.findByText('Real GPU')).toBeInTheDocument();
      const drawer = screen.getByRole('button', { name: 'Open navigation' });
      await user.click(drawer);
      expect(drawer).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('button', { name: 'SkillSocial Home' })).toHaveFocus();
      await user.keyboard('{Escape}');
      expect(drawer).toHaveAttribute('aria-expanded', 'false');
      expect(drawer).toHaveFocus();
      await user.click(drawer);
      await user.click(screen.getByRole('button', { name: /courses/i }));
      expect(drawer).toHaveAttribute('aria-expanded', 'false');
      await user.click(screen.getByRole('button', { name: /messages/i }));
      // Non-ADMIN (GV) must NOT see the Admin tab
      expect(screen.queryByRole('button', { name: /^admin$/i })).not.toBeInTheDocument();
      expect(onSelectTab).toHaveBeenCalledWith('courses');
      expect(onSelectTab).toHaveBeenCalledWith('messages');
      unmount();

      // ADMIN session DOES see and navigate to Admin tab
      const { unmount: uAdminNav } = render(
        <Navbar
          session={{ ...SESSION_GV, role: 'ADMIN', username: 'System Admin' }}
          activeTab="admin"
          searchQuery=""
          activeSearchKeyword=""
          searching={false}
          onSelectTab={onSelectTab}
          onSearchQueryChange={vi.fn()}
          onSearchSubmit={vi.fn()}
          onClearSearch={vi.fn()}
          onOpenBlockedUsers={vi.fn()}
          onOpenOwnProfile={vi.fn()}
          onLogout={vi.fn()}
        />,
      );
      await user.click(screen.getByRole('button', { name: /^admin$/i }));
      expect(onSelectTab).toHaveBeenCalledWith('admin');
      uAdminNav();

      // Real CPU + Degraded
      vi.restoreAllMocks();
      setupNavbarFetch({ status: 'ok', mode: 'real', gpuAvailable: false });
      const { unmount: u2 } = render(
        <Navbar
          session={SESSION_GV}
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
      expect(await screen.findByText('Real CPU')).toBeInTheDocument();
      u2();

      vi.restoreAllMocks();
      setupNavbarFetch({ status: 'degraded', mode: 'real', gpuAvailable: false });
      const { unmount: u3 } = render(
        <Navbar
          session={SESSION_GV}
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
      expect(await screen.findByText('AI Error')).toBeInTheDocument();
      u3();
    });

    it('renders truthful Phase 3 health modes (Mock Mode, Fallback Mock, Real GPU, Offline), LAN popover, and pauses polling when document.hidden', async () => {
      const user = userEvent.setup();

      // 1) CONFIGURED_MOCK -> strictly "Mock Mode" (never "Real GPU") + LAN popover
      setupNavbarFetch({
        backendOnline: true,
        aiServiceReachable: true,
        mode: 'CONFIGURED_MOCK',
        workerState: 'BUSY',
        deviceName: 'Deterministic Mock',
        queueDepth: 2,
        lanUrls: ['http://192.168.1.42:5173', 'http://10.0.0.15:5173'],
        lastError: null,
        checkedAt: new Date().toISOString(),
        status: 'ok',
        gpuAvailable: false,
        queuedJobs: 2,
        runningJobs: 1,
        version: '0.1.0',
      });

      const { unmount: uMock } = render(
        <Navbar
          session={SESSION_GV}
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

      const pillBtn = await screen.findByRole('button', { name: /system & ai worker status/i });
      expect(pillBtn).toHaveTextContent('Mock Mode');
      expect(pillBtn).not.toHaveTextContent('Real GPU');

      await user.click(pillBtn);
      const dialog = screen.getByRole('dialog', { name: /system & ai worker status/i });
      expect(within(dialog).getByText('Online')).toBeInTheDocument();
      expect(within(dialog).getByText('Busy')).toBeInTheDocument();
      expect(within(dialog).getByText('Deterministic Mock')).toBeInTheDocument();
      expect(within(dialog).getByText('http://192.168.1.42:5173')).toBeInTheDocument();
      expect(within(dialog).getByText('http://10.0.0.15:5173')).toBeInTheDocument();

      await user.click(within(dialog).getByRole('button', { name: /refresh/i }));
      fireEvent.mouseDown(document.body);
      expect(
        screen.queryByRole('dialog', { name: /system & ai worker status/i }),
      ).not.toBeInTheDocument();
      uMock();

      // 2) FALLBACK_MOCK + lastError + empty lanUrls + Escape dismissal
      vi.restoreAllMocks();
      setupNavbarFetch({
        backendOnline: true,
        aiServiceReachable: true,
        mode: 'FALLBACK_MOCK',
        workerState: 'ERROR',
        deviceName: 'Fallback Mock',
        queueDepth: 0,
        lanUrls: [],
        lastError: 'AI worker reported degraded state',
        checkedAt: new Date().toISOString(),
        status: 'degraded',
      });

      const { unmount: uFallback } = render(
        <Navbar
          session={SESSION_GV}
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

      expect(await screen.findByText('Fallback Mock')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /system & ai worker status/i }));
      expect(screen.getByText('AI worker reported degraded state')).toBeInTheDocument();
      expect(screen.getByText(/no external lan ipv4 address detected/i)).toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(
        screen.queryByRole('dialog', { name: /system & ai worker status/i }),
      ).not.toBeInTheDocument();
      uFallback();

      // 3) Polling pauses when document.hidden === true and resumes on visibilitychange
      vi.restoreAllMocks();
      let hiddenState = true;
      const hiddenSpy = vi
        .spyOn(document, 'hidden', 'get')
        .mockImplementation(() => hiddenState);
      const fetchSpy = setupNavbarFetch({
        backendOnline: true,
        aiServiceReachable: false,
        mode: 'UNREACHABLE',
        workerState: 'OFFLINE',
        deviceName: null,
        queueDepth: 0,
        lanUrls: [],
        lastError: 'AI worker unreachable (connection refused)',
        checkedAt: new Date().toISOString(),
      });

      const { unmount: uHidden } = render(
        <Navbar
          session={SESSION_GV}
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

      expect(
        fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/ai-jobs/health')),
      ).toHaveLength(0);

      hiddenState = false;
      fireEvent(document, new Event('visibilitychange'));
      await waitFor(() => {
        expect(
          fetchSpy.mock.calls.filter(([url]) => String(url).endsWith('/ai-jobs/health')).length,
        ).toBeGreaterThanOrEqual(1);
      });
      expect(await screen.findByText('AI Offline')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /system & ai worker status/i }));
      expect(screen.getByText('Unavailable')).toBeInTheDocument();
      hiddenSpy.mockRestore();
      uHidden();
    });

    it('handles Notifications Bell, mark-read, all 4 sound modes, Test Sound, and Recorded Voice (MediaRecorder + mic denial)', async () => {
      const user = userEvent.setup();
      setupNavbarFetch({ status: 'ok', mode: 'mock', gpuAvailable: false });

      // Mock speechSynthesis and AudioContext
      const speakSpy = vi.fn();
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: { cancel: vi.fn(), speak: speakSpy },
      });
      (globalThis as unknown as { SpeechSynthesisUtterance?: unknown }).SpeechSynthesisUtterance =
        class {
          text: string;
          lang = '';
          rate = 1;
          constructor(text: string) {
            this.text = text;
          }
        };

      const audioPlaySpy = vi.fn().mockResolvedValue(undefined);
      (globalThis as unknown as { Audio?: unknown }).Audio = class {
        play = audioPlaySpy;
      };

      render(
        <Navbar
          session={SESSION_GV}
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

      // Open Notifications dropdown
      const bellBtn = screen.getByRole('button', { name: /notifications/i });
      await waitFor(() => expect(within(bellBtn).getByText('2')).toBeInTheDocument());
      await user.click(bellBtn);

      expect(await screen.findByText('Demo Student liked your post')).toBeInTheDocument();
      expect(screen.getByText('Login Alert')).toBeInTheDocument();

      // Mark unread notification as read
      await user.click(screen.getByText('Demo Student liked your post'));
      await waitFor(() => expect(within(bellBtn).getByText('1')).toBeInTheDocument());

      // Sound modes: Muted -> Voice Alert -> Recorded Voice (before recording)
      await user.click(screen.getByRole('button', { name: /muted \(off\)/i }));
      await user.click(screen.getByRole('button', { name: /test sound/i }));
      expect(screen.getByText(/sound alerts are muted/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /^voice alert$/i }));
      await user.click(screen.getByRole('button', { name: /test sound/i }));
      expect(speakSpy).toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: /^recorded voice$/i }));
      await user.click(screen.getByRole('button', { name: /test sound/i }));
      expect(screen.getByText(/no custom voice clip recorded yet/i)).toBeInTheDocument();

      // Mic denied fallback
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: vi.fn().mockRejectedValue(new Error('Permission denied')) },
      });
      (globalThis as unknown as { MediaRecorder?: unknown }).MediaRecorder = class {
        state = 'inactive';
        mimeType = 'audio/webm';
        ondataavailable: ((e: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.onstop?.();
        }
      };

      await user.click(screen.getByRole('button', { name: /record voice/i }));
      expect(await screen.findByText(/microphone permission denied/i)).toBeInTheDocument();

      // Successful 3s voice recording -> saves base64 to localStorage & plays on Test Sound
      const stopTrack = vi.fn();
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] }),
        },
      });
      (globalThis as unknown as { MediaRecorder?: unknown }).MediaRecorder = class {
        state = 'inactive';
        mimeType = 'audio/webm';
        ondataavailable: ((e: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        start() {
          this.state = 'recording';
          this.ondataavailable?.({ data: new Blob(['audio-bytes'], { type: 'audio/webm' }) });
          setTimeout(() => this.stop(), 10);
        }
        stop() {
          if (this.state === 'inactive') return;
          this.state = 'inactive';
          this.onstop?.();
        }
      };

      await user.click(screen.getByRole('button', { name: /record voice/i }));
      expect(await screen.findByText(/saved custom 3s voice clip/i)).toBeInTheDocument();
      expect(localStorage.getItem(`skill-social-voice-alert:${SESSION_GV.id}`)).toContain('data:');
      expect(stopTrack).toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: /test sound/i }));
      expect(audioPlaySpy).toHaveBeenCalled();
    });

    it('renders Search History dropdown on focus with re-search, single delete, and Clear all', async () => {
      const user = userEvent.setup();
      const onSearchQueryChange = vi.fn();
      const onSearchSubmit = vi.fn();
      const onClearSearch = vi.fn();
      const fetchSpy = setupNavbarFetch({ status: 'ok', mode: 'mock', gpuAvailable: false });

      render(
        <Navbar
          session={SESSION_GV}
          activeTab="home"
          searchQuery="swan"
          activeSearchKeyword="swan"
          searching={false}
          onSelectTab={vi.fn()}
          onSearchQueryChange={onSearchQueryChange}
          onSearchSubmit={onSearchSubmit}
          onClearSearch={onClearSearch}
          onOpenBlockedUsers={vi.fn()}
          onOpenOwnProfile={vi.fn()}
          onLogout={vi.fn()}
        />,
      );

      const searchInput = screen.getByLabelText(/search lessons/i);
      await user.click(searchInput);

      expect(await screen.findByText('swan lake')).toBeInTheDocument();
      expect(screen.getByText('arm wave')).toBeInTheDocument();

      // Delete individual item
      await user.click(screen.getByRole('button', { name: /remove "arm wave"/i }));
      await waitFor(() => expect(screen.queryByText('arm wave')).not.toBeInTheDocument());

      // Click saved search item -> triggers search
      await user.click(screen.getByText('swan lake'));
      expect(onSearchQueryChange).toHaveBeenCalledWith('swan lake');
      expect(onSearchSubmit).toHaveBeenCalledWith('swan lake');

      // Refocus and click Clear all
      await user.click(searchInput);
      const clearAll = await screen.findByRole('button', { name: /clear all/i });
      await user.click(clearAll);
      expect(
        fetchSpy.mock.calls.some(([u]) => String(u).endsWith('/del_saved_search')),
      ).toBe(true);

      // Click inline clear search button
      await user.click(screen.getByRole('button', { name: /^clear search$/i }));
      expect(onClearSearch).toHaveBeenCalled();
    });
  });

  // ── DualVideoPlayer: 0-video, 1-video (L/R), and synced 2-video controls ──
  describe('DualVideoPlayer', () => {
    it('renders empty state, single Left/Right view, and synchronized dual Left+Right controls', async () => {
      const user = userEvent.setup();

      // 0 videos
      const { unmount: u0 } = render(
        <DualVideoPlayer post={{ ...SAMPLE_POST, video: [], left_video: null, right_video: null }} />,
      );
      expect(screen.getByText(/video preview unavailable/i)).toBeInTheDocument();
      u0();

      // Single Left View & Right View
      const { unmount: u1 } = render(
        <DualVideoPlayer post={{ ...SAMPLE_POST, right_video: null, video: [SAMPLE_POST.video[0]] }} />,
      );
      expect(screen.getByText('Left View')).toBeInTheDocument();
      fireEvent.error(document.querySelector('video')!);
      expect(screen.getByText(/video preview unavailable/i)).toBeInTheDocument();
      u1();

      const { unmount: u2 } = render(
        <DualVideoPlayer post={{ ...SAMPLE_POST, left_video: null, video: [SAMPLE_POST.video[1]] }} />,
      );
      expect(screen.getByText('Right View')).toBeInTheDocument();
      u2();

      // Dual Left + Right synced playback
      render(<DualVideoPlayer post={SAMPLE_POST} />);
      expect(screen.getByText('Left View')).toBeInTheDocument();
      expect(screen.getByText('Right View')).toBeInTheDocument();

      const videos = document.querySelectorAll('video');
      expect(videos).toHaveLength(2);
      Object.defineProperty(videos[0], 'duration', { configurable: true, value: 12 });
      Object.defineProperty(videos[1], 'duration', { configurable: true, value: 12 });

      fireEvent.loadedMetadata(videos[0]);
      fireEvent.loadedMetadata(videos[1]);
      expect(screen.getByText('0:00 / 0:12')).toBeInTheDocument();

      // Play & Pause lockstep
      await user.click(screen.getByRole('button', { name: /play both videos/i }));
      expect(screen.getByRole('button', { name: /pause both videos/i })).toBeInTheDocument();

      // Drift correction (> 0.12s resyncs right video to left)
      videos[0].currentTime = 4.0;
      videos[1].currentTime = 3.2;
      fireEvent.timeUpdate(videos[0]);
      expect(videos[1].currentTime).toBeCloseTo(4.0, 1);

      // Seek scrubber syncs both
      const scrubber = screen.getByLabelText(/seek both camera angles/i);
      fireEvent.change(scrubber, { target: { value: '6' } });
      expect(videos[0].currentTime).toBe(6);
      expect(videos[1].currentTime).toBe(6);

      // Playback rate 0.5x & 1.0x
      await user.click(screen.getByRole('button', { name: '0.5x' }));
      expect(videos[0].playbackRate).toBe(0.5);
      expect(videos[1].playbackRate).toBe(0.5);
      await user.click(screen.getByRole('button', { name: '1.0x' }));
      expect(videos[0].playbackRate).toBe(1);

      // Mute & Volume sync
      await user.click(screen.getByRole('button', { name: /mute audio/i }));
      expect(videos[0].muted).toBe(true);
      expect(videos[1].muted).toBe(true);

      const volumeSlider = screen.getByLabelText(/synchronized volume/i);
      fireEvent.change(volumeSlider, { target: { value: '0.5' } });
      expect(videos[0].volume).toBe(0.5);
      expect(videos[1].muted).toBe(false);

      // Pause & Ended
      await user.click(screen.getByRole('button', { name: /pause both videos/i }));
      Object.defineProperty(videos[0], 'ended', { configurable: true, value: true });
      Object.defineProperty(videos[1], 'ended', { configurable: true, value: true });
      fireEvent.ended(videos[0]);

      // A broken angle is replaced without hiding the persistent control row.
      fireEvent.error(videos[1]);
      expect(screen.getByText(/video preview unavailable/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/synchronized dual-angle playback controls/i)).toBeInTheDocument();
    });
  });

  // ── EditPostModal, ReportModal, BlockedUsersModal ──
  describe('EditPostModal, ReportModal & BlockedUsersModal', () => {
    it('EditPostModal supports emoticon insert, remove angle, validation errors, offline check, and save', async () => {
      const user = userEvent.setup();
      const onSaved = vi.fn();
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        jsonResponse({ code: '1000', message: 'OK', data: { id: 'post-1' } }),
      );

      render(
        <EditPostModal session={SESSION_GV} post={SAMPLE_POST} onClose={vi.fn()} onSaved={onSaved} />,
      );

      // Insert emoticon
      await user.click(screen.getByRole('button', { name: ':)' }));
      expect(screen.getByLabelText(/description/i)).toHaveValue('Sample dual-angle routine :) ');

      // Oversized video blocked
      const bigFile = new File(['x'], 'huge.mp4', { type: 'video/mp4' });
      Object.defineProperty(bigFile, 'size', { value: MAX_VIDEO_BYTES + 1 });
      const fileInputs = document.querySelectorAll('input[type="file"]');
      fireEvent.change(fileInputs[0], { target: { files: [bigFile] } });
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.VIDEO_TOO_LARGE);

      // Clear big file, select remove Left view (keep Right), test offline first
      fireEvent.change(fileInputs[0], { target: { files: [] } });
      fireEvent.change(screen.getByLabelText(/remove an existing angle/i), { target: { value: 'L' } });

      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);

      // Back online -> save succeeds with videoChanged=true
      onlineSpy.mockReturnValue(true);
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      await waitFor(() => expect(onSaved).toHaveBeenCalledWith('post-1', true));
    });

    it('ReportModal validates empty details, checks offline, and submits report_post cleanly', async () => {
      const user = userEvent.setup();
      const onReported = vi.fn();
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        jsonResponse({ code: '1000', message: 'OK', data: {} }),
      );

      render(
        <ReportModal session={SESSION_GV} post={SAMPLE_POST} onClose={vi.fn()} onReported={onReported} />,
      );

      await user.click(screen.getByRole('button', { name: /submit report/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(/provide brief details/i);

      await user.type(screen.getByLabelText(/details/i), 'Off-topic clip');
      const onlineSpy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      await user.click(screen.getByRole('button', { name: /submit report/i }));
      expect(screen.getByRole('alert')).toHaveTextContent(VALIDATION_MESSAGES.OFFLINE);

      onlineSpy.mockReturnValue(true);
      await user.click(screen.getByRole('button', { name: /submit report/i }));
      await waitFor(() => expect(onReported).toHaveBeenCalledTimes(1));
    });

    it('BlockedUsersModal loads list, unblocks a user, and renders empty state', async () => {
      const user = userEvent.setup();
      const onChanged = vi.fn();
      vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
        const url = String(input);
        if (url.endsWith('/get_list_blocks')) {
          return Promise.resolve(
            jsonResponse({
              code: '1000',
              message: 'OK',
              data: { total: '1', users: [{ id: 'u-bad', name: 'Blocked Person', avatar: '' }] },
            }),
          );
        }
        return Promise.resolve(jsonResponse({ code: '1000', message: 'OK', data: {} }));
      });

      render(
        <BlockedUsersModal session={SESSION_GV} onClose={vi.fn()} onChanged={onChanged} />,
      );

      expect(await screen.findByText('Blocked Person')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /^unblock$/i }));
      await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
      expect(screen.getByText(/haven't blocked anyone yet/i)).toBeInTheDocument();
    });
  });

  // ── JobProgress & ResultPanel ──
  describe('JobProgress & ResultPanel', () => {
    const COMPLETED_JOB: AiJobStatus = {
      id: 'job-1',
      externalJobId: 'ext-1',
      jobType: 'grading',
      status: 'completed',
      stage: 'completed',
      progress: 100,
      score: 91.5,
      summaryComment: 'Great timing and arm height.',
      mistakes: [
        { code: 'KNEE', joint: 'right_knee', severity: 'high', message: 'Bend right knee more' },
      ],
      timeline: [{ timeMs: 1000, score: 92, worstJoint: 'right_knee' }],
      error: null,
      hasReportHtml: true,
      hasReportZip: true,
    };

    it('renders JobProgress stages and ResultPanel completed/failed/report actions', async () => {
      const user = userEvent.setup();
      const onRetry = vi.fn();
      const onDismiss = vi.fn();

      const { unmount: uProg } = render(<JobProgress job={null} />);
      expect(screen.getByText(/initializing ai job/i)).toBeInTheDocument();
      uProg();

      const { unmount: uProg2 } = render(
        <JobProgress job={{ ...COMPLETED_JOB, status: 'processing', stage: 'pose3d', progress: 55 }} />,
      );
      expect(screen.getByText(/lifting 3d skeleton/i)).toBeInTheDocument();
      expect(screen.getByText('55%')).toBeInTheDocument();
      uProg2();

      // Failed job
      const { unmount: uFail } = render(
        <ResultPanel
          session={SESSION_GV}
          job={{ ...COMPLETED_JOB, status: 'failed', error: { message: 'No person detected' } }}
          onRetry={onRetry}
          onDismiss={onDismiss}
        />,
      );
      expect(screen.getByText('No person detected')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /retry analysis/i }));
      await user.click(screen.getByRole('button', { name: /dismiss/i }));
      expect(onRetry).toHaveBeenCalledTimes(1);
      expect(onDismiss).toHaveBeenCalledTimes(1);
      uFail();

      // Completed job + HTML/ZIP report download
      const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
      const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
      const fetchSpy = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(() =>
          Promise.resolve(new Response('<html><body>Report</body></html>', { status: 200 })),
        );

      render(
        <ResultPanel
          session={SESSION_GV}
          job={COMPLETED_JOB}
          onRetry={onRetry}
          onDismiss={onDismiss}
        />,
      );

      expect(screen.getByText('91.5')).toBeInTheDocument();
      expect(screen.getByText(/bend right knee more/i)).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /open visual report/i }));
      await waitFor(() => expect(openSpy).toHaveBeenCalled());

      await user.click(screen.getByRole('button', { name: /download zip/i }));
      await waitFor(() => expect(createUrlSpy).toHaveBeenCalledTimes(2));

      // Report error state
      fetchSpy.mockImplementationOnce(() => Promise.resolve(new Response('err', { status: 500 })));
      await act(async () => {
        await user.click(screen.getByRole('button', { name: /open visual report/i }));
      });
      expect(await screen.findByText(/report is unavailable/i)).toBeInTheDocument();

      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 409 }));
      await user.click(screen.getByRole('button', { name: /open visual report/i }));
      expect(await screen.findByText(/report is not ready yet/i)).toBeInTheDocument();

      fetchSpy.mockResolvedValueOnce(new Response(null, { status: 403 }));
      await user.click(screen.getByRole('button', { name: /open visual report/i }));
      expect(await screen.findByText(/do not have access to this report/i)).toBeInTheDocument();
    });
  });
});
