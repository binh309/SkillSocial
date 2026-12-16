import { FormEvent, KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  deleteSavedSearch,
  fetchAiHealth,
  getNotifications,
  getPushSettings,
  getSavedSearches,
  markNotificationRead,
  setPushSettings,
} from '../api';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { UserAvatar } from './UserAvatar';
import type {
  AiHealthStatus,
  NotificationItem,
  SavedSearchItem,
  Session,
  SoundAlertMode,
} from '../types';

export type StudioTab = 'home' | 'courses' | 'messages' | 'admin' | 'profile' | 'public-profile';

const SOUND_MODE_KEY = 'skillsocial-sound-alert-mode';

function voiceClipKey(userId: string): string {
  return `skill-social-voice-alert:${userId}`;
}

function loadRecordedVoiceClip(userId: string): string | null {
  try {
    return localStorage.getItem(voiceClipKey(userId));
  } catch {
    return null;
  }
}

interface NavbarProps {
  session: Session;
  activeTab: StudioTab;
  unreadMessages?: number;
  searchQuery: string;
  activeSearchKeyword: string;
  searching: boolean;
  onSelectTab: (tab: StudioTab) => void;
  onSearchQueryChange: (value: string) => void;
  onSearchSubmit: (keyword: string) => void;
  onClearSearch: () => void;
  onOpenBlockedUsers: () => void;
  onOpenOwnProfile: () => void;
  onLogout: () => void;
}

interface HealthPresentation {
  label:
    | 'Real GPU'
    | 'Real CPU'
    | 'Mock Mode'
    | 'Fallback Mock'
    | 'AI Offline'
    | 'AI Error'
    | 'Local Host: Offline';
  modeLabel: 'Real GPU' | 'Real CPU' | 'Mock Mode' | 'Fallback Mock' | 'Offline';
  localHostState: 'Online' | 'Offline';
  workerStateLabel: 'Idle' | 'Busy' | 'Error' | 'Offline';
  tone: 'real' | 'mock' | 'neutral' | 'degraded' | 'offline';
  tooltip: string;
}

export function presentAiHealth(
  health: AiHealthStatus | null,
  isOnline: boolean,
): HealthPresentation {
  if (!isOnline || !health || !health.backendOnline) {
    return {
      label: 'Local Host: Offline',
      modeLabel: 'Offline',
      localHostState: 'Offline',
      workerStateLabel: 'Offline',
      tone: 'offline',
      tooltip: isOnline
        ? 'Local Host backend is unreachable. Start NestJS backend on port 3000.'
        : 'Browser is offline.',
    };
  }

  const workerStateLabel: HealthPresentation['workerStateLabel'] =
    !health.aiServiceReachable || health.workerState === 'OFFLINE'
      ? 'Offline'
      : health.workerState === 'ERROR'
        ? 'Error'
        : health.workerState === 'BUSY'
          ? 'Busy'
          : 'Idle';

  const meta = `Local Host: Online · AI Worker: ${workerStateLabel} · Queue: ${health.queueDepth}`;

  if (health.workerState === 'ERROR' || health.status === 'degraded') {
    if (health.mode === 'FALLBACK_MOCK') {
      return {
        label: 'Fallback Mock',
        modeLabel: 'Fallback Mock',
        localHostState: 'Online',
        workerStateLabel,
        tone: 'degraded',
        tooltip: `Fallback mock active while real worker unavailable. ${meta}`,
      };
    }
    return {
      label: 'AI Error',
      modeLabel: 'Offline',
      localHostState: 'Online',
      workerStateLabel: 'Error',
      tone: 'offline',
      tooltip: `${health.lastError || 'AI worker reported degraded state.'} (${meta})`,
    };
  }

  if (health.mode === 'REAL_GPU') {
    return {
      label: 'Real GPU',
      modeLabel: 'Real GPU',
      localHostState: 'Online',
      workerStateLabel,
      tone: 'real',
      tooltip: `Real GPU mode (${health.deviceName || 'CUDA GPU'}). ${meta}`,
    };
  }

  if (health.mode === 'REAL_CPU') {
    return {
      label: 'Real CPU',
      modeLabel: 'Real CPU',
      localHostState: 'Online',
      workerStateLabel,
      tone: 'real',
      tooltip: `Real CPU mode (${health.deviceName || 'CPU'}). ${meta}`,
    };
  }

  if (health.mode === 'CONFIGURED_MOCK') {
    return {
      label: 'Mock Mode',
      modeLabel: 'Mock Mode',
      localHostState: 'Online',
      workerStateLabel,
      tone: 'mock',
      tooltip: `Configured deterministic mock mode. ${meta}`,
    };
  }

  if (health.mode === 'FALLBACK_MOCK') {
    return {
      label: 'Fallback Mock',
      modeLabel: 'Fallback Mock',
      localHostState: 'Online',
      workerStateLabel,
      tone: 'degraded',
      tooltip: `Fallback mock mode active. ${meta}`,
    };
  }

  return {
    label: 'AI Offline',
    modeLabel: 'Offline',
    localHostState: 'Online',
    workerStateLabel: 'Offline',
    tone: 'neutral',
    tooltip: `${health.lastError || 'AI worker is stopped while Local Host is online.'} (${meta})`,
  };
}

function formatNotificationTime(raw?: string): string {
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function loadSavedSoundMode(): SoundAlertMode {
  const saved = localStorage.getItem(SOUND_MODE_KEY);
  if (saved === 'off' || saved === 'chime' || saved === 'voice' || saved === 'recorded') {
    return saved;
  }
  return 'chime';
}

function playNotificationAlert(
  mode: SoundAlertMode,
  userId: string,
  spokenText = 'You have a new notification on SkillSocial',
): string | null {
  if (mode === 'off') {
    return 'Sound alerts are muted (Off). Select Default Chime, Voice Alert, or Recorded Voice to test.';
  }
  try {
    if (mode === 'recorded') {
      const clipDataUrl = loadRecordedVoiceClip(userId);
      if (!clipDataUrl) {
        return 'No custom voice clip recorded yet. Click "Record Voice (3s)" first.';
      }
      const audio = new Audio(clipDataUrl);
      void audio.play().catch(() => {
        // Autoplay restriction handled gracefully
      });
      return null;
    }

    if (mode === 'voice') {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(spokenText);
        utterance.lang = 'en-US';
        utterance.rate = 1.0;
        window.speechSynthesis.speak(utterance);
        return null;
      }
      return 'Browser speech synthesis is unavailable in this environment.';
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return 'Web Audio API is unavailable in this browser.';
    }
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Pleasant two-note notification chime (C6 -> E6)
    const notes = [1046.5, 1318.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const start = now + idx * 0.11;
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.11, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
    return null;
  } catch {
    return 'Browser blocked audio playback. Click once inside the page and try again.';
  }
}

function presentNotificationMeta(type: string): { icon: string; label: string } {
  const normalized = (type || '').toLowerCase();
  if (normalized.includes('like')) return { icon: '👍', label: 'Like' };
  if (normalized.includes('comment')) return { icon: '💬', label: 'Comment' };
  if (normalized.includes('course') || normalized.includes('request') || normalized.includes('friend')) {
    return { icon: '🎓', label: 'Course Enrollment' };
  }
  if (normalized.includes('message') || normalized.includes('chat')) {
    return { icon: '✉', label: 'Message' };
  }
  if (normalized.includes('login') || normalized.includes('device') || normalized.includes('security')) {
    return { icon: '🔐', label: 'Login Alert' };
  }
  return { icon: '🔔', label: 'Activity' };
}

export function Navbar({
  session,
  activeTab,
  unreadMessages = 0,
  searchQuery,
  activeSearchKeyword,
  searching,
  onSelectTab,
  onSearchQueryChange,
  onSearchSubmit,
  onClearSearch,
  onOpenBlockedUsers,
  onOpenOwnProfile,
  onLogout,
}: NavbarProps) {
  const isOnline = useOnlineStatus();
  const [navigationOpen, setNavigationOpen] = useState(false);
  const navigationTrigger = useRef<HTMLButtonElement>(null);
  const navigationHome = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (navigationOpen) navigationHome.current?.focus();
  }, [navigationOpen]);

  function closeNavigation() {
    setNavigationOpen(false);
    navigationTrigger.current?.focus();
  }

  function navigate(action: () => void) {
    if (navigationOpen) closeNavigation();
    action();
  }
  const [health, setHealth] = useState<AiHealthStatus | null>(null);
  const [healthOpen, setHealthOpen] = useState(false);
  const healthWrapRef = useRef<HTMLDivElement | null>(null);

  // User Account dropdown menu state (Profile & Password, Blocked Users, Log Out)
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuWrapRef = useRef<HTMLDivElement | null>(null);
  const userTriggerRef = useRef<HTMLButtonElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  // Search history dropdown state (Slide 31)
  const [searchFocused, setSearchFocused] = useState(false);
  const [savedSearches, setSavedSearches] = useState<SavedSearchItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  // Notifications & Push Sound Settings state (Slides 28, 31, 34)
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadBadge, setUnreadBadge] = useState(0);
  const [soundMode, setSoundMode] = useState<SoundAlertMode>(() => loadSavedSoundMode());
  const [savingSound, setSavingSound] = useState(false);
  const [soundFeedback, setSoundFeedback] = useState('');
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [hasRecordedClip, setHasRecordedClip] = useState(() =>
    Boolean(loadRecordedVoiceClip(session.id)),
  );
  const prevBadgeRef = useRef<number | null>(null);
  const notifWrapRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    setHasRecordedClip(Boolean(loadRecordedVoiceClip(session.id)));
  }, [session.id]);

  const refreshHealth = useCallback(async () => {
    const next = await fetchAiHealth();
    setHealth(next);
  }, []);

  // Poll AI health (pauses while document.hidden is true; resumes on visibilitychange)
  useEffect(() => {
    let cancelled = false;

    async function pollHealth() {
      if (typeof document !== 'undefined' && document.hidden) {
        return;
      }
      const next = await fetchAiHealth();
      if (!cancelled) {
        setHealth(next);
      }
    }

    if (!isOnline) {
      setHealth({
        backendOnline: false,
        aiServiceReachable: false,
        mode: 'UNREACHABLE',
        workerState: 'OFFLINE',
        deviceName: null,
        queueDepth: 0,
        lanUrls: [],
        lastError: 'Browser is offline',
        checkedAt: new Date().toISOString(),
        status: 'offline',
        gpuAvailable: false,
        queuedJobs: 0,
        runningJobs: 0,
        version: null,
      });
      return;
    }

    void pollHealth();
    const timer = window.setInterval(() => void pollHealth(), 10_000);
    function handleVisibilityChange() {
      if (!document.hidden) {
        void pollHealth();
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [isOnline]);

  // Load push settings once on mount
  useEffect(() => {
    if (!isOnline) return;
    let cancelled = false;
    async function loadSettings() {
      try {
        const settings = await getPushSettings(session.token);
        if (cancelled) return;
        if (settings.soundOn === '0') {
          setSoundMode('off');
          localStorage.setItem(SOUND_MODE_KEY, 'off');
        } else {
          const saved = loadSavedSoundMode();
          setSoundMode(saved === 'off' ? 'chime' : saved);
        }
      } catch {
        // Keep local preference if push settings unavailable
      }
    }
    void loadSettings();
    return () => {
      cancelled = true;
    };
  }, [isOnline, session.token]);

  // Poll notifications
  const refreshNotifications = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const res = await getNotifications(session.token, 0, 20);
      const nextBadge = Number(res.badge || 0) || 0;
      setNotifications(res.data || []);
      setUnreadBadge(nextBadge);

      if (prevBadgeRef.current !== null && nextBadge > prevBadgeRef.current) {
        playNotificationAlert(
          loadSavedSoundMode(),
          session.id,
          'You have a new notification on SkillSocial',
        );
      }
      prevBadgeRef.current = nextBadge;
    } catch {
      // Quietly retry on next poll
    }
  }, [session.id, session.token]);

  useEffect(() => {
    if (!isOnline) return;
    void refreshNotifications();
    const timer = window.setInterval(() => void refreshNotifications(), 15_000);
    return () => window.clearInterval(timer);
  }, [isOnline, refreshNotifications]);

  // Load recent search history when focusing search input
  const loadSearchHistory = useCallback(async () => {
    if (!navigator.onLine) return;
    setLoadingHistory(true);
    try {
      const items = await getSavedSearches(session.token, 0, 8);
      setSavedSearches(items);
    } catch {
      // Ignore transient errors in autocomplete history
    } finally {
      setLoadingHistory(false);
    }
  }, [session.token]);

  // Close dropdowns on outside click / Escape
  useEffect(() => {
    if (!notifOpen && !searchFocused && !healthOpen && !userMenuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (notifOpen && notifWrapRef.current && !notifWrapRef.current.contains(event.target as Node)) {
        setNotifOpen(false);
      }
      if (
        searchFocused &&
        searchWrapRef.current &&
        !searchWrapRef.current.contains(event.target as Node)
      ) {
        setSearchFocused(false);
      }
      if (
        healthOpen &&
        healthWrapRef.current &&
        !healthWrapRef.current.contains(event.target as Node)
      ) {
        setHealthOpen(false);
      }
      if (
        userMenuOpen &&
        userMenuWrapRef.current &&
        !userMenuWrapRef.current.contains(event.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        const wasAccountOpen = userMenuOpen;
        setNotifOpen(false);
        setSearchFocused(false);
        setHealthOpen(false);
        setUserMenuOpen(false);
        if (wasAccountOpen) {
          userTriggerRef.current?.focus();
        }
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [notifOpen, searchFocused, healthOpen, userMenuOpen]);

  function focusAccountMenuItem(index: number) {
    const items = accountMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    if (!items || items.length === 0) return;
    const clamped = ((index % items.length) + items.length) % items.length;
    items[clamped]?.focus();
  }

  function handleUserTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setUserMenuOpen(true);
      window.setTimeout(() => focusAccountMenuItem(0), 0);
    }
  }

  function handleAccountMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      accountMenuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const activeIdx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusAccountMenuItem(activeIdx + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusAccountMenuItem(activeIdx <= 0 ? items.length - 1 : activeIdx - 1);
    }
  }

  async function handleSelectSoundMode(nextMode: SoundAlertMode) {
    setSoundMode(nextMode);
    setSoundFeedback('');
    localStorage.setItem(SOUND_MODE_KEY, nextMode);
    if (!navigator.onLine) return;
    setSavingSound(true);
    try {
      await setPushSettings(session.token, {
        soundOn: nextMode === 'off' ? '0' : '1',
      });
    } catch {
      // Keep local preference
    } finally {
      setSavingSound(false);
    }
  }

  function handleTestSound() {
    const err = playNotificationAlert(
      soundMode,
      session.id,
      'You have a new notification on SkillSocial',
    );
    setSoundFeedback(
      err ||
        (soundMode === 'recorded'
          ? 'Playing your recorded voice alert…'
          : soundMode === 'voice'
            ? 'Playing Voice Alert…'
            : 'Played Default Chime!'),
    );
  }

  async function handleRecordVoice() {
    if (recordingVoice) return;
    setSoundFeedback('');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setSoundFeedback(
        'Voice recording is unavailable in this browser. Try Default Chime or Voice Alert instead.',
      );
      return;
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setSoundFeedback(
        'Microphone permission denied or no microphone detected. Allow mic access to record a custom alert.',
      );
      return;
    }

    try {
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      setRecordingVoice(true);
      setSoundFeedback('Recording custom alert (3s)… speak now.');

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onstop = () => {
        stream?.getTracks().forEach((track) => track.stop());
        mediaRecorderRef.current = null;
        setRecordingVoice(false);

        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (!dataUrl) {
            setSoundFeedback('Could not save recording. Please try again.');
            return;
          }
          try {
            localStorage.setItem(voiceClipKey(session.id), dataUrl);
            setHasRecordedClip(true);
            void handleSelectSoundMode('recorded');
            setSoundFeedback('Saved custom 3s voice clip! Click "Test Sound" to preview.');
          } catch {
            setSoundFeedback('Could not store voice clip (browser storage quota exceeded).');
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start();
      window.setTimeout(() => {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      }, 3000);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      setRecordingVoice(false);
      setSoundFeedback('Unable to start audio recording in this browser.');
    }
  }

  async function handleNotificationClick(item: NotificationItem) {
    if (item.read === '1') return;
    setNotifications((prev) =>
      prev.map((n) => (n.notificationId === item.notificationId ? { ...n, read: '1' } : n)),
    );
    setUnreadBadge((prev) => Math.max(0, prev - 1));
    try {
      const updated = await markNotificationRead(session.token, item.notificationId);
      setUnreadBadge(Number(updated.badge || 0) || 0);
    } catch {
      // Revert on next poll if needed
    }
  }

  async function handleDeleteHistoryItem(searchId: string) {
    setSavedSearches((prev) => prev.filter((item) => item.id !== searchId));
    try {
      await deleteSavedSearch(session.token, { searchId });
    } catch {
      void loadSearchHistory();
    }
  }

  async function handleClearAllHistory() {
    setSavedSearches([]);
    try {
      await deleteSavedSearch(session.token, { all: true });
    } catch {
      void loadSearchHistory();
    }
  }

  const badge = presentAiHealth(health, isOnline);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSearchFocused(false);
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      onClearSearch();
      return;
    }
    onSearchSubmit(trimmed);
  }

  return (
    <>
    <aside id="workspace-navigation" className="fb-left-sidebar" data-open={navigationOpen}
      onKeyDown={(event) => { if (navigationOpen && event.key === 'Escape') closeNavigation(); }}>
      <button type="button" className="workspace-drawer-close fb-icon-circle-btn" aria-label="Close navigation drawer" onClick={closeNavigation}>
        <span aria-hidden="true">×</span>
      </button>
        <button
          type="button"
          ref={navigationHome}
          className="fb-logo-btn"
          onClick={() => {
            onClearSearch();
            navigate(() => onSelectTab('home'));
          }}
          aria-label="SkillSocial Home"
          title="SkillSocial Home"
        >
          <span className="fb-logo-circle">S</span>
          <span className="workspace-brand">SkillSocial <small>DANCE LEARNING</small></span>
        </button>
      <p className="workspace-nav-label">Learning</p>
      <nav className="fb-sidebar-nav" aria-label="Main navigation">
        <button
          type="button"
          className={`fb-sidebar-link ${activeTab === 'home' ? 'active' : ''}`}
          aria-current={activeTab === 'home' ? 'page' : undefined}
          onClick={() => navigate(() => { onClearSearch(); onSelectTab('home'); })}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10l9-7 9 7v10H3z M9 20v-6h6v6" /></svg>
          <span>News Feed</span>
        </button>
        <button
          type="button"
          className={`fb-sidebar-link ${activeTab === 'courses' ? 'active' : ''}`}
          aria-current={activeTab === 'courses' ? 'page' : undefined}
          onClick={() => navigate(() => { onSelectTab('courses'); })}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3z M12 7v14" /></svg>
          <span>Courses</span>
        </button>
        <button
          type="button"
          className={`fb-sidebar-link ${activeTab === 'messages' ? 'active' : ''}`}
          aria-current={activeTab === 'messages' ? 'page' : undefined}
          onClick={() => navigate(() => { onSelectTab('messages'); })}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v12H9l-5 3z" /></svg>
          <span>Messages</span>
          {unreadMessages > 0 && (
            <span className="fb-tab-badge">{unreadMessages > 99 ? '99+' : unreadMessages}</span>
          )}
        </button>
        {session.role === 'ADMIN' && (
          <button
            type="button"
            className={`fb-sidebar-link ${activeTab === 'admin' ? 'active' : ''}`}
            aria-current={activeTab === 'admin' ? 'page' : undefined}
            onClick={() => navigate(() => { onSelectTab('admin'); })}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v5c0 5-3 8-8 10-5-2-8-5-8-10V6z" /></svg>
            <span>Admin</span>
          </button>
        )}
      </nav>
      <p className="workspace-nav-label">Account</p>
      <nav className="fb-sidebar-nav" aria-label="Quick navigation">
        <button
          type="button"
          className={`fb-sidebar-link ${activeTab === 'profile' ? 'active' : ''}`}
          aria-current={activeTab === 'profile' ? 'page' : undefined}
          onClick={() => navigate(onOpenOwnProfile)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2" /></svg>
          <span>Profile &amp; Password</span>
        </button>
        <button type="button" className="fb-sidebar-link" onClick={() => navigate(onOpenBlockedUsers)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M6 6l12 12" /></svg>
          <span>Blocked Users</span>
        </button>
      </nav>
      <button type="button" className="workspace-user" onClick={() => navigate(onOpenOwnProfile)} aria-label="View and edit your profile">
        <UserAvatar name={session.username} avatar={session.avatar} size="md" ariaHidden />
        <span className="workspace-user-meta"><strong>{session.username || 'SkillSocial User'}</strong>
          <small>{session.role === 'ADMIN' ? 'Admin' : session.role === 'GV' ? 'Teacher' : 'Student'}</small>
        </span>
      </button>
    </aside>
    {navigationOpen && <div className="workspace-drawer-backdrop" aria-hidden="true" onClick={closeNavigation} />}
    <header className="fb-navbar">
      <div className="fb-nav-left">
        <button type="button" className="workspace-nav-trigger fb-icon-circle-btn"
          aria-label={navigationOpen ? 'Close navigation' : 'Open navigation'}
          aria-expanded={navigationOpen} aria-controls="workspace-navigation" ref={navigationTrigger}
          onClick={() => { if (navigationOpen) closeNavigation(); else setNavigationOpen(true); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>

        <div className="fb-search-wrap" ref={searchWrapRef}>
          <form className="fb-search-form" onSubmit={handleSubmit} role="search">
            <span className="fb-search-icon" aria-hidden="true">
              ⌕
            </span>
            <input
              type="search"
              value={searchQuery}
              onFocus={() => {
                setSearchFocused(true);
                void loadSearchHistory();
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setSearchFocused(false);
                }
              }}
              onChange={(event) => onSearchQueryChange(event.target.value)}
              placeholder="Search lessons, movements, hashtags..."
              aria-label="Search lessons, movements, and hashtags"
            />
            {searching && (
              <span className="fb-search-loading" role="status" aria-label="Searching">
                …
              </span>
            )}
            {(searchQuery || activeSearchKeyword) && (
              <button
                type="button"
                className="fb-search-clear"
                onClick={() => {
                  onClearSearch();
                  setSearchFocused(false);
                }}
                aria-label="Clear search"
                title="Clear search"
              >
                ✕
              </button>
            )}
            <button type="submit" className="sr-only" disabled={searching}>
              Search
            </button>
          </form>

          {searchFocused && (
            <div className="fb-search-history-dropdown" role="listbox" aria-label="Recent searches">
              <div className="fb-history-head">
                <strong>Recent Searches</strong>
                {savedSearches.length > 0 && (
                  <button
                    type="button"
                    className="fb-link-btn small-link"
                    onClick={() => void handleClearAllHistory()}
                  >
                    Clear all
                  </button>
                )}
              </div>

              {loadingHistory ? (
                <p className="helper fb-history-empty">Loading recent searches…</p>
              ) : savedSearches.length === 0 ? (
                <p className="helper fb-history-empty">No recent searches yet.</p>
              ) : (
                <ul className="fb-history-list">
                  {savedSearches.map((item) => (
                    <li key={item.id} className="fb-history-row">
                      <button
                        type="button"
                        className="fb-history-item-btn"
                        onClick={() => {
                          onSearchQueryChange(item.keyword);
                          setSearchFocused(false);
                          onSearchSubmit(item.keyword);
                        }}
                      >
                        <span className="fb-history-icon" aria-hidden="true">
                          🕒
                        </span>
                        <span className="fb-history-text">{item.keyword}</span>
                      </button>
                      <button
                        type="button"
                        className="fb-history-del-btn"
                        aria-label={`Remove "${item.keyword}" from search history`}
                        title="Remove from history"
                        onClick={() => void handleDeleteHistoryItem(item.id)}
                      >
                        ✕
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>


      {/* Right: AI Status Pill, Notifications Bell, Account Menu Pill */}
      <div className="fb-nav-right">
        <div className="fb-health-wrap" ref={healthWrapRef}>
          <button
            type="button"
            className={`system-chip tone-${badge.tone}`}
            title={badge.tooltip}
            aria-label="System & AI Worker Status"
            aria-expanded={healthOpen}
            onClick={() => {
              const nextOpen = !healthOpen;
              setHealthOpen(nextOpen);
              setNotifOpen(false);
              setUserMenuOpen(false);
              if (nextOpen && isOnline) {
                void refreshHealth();
              }
            }}
          >
            <i aria-hidden="true" />
            <span>{badge.label}</span>
          </button>

          {healthOpen && (
            <div
              className="fb-health-popover"
              role="dialog"
              aria-label="System & AI Worker Status"
            >
              <div className="fb-health-head">
                <strong>AI Service Status</strong>
                <button
                  type="button"
                  className="fb-link-btn small-link"
                  onClick={() => void refreshHealth()}
                >
                  Refresh
                </button>
              </div>
              <p className="fb-health-summary">
                {!health || !health.backendOnline
                  ? 'Backend server is currently unreachable.'
                  : health.aiServiceReachable
                    ? health.workerState === 'BUSY'
                      ? 'Backend is online and the AI worker is currently processing a job.'
                      : 'Backend and AI worker are online and ready.'
                    : 'Backend is online, but the AI worker is currently offline. Saved reports remain accessible.'}
              </p>
              <dl className="fb-health-grid fb-health-primary-grid">
                <dt>Backend</dt>
                <dd className={`telemetry-state state-${badge.localHostState.toLowerCase()}`}>
                  {badge.localHostState}
                </dd>
                <dt>AI Worker</dt>
                <dd className={`telemetry-state state-${badge.workerStateLabel.toLowerCase()}`}>
                  {badge.workerStateLabel}
                </dd>
              </dl>
              <details className="fb-health-tech">
                <summary>Technical Details</summary>
                <dl className="fb-health-grid">
                  <dt>Mode</dt>
                  <dd>{badge.modeLabel}</dd>
                  <dt>Device</dt>
                  <dd>{health?.deviceName || 'Unavailable'}</dd>
                  <dt>Queue Depth</dt>
                  <dd>{health?.queueDepth ?? 0}</dd>
                </dl>
                {health?.lastError && (
                  <div className="fb-health-error" role="status">
                    {health.lastError}
                  </div>
                )}
                <div className="fb-health-lan">
                  <span className="fb-health-lan-title">Active LAN Frontend URLs</span>
                  {health?.lanUrls && health.lanUrls.length > 0 ? (
                    <ul className="fb-health-lan-list">
                      {health.lanUrls.map((url) => (
                        <li key={url}>
                          <code>{url}</code>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <span className="helper">No external LAN IPv4 address detected.</span>
                  )}
                </div>
              </details>
            </div>
          )}
        </div>

        {/* Notifications Bell Dropdown */}
        <div className="fb-notif-wrap" ref={notifWrapRef}>
          <button
            type="button"
            className={`fb-icon-circle-btn ${notifOpen ? 'active' : ''}`}
            aria-label="Notifications"
            aria-expanded={notifOpen}
            title="Notifications & Sound Modes"
            onClick={() => {
              const nextOpen = !notifOpen;
              setNotifOpen(nextOpen);
              setHealthOpen(false);
              setUserMenuOpen(false);
              setSoundFeedback('');
              if (nextOpen) void refreshNotifications();
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z M10 20h4" /></svg>
            {unreadBadge > 0 && (
              <span className="fb-unread-badge">{unreadBadge > 99 ? '99+' : unreadBadge}</span>
            )}
          </button>

          {notifOpen && (
            <div className="fb-notif-dropdown" role="dialog" aria-label="Notifications">
              <div className="fb-notif-head">
                <strong>Notifications</strong>
                <button
                  type="button"
                  className="fb-link-btn small-link"
                  onClick={() => void refreshNotifications()}
                >
                  Refresh
                </button>
              </div>

              <div className="fb-notif-list">
                {notifications.length === 0 ? (
                  <p className="helper fb-notif-empty">
                    No notifications yet. Likes, comments, course requests, messages, and login
                    alerts will appear here.
                  </p>
                ) : (
                  notifications.map((item) => {
                    const isUnread = item.read !== '1';
                    const meta = presentNotificationMeta(item.type);
                    return (
                      <button
                        key={item.notificationId}
                        type="button"
                        className={`fb-notif-item ${isUnread ? 'unread' : ''}`}
                        onClick={() => void handleNotificationClick(item)}
                      >
                        <span className="fb-notif-type-icon" aria-hidden="true">
                          {meta.icon}
                        </span>
                        <div className="fb-notif-content">
                          <div className="fb-notif-meta-row">
                            <span className="fb-notif-category">{meta.label}</span>
                            <small className="fb-notif-time">
                              {formatNotificationTime(item.created)}
                            </small>
                          </div>
                          <span className="fb-notif-title">{item.title}</span>
                        </div>
                        {isUnread && <span className="fb-unread-dot" aria-label="Unread" />}
                      </button>
                    );
                  })
                )}
              </div>

              {/* 4-Mode Sound Alert Selector + Record Voice (3s) + Test Sound (Slides 28, 31, 34) */}
              <details className="fb-sound-bar">
                <summary>Notification sound settings</summary>
                <div className="fb-sound-top">
                  <span className="fb-sound-label">
                    Sound mode {savingSound ? '(saving…)' : ''}
                  </span>
                  <div className="fb-sound-top-actions">
                    <button
                      type="button"
                      className={`fb-record-voice-btn ${recordingVoice ? 'recording' : ''}`}
                      disabled={recordingVoice}
                      onClick={() => void handleRecordVoice()}
                      title="Record a 3-second custom voice alert with your microphone"
                    >
                      {recordingVoice
                        ? '● Recording (3s)…'
                        : hasRecordedClip
                          ? '🎙 Re-record (3s)'
                          : '🎙 Record Voice (3s)'}
                    </button>
                    <button
                      type="button"
                      className="fb-test-sound-btn"
                      disabled={recordingVoice}
                      onClick={handleTestSound}
                    >
                      🔊 Test Sound
                    </button>
                  </div>
                </div>

                <div
                  className="fb-sound-pills four-col"
                  role="group"
                  aria-label="Notification sound mode"
                >
                  <button
                    type="button"
                    className={`fb-sound-pill ${soundMode === 'off' ? 'active' : ''}`}
                    onClick={() => void handleSelectSoundMode('off')}
                  >
                    Muted (Off)
                  </button>
                  <button
                    type="button"
                    className={`fb-sound-pill ${soundMode === 'chime' ? 'active' : ''}`}
                    onClick={() => void handleSelectSoundMode('chime')}
                  >
                    Default Chime
                  </button>
                  <button
                    type="button"
                    className={`fb-sound-pill ${soundMode === 'voice' ? 'active' : ''}`}
                    onClick={() => void handleSelectSoundMode('voice')}
                  >
                    Voice Alert
                  </button>
                  <button
                    type="button"
                    className={`fb-sound-pill ${soundMode === 'recorded' ? 'active' : ''}`}
                    onClick={() => void handleSelectSoundMode('recorded')}
                  >
                    Recorded Voice
                  </button>
                </div>

                {soundFeedback && <small className="fb-sound-feedback">{soundFeedback}</small>}
              </details>
            </div>
          )}
        </div>

        <div className="fb-user-menu-wrap" ref={userMenuWrapRef}>
          <button
            ref={userTriggerRef}
            type="button"
            className={`fb-user-pill ${userMenuOpen ? 'active' : ''}`}
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            aria-label="Account menu"
            title="Account menu"
            onClick={() => {
              const nextOpen = !userMenuOpen;
              setUserMenuOpen(nextOpen);
              setNotifOpen(false);
              setHealthOpen(false);
            }}
            onKeyDown={handleUserTriggerKeyDown}
          >
            <UserAvatar
              name={session.username}
              avatar={session.avatar}
              role={session.role}
              size="sm"
              ariaHidden
            />
            <span className="fb-user-pill-name">{session.username || 'Demo User'}</span>
            <span className="fb-user-caret" aria-hidden="true">
              ▾
            </span>
          </button>

          {userMenuOpen && (
            <div
              ref={accountMenuRef}
              className="fb-account-menu"
              role="menu"
              aria-label="Account menu"
              onKeyDown={handleAccountMenuKeyDown}
            >
              <div className="fb-account-menu-header">
                <UserAvatar name={session.username} avatar={session.avatar} size="md" ariaHidden />
                <strong>{session.username || 'Demo User'}</strong>
                <small>
                  {session.role === 'ADMIN'
                    ? 'System Admin'
                    : session.role === 'GV'
                      ? 'Teacher Account'
                      : 'Student Account'}
                </small>
              </div>
              <button
                type="button"
                role="menuitem"
                className="fb-account-menu-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onOpenOwnProfile();
                }}
              >
                <span aria-hidden="true">👤</span>
                <span>Profile &amp; Password</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="fb-account-menu-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onOpenBlockedUsers();
                }}
              >
                <span aria-hidden="true">⊘</span>
                <span>Blocked Users</span>
              </button>
              <div className="fb-account-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="fb-account-menu-item danger"
                onClick={() => {
                  setUserMenuOpen(false);
                  onLogout();
                }}
              >
                <span aria-hidden="true">↪</span>
                <span>Log Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
    </>
  );
}
