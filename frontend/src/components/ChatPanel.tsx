import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  deleteConversation,
  deleteMessage,
  getConversation,
  getListConversations,
  getUserInfo,
  markMessagesRead,
  sendMessage,
} from '../api';
import type {
  ChatMessageItem,
  ChatPartner,
  ConversationSummary,
  Role,
  Session,
} from '../types';
import { VALIDATION_MESSAGES } from '../utils/validation';
import { EmoticonBar } from './EmoticonBar';
import { UserAvatar } from './UserAvatar';

interface ChatPanelProps {
  session: Session;
  initialPartner?: ChatPartner | null;
  selectedPartnerId?: string | null;
  onSelectPartner?: (partner: ChatPartner) => void;
  onClearPartner?: () => void;
  knownContacts: ChatPartner[];
  onOpenProfile?: (userId: string) => void;
  onUnreadCountChange?: (count: number) => void;
}

function formatChatTime(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 24 * 60 * 60_000) {
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatMessageClock(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function dateDayKey(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatDateSeparator(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

export function ChatPanel({
  session,
  initialPartner,
  selectedPartnerId,
  onSelectPartner,
  onClearPartner,
  knownContacts,
  onOpenProfile,
  onUnreadCountChange,
}: ChatPanelProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [activePartner, setActivePartner] = useState<ChatPartner | null>(
    () =>
      initialPartner ||
      (selectedPartnerId ? { id: selectedPartnerId, username: '', avatar: '' } : null),
  );

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);

  const [draft, setDraft] = useState('');
  const [searchFilter, setSearchFilter] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState<string | null>(null);
  const [openMessageMenuId, setOpenMessageMenuId] = useState<string | null>(null);
  const [deletingConversation, setDeletingConversation] = useState(false);
  const [conversationMenuOpen, setConversationMenuOpen] = useState(false);
  const [blockedPartnerIds, setBlockedPartnerIds] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState('');

  // Cache of partnerId -> role ('GV' | 'HV')
  const [roleMap, setRoleMap] = useState<Record<string, Role>>(() => {
    const initial: Record<string, Role> = {};
    for (const c of knownContacts) {
      if (c.role) initial[c.id] = c.role;
    }
    if (initialPartner?.role) {
      initial[initialPartner.id] = initialPartner.role;
    }
    return initial;
  });

  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const activePartnerRef = useRef<ChatPartner | null>(activePartner);
  const roleMapRef = useRef<Record<string, Role>>(roleMap);
  const initialPartnerRef = useRef<ChatPartner | null>(initialPartner || null);
  const lastAppliedInitialIdRef = useRef<string | null>(initialPartner?.id || null);
  const checkedPartnerIdsRef = useRef<Set<string>>(new Set());

  activePartnerRef.current = activePartner;
  roleMapRef.current = roleMap;
  initialPartnerRef.current = initialPartner || null;

  // Sync knownContacts roles into roleMap
  useEffect(() => {
    setRoleMap((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const c of knownContacts) {
        if (c.role && next[c.id] !== c.role) {
          next[c.id] = c.role;
          changed = true;
        }
      }
      if (initialPartner?.role && next[initialPartner.id] !== initialPartner.role) {
        next[initialPartner.id] = initialPartner.role;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [initialPartner, knownContacts]);

  // Sync URL-controlled selectedPartnerId -> activePartner (single source of truth when routed)
  useEffect(() => {
    if (selectedPartnerId === undefined) return;
    if (!selectedPartnerId) {
      setSelectedConversationId(null);
      setActivePartner(null);
      setMessages([]);
      setIsBlocked(false);
      setConversationMenuOpen(false);
      setOpenMessageMenuId(null);
      return;
    }
    const existingConv = conversations.find((c) => c.partner.id === selectedPartnerId);
    const knownContact = knownContacts.find((c) => c.id === selectedPartnerId);
    const resolvedPartner: ChatPartner =
      existingConv?.partner
        ? { ...existingConv.partner, role: roleMapRef.current[selectedPartnerId] || knownContact?.role }
        : initialPartner?.id === selectedPartnerId
          ? initialPartner
          : knownContact || { id: selectedPartnerId, username: '', avatar: '' };

    setSelectedConversationId(existingConv ? existingConv.id : null);
    setActivePartner((prev) =>
      prev &&
      prev.id === resolvedPartner.id &&
      prev.username === resolvedPartner.username &&
      prev.role === resolvedPartner.role
        ? prev
        : resolvedPartner,
    );
    setIsBlocked(blockedPartnerIds.has(selectedPartnerId));
    setConversationMenuOpen(false);
    setOpenMessageMenuId(null);
    setError('');
  }, [blockedPartnerIds, conversations, initialPartner, knownContacts, selectedPartnerId]);

  // Apply external initialPartner selection when running uncontrolled (e.g. standalone unit tests)
  useEffect(() => {
    if (selectedPartnerId !== undefined) return;
    const nextId = initialPartner?.id || null;
    if (!nextId || nextId === lastAppliedInitialIdRef.current) return;
    lastAppliedInitialIdRef.current = nextId;
    setActivePartner(initialPartner!);
    setSelectedConversationId(null);
    setError('');
  }, [initialPartner, selectedPartnerId]);

  const loadConversationList = useCallback(async () => {
    try {
      const res = await getListConversations(session.token, 0, 50);
      setConversations(res.data);
      onUnreadCountChange?.(Number(res.numNewMessage || 0) || 0);

      // Hydrate role and block state once per listed partner.
      const uncheckedPartnerIds = res.data
        .map((c) => c.partner.id)
        .filter((id) => id && !checkedPartnerIdsRef.current.has(id));
      uncheckedPartnerIds.forEach((id) => checkedPartnerIdsRef.current.add(id));
      if (uncheckedPartnerIds.length > 0) {
        void Promise.all(
          uncheckedPartnerIds.slice(0, 10).map(async (id) => {
            try {
              const info = await getUserInfo(session.token, id);
              if (info.role) {
                setRoleMap((prev) =>
                  prev[id] === info.role ? prev : { ...prev, [id]: info.role! },
                );
              }
              if (info.isBlocked === '1') {
                setBlockedPartnerIds((prev) => new Set(prev).add(id));
              }
            } catch (cause) {
              if (cause instanceof ApiError && cause.code === '9994') {
                setBlockedPartnerIds((prev) => new Set(prev).add(id));
              }
            }
          }),
        );
      }

      // Do not auto-select any conversation on page entry; preserve explicit or current selection.
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to load conversations.',
      );
    } finally {
      setLoadingList(false);
    }
  }, [onUnreadCountChange, session.token]);

  useEffect(() => {
    void loadConversationList();
  }, [loadConversationList]);

  const loadActiveThread = useCallback(
    async (silent = false) => {
      const partner = activePartnerRef.current;
      if (!selectedConversationId && !partner?.id) return;
      if (!silent) {
        setLoadingThread(true);
        setError('');
      }
      try {
        const res = await getConversation(
          session.token,
          selectedConversationId
            ? { conversationId: selectedConversationId }
            : { partnerId: partner!.id },
          0,
          100,
        );

        if (res.conversation) {
          const conv = res.conversation;
          setSelectedConversationId((prev) => (prev === conv.id ? prev : conv.id));
          setActivePartner((prev) => {
            const nextRole = prev?.role || roleMapRef.current[conv.partner.id];
            if (
              prev &&
              prev.id === conv.partner.id &&
              prev.username === conv.partner.username &&
              prev.avatar === conv.partner.avatar &&
              prev.role === nextRole
            ) {
              return prev;
            }
            return { ...conv.partner, role: nextRole };
          });
          setMessages(res.data);
          setIsBlocked(conv.isBlocked === '1');
          setBlockedPartnerIds((prev) => {
            const next = new Set(prev);
            if (conv.isBlocked === '1') next.add(conv.partner.id);
            else next.delete(conv.partner.id);
            return next;
          });

          const hasUnreadIncoming = res.data.some(
            (m) => m.sender.id !== session.id && m.unread === '1',
          );
          if (hasUnreadIncoming) {
            void markMessagesRead(session.token, { conversationId: conv.id }).then(() =>
              loadConversationList(),
            );
          }
        } else {
          // Brand-new conversation (no messages yet) — check block status via getUserInfo
          setMessages([]);
          if (partner?.id) {
            try {
              const info = await getUserInfo(session.token, partner.id);
              setIsBlocked(info.isBlocked === '1');
              if (info.isBlocked === '1') {
                setBlockedPartnerIds((prev) => new Set(prev).add(partner.id));
              }
              if (info.role) {
                setRoleMap((prev) =>
                  prev[partner.id] === info.role ? prev : { ...prev, [partner.id]: info.role! },
                );
              }
            } catch (profileErr) {
              if (profileErr instanceof ApiError && profileErr.code === '9994') {
                setIsBlocked(true);
                setBlockedPartnerIds((prev) => new Set(prev).add(partner.id));
              }
            }
          }
        }
      } catch (cause) {
        if (!silent) {
          setError(
            cause instanceof ApiError || cause instanceof Error
              ? cause.message
              : 'Unable to load messages.',
          );
        }
      } finally {
        if (!silent) setLoadingThread(false);
      }
    },
    [loadConversationList, selectedConversationId, session.id, session.token],
  );

  useEffect(() => {
    void loadActiveThread(false);
  }, [selectedConversationId, activePartner?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Poll active thread & conversation list every 4 seconds while chat is open
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!navigator.onLine) return;
      void loadConversationList();
      if (selectedConversationId || activePartner?.id) {
        void loadActiveThread(true);
      }
    }, 4_000);
    return () => window.clearInterval(timer);
  }, [activePartner?.id, loadActiveThread, loadConversationList, selectedConversationId]);

  // Scroll only the message history container to bottom when messages change (never shift outer page)
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  }, [messages.length, selectedConversationId]);

  function selectConversation(conv: ConversationSummary) {
    const nextPartner: ChatPartner = {
      ...conv.partner,
      role: roleMap[conv.partner.id],
    };
    if (onSelectPartner) {
      onSelectPartner(nextPartner);
      return;
    }
    setSelectedConversationId(conv.id);
    setActivePartner(nextPartner);
    setIsBlocked(blockedPartnerIds.has(conv.partner.id));
    setConversationMenuOpen(false);
    setOpenMessageMenuId(null);
    setError('');
  }

  function startNewChatWith(contact: ChatPartner) {
    if (onSelectPartner) {
      onSelectPartner(contact);
      return;
    }
    const existing = conversations.find((c) => c.partner.id === contact.id);
    setActivePartner(contact);
    setSelectedConversationId(existing ? existing.id : null);
    setIsBlocked(blockedPartnerIds.has(contact.id));
    setConversationMenuOpen(false);
    setOpenMessageMenuId(null);
    setError('');
  }

  function insertEmoticon(emo: string) {
    if (isBlocked) return;
    setDraft((prev) => (prev.trimEnd() ? `${prev.trimEnd()} ${emo} ` : `${emo} `));
  }

  async function handleSend(event: FormEvent) {
    event.preventDefault();
    if (isBlocked) return;
    const text = draft.trim();
    if (!text) return;
    if (!selectedConversationId && !activePartner?.id) return;

    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }

    setSending(true);
    setError('');
    try {
      const target = selectedConversationId
        ? { conversationId: selectedConversationId }
        : { partnerId: activePartner!.id };
      const sent = await sendMessage(session.token, text, target);
      setDraft('');
      setSelectedConversationId(sent.conversationId);
      await Promise.all([loadActiveThread(true), loadConversationList()]);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === '1009') {
        setIsBlocked(true);
      }
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to send message.',
      );
    } finally {
      setSending(false);
    }
  }

  async function handleDeleteMessage(messageId: string) {
    setOpenMessageMenuId(null);
    if (!window.confirm('Delete this message?')) return;
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setDeletingMessageId(messageId);
    setError('');
    try {
      await deleteMessage(session.token, messageId);
      setMessages((prev) => prev.filter((m) => m.messageId !== messageId));
      void loadConversationList();
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to delete message.',
      );
    } finally {
      setDeletingMessageId(null);
    }
  }

  async function handleDeleteConversation() {
    setConversationMenuOpen(false);
    if (!selectedConversationId && !activePartner?.id) return;
    if (!window.confirm('Delete this entire conversation? This action cannot be undone.')) {
      return;
    }
    if (!navigator.onLine) {
      setError(VALIDATION_MESSAGES.OFFLINE);
      return;
    }
    setDeletingConversation(true);
    setError('');
    try {
      await deleteConversation(
        session.token,
        selectedConversationId
          ? { conversationId: selectedConversationId }
          : { partnerId: activePartner!.id },
      );
      setSelectedConversationId(null);
      setActivePartner(null);
      setMessages([]);
      setIsBlocked(false);
      onClearPartner?.();
      await loadConversationList();
    } catch (cause) {
      setError(
        cause instanceof ApiError || cause instanceof Error
          ? cause.message
          : 'Unable to delete conversation.',
      );
    } finally {
      setDeletingConversation(false);
    }
  }

  const normalizedQuery = searchFilter.trim().toLowerCase();

  const filteredConversations = useMemo(() => {
    if (!normalizedQuery) return conversations;
    return conversations.filter((conv) => {
      const name = (conv.partner.username || '').toLowerCase();
      const preview = (conv.lastmessage?.message || '').toLowerCase();
      return name.includes(normalizedQuery) || preview.includes(normalizedQuery);
    });
  }, [conversations, normalizedQuery]);

  // Contacts available to start a brand-new chat with (not yet in conversations)
  const suggestedContacts = useMemo(() => {
    const existingPartnerIds = new Set(conversations.map((c) => c.partner.id));
    return knownContacts.filter(
      (c) =>
        c.id !== session.id &&
        !existingPartnerIds.has(c.id) &&
        !blockedPartnerIds.has(c.id) &&
        (!normalizedQuery || (c.username || '').toLowerCase().includes(normalizedQuery)),
    );
  }, [blockedPartnerIds, conversations, knownContacts, normalizedQuery, session.id]);

  const activePartnerRole = activePartner
    ? activePartner.role || roleMap[activePartner.id]
    : undefined;

  const isPendingNewChat = Boolean(
    activePartner && !conversations.some((c) => c.partner.id === activePartner.id),
  );

  return (
    <section className="fb-messenger-shell" aria-label="1-on-1 Messenger Chat">
      {/* Left Pane: Conversations List */}
      <aside className="fb-chat-sidebar">
        <div className="fb-chat-sidebar-head">
          <h2>Messages</h2>
          <button
            type="button"
            className="secondary small-btn"
            onClick={() => void loadConversationList()}
          >
            Refresh
          </button>
        </div>

        <div className="fb-chat-search-wrap">
          <input
            type="search"
            value={searchFilter}
            onChange={(event) => setSearchFilter(event.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
          />
        </div>

        <div className="fb-chat-list">
          {isPendingNewChat && activePartner && (
            <button
              type="button"
              className="fb-chat-row active"
              onClick={() => startNewChatWith(activePartner)}
            >
              <UserAvatar
                name={activePartner.username}
                avatar={activePartner.avatar}
                role={activePartnerRole || 'HV'}
                size="md"
                ariaHidden
              />
              <div className="fb-chat-row-body">
                <div className="fb-chat-row-top">
                  <strong>{activePartner.username || 'User'}</strong>
                  {activePartnerRole && (
                    <span className={`author-role-tag role-${activePartnerRole.toLowerCase()}`}>
                      {activePartnerRole === 'GV' ? 'Teacher' : 'Student'}
                    </span>
                  )}
                </div>
                <p className="fb-chat-preview">New conversation — say hello!</p>
              </div>
            </button>
          )}

          {loadingList ? (
            <p className="helper fb-chat-empty-note">Loading conversations…</p>
          ) : filteredConversations.length === 0 && !isPendingNewChat ? (
            <p className="helper fb-chat-empty-note">
              {normalizedQuery
                ? `No conversations matching "${searchFilter.trim()}".`
                : 'No conversations yet. Pick someone below or click “Message” on any post.'}
            </p>
          ) : (
            filteredConversations.map((conv) => {
              const isSelected =
                selectedConversationId === conv.id ||
                (!selectedConversationId && activePartner?.id === conv.partner.id);
              const partnerRole = roleMap[conv.partner.id];
              const isUnread = conv.lastmessage?.unread === '1';
              const partnerIsBlocked = blockedPartnerIds.has(conv.partner.id);

              return (
                <button
                  key={conv.id}
                  type="button"
                  className={`fb-chat-row ${isSelected ? 'active' : ''}`}
                  onClick={() => selectConversation(conv)}
                >
                  <UserAvatar
                    name={conv.partner.username}
                    avatar={conv.partner.avatar}
                    role={partnerRole || 'HV'}
                    size="md"
                    ariaHidden
                  />
                  <div className="fb-chat-row-body">
                    <div className="fb-chat-row-top">
                      <strong>{conv.partner.username || 'SkillSocial User'}</strong>
                      {partnerRole && (
                        <span className={`author-role-tag role-${partnerRole.toLowerCase()}`}>
                          {partnerRole === 'GV' ? 'Teacher' : 'Student'}
                        </span>
                      )}
                      {partnerIsBlocked && <span className="status-pill pending">Blocked</span>}
                    </div>
                    <div className="fb-chat-row-bottom">
                      <p className={`fb-chat-preview ${isUnread ? 'unread' : ''}`}>
                        {partnerIsBlocked ? 'Messaging unavailable' : conv.lastmessage?.message || 'No messages yet'}
                      </p>
                      <small className="fb-chat-time">
                        {formatChatTime(conv.lastmessage?.created || conv.created)}
                      </small>
                    </div>
                  </div>
                  {isUnread && <span className="fb-unread-dot" aria-label="Unread message" />}
                </button>
              );
            })
          )}
        </div>

        {suggestedContacts.length > 0 && (
          <div className="fb-chat-contacts">
            <p className="fb-widget-section-label">Start a new chat</p>
            <div className="fb-chat-contact-list">
              {suggestedContacts.slice(0, 6).map((contact) => (
                <button
                  key={contact.id}
                  type="button"
                  className="fb-mini-course-btn"
                  onClick={() => startNewChatWith(contact)}
                >
                  <UserAvatar
                    name={contact.username}
                    avatar={contact.avatar}
                    role={contact.role || 'HV'}
                    size="sm"
                    ariaHidden
                  />
                  <span className="fb-mini-course-name">
                    {contact.username || 'SkillSocial User'}
                  </span>
                  {contact.role && (
                    <span className={`author-role-tag role-${contact.role.toLowerCase()}`}>
                      {contact.role === 'GV' ? 'Teacher' : 'Student'}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </aside>

      {/* Right Pane: Active Message Thread */}
      <div className="fb-chat-main">
        {!activePartner ? (
          <div className="fb-chat-placeholder">
            <div className="fb-chat-empty-inner">
              <span className="fb-chat-empty-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                </svg>
              </span>
              <h3>Your messages</h3>
              <p className="helper">
                Select a conversation or start a new chat with your teacher or student.
              </p>
            </div>
          </div>
        ) : (
          <>
            <header className="fb-chat-thread-head">
              <div className="fb-chat-thread-partner">
                <button
                  type="button"
                  className="avatar-btn-wrap"
                  onClick={() => onOpenProfile?.(activePartner.id)}
                  title="View profile"
                >
                  <UserAvatar
                    name={activePartner.username}
                    avatar={activePartner.avatar}
                    role={activePartnerRole || 'HV'}
                    size="md"
                  />
                </button>
                <div>
                  <div className="fb-post-name-line">
                    <button
                      type="button"
                      className="author-link-btn"
                      onClick={() => onOpenProfile?.(activePartner.id)}
                    >
                      {activePartner.username || 'SkillSocial User'}
                    </button>
                    {activePartnerRole && (
                      <span
                        className={`author-role-tag role-${activePartnerRole.toLowerCase()}`}
                      >
                        {activePartnerRole === 'GV' ? 'Teacher' : 'Student'}
                      </span>
                    )}
                  </div>
                  <small className="helper">
                    {isBlocked ? 'Messaging unavailable (blocked)' : 'Direct 1-on-1 chat'}
                  </small>
                </div>
              </div>

              {selectedConversationId && (
                <div className="fb-post-menu-wrap">
                  <button
                    type="button"
                    className="fb-more-btn"
                    aria-label="Conversation actions"
                    aria-expanded={conversationMenuOpen}
                    onClick={() => setConversationMenuOpen((open) => !open)}
                  >
                    •••
                  </button>
                  {conversationMenuOpen && (
                    <div
                      className="fb-dropdown-menu"
                      role="menu"
                      aria-label="Conversation actions menu"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        className="danger"
                        disabled={deletingConversation}
                        onClick={() => void handleDeleteConversation()}
                      >
                        {deletingConversation ? 'Deleting…' : 'Delete Conversation'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </header>

            {error && (
              <div className="alert error fb-chat-alert" role="alert">
                {error}
              </div>
            )}

            <div className="fb-chat-messages" ref={messagesContainerRef}>
              {loadingThread ? (
                <p className="helper fb-chat-empty-note">Loading messages…</p>
              ) : messages.length === 0 ? (
                <div className="fb-chat-empty-thread">
                  <p className="helper">
                    No messages yet with <strong>{activePartner.username}</strong>.
                    {isBlocked ? ' Messaging is unavailable.' : ' Send a message below to start the conversation.'}
                  </p>
                </div>
              ) : (
                messages.map((msg, idx) => {
                  const isMine = msg.sender.id === session.id;
                  const prev = idx > 0 ? messages[idx - 1] : null;
                  const next = idx < messages.length - 1 ? messages[idx + 1] : null;
                  const curDay = dateDayKey(msg.created);
                  const prevDay = prev ? dateDayKey(prev.created) : '';
                  const nextDay = next ? dateDayKey(next.created) : '';
                  const showDateDivider = Boolean(curDay) && curDay !== prevDay;
                  const isSameSenderAsPrev =
                    Boolean(prev) && prev!.sender.id === msg.sender.id && !showDateDivider;
                  const isSameSenderAsNext =
                    Boolean(next) && next!.sender.id === msg.sender.id && curDay === nextDay;
                  const showPartnerAvatar = !isMine && !isSameSenderAsNext;
                  const menuOpen = openMessageMenuId === msg.messageId;

                  return (
                    <div key={msg.messageId} className="fb-msg-block">
                      {showDateDivider && (
                        <div className="fb-chat-date-divider" role="separator">
                          <span>{formatDateSeparator(msg.created)}</span>
                        </div>
                      )}
                      <div
                        className={`fb-msg-row ${isMine ? 'sent' : 'received'} ${
                          isSameSenderAsPrev ? 'grouped' : ''
                        }`}
                      >
                        {!isMine && (
                          <span
                            className={`fb-msg-avatar-slot ${showPartnerAvatar ? '' : 'hidden'}`}
                            aria-hidden="true"
                          >
                            {showPartnerAvatar && (
                              <UserAvatar
                                name={activePartner.username}
                                avatar={activePartner.avatar}
                                role={activePartnerRole || 'HV'}
                                size="xs"
                                ariaHidden
                              />
                            )}
                          </span>
                        )}
                        {isMine && (
                          <div className="fb-msg-actions-wrap">
                            <button
                              type="button"
                              className="fb-msg-menu-btn"
                              aria-label="Message actions"
                              aria-expanded={menuOpen}
                              disabled={deletingMessageId === msg.messageId}
                              onClick={() =>
                                setOpenMessageMenuId((cur) =>
                                  cur === msg.messageId ? null : msg.messageId,
                                )
                              }
                            >
                              •••
                            </button>
                            {menuOpen && (
                              <div
                                className="fb-dropdown-menu fb-msg-dropdown"
                                role="menu"
                                aria-label="Message actions menu"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="danger"
                                  disabled={deletingMessageId === msg.messageId}
                                  onClick={() => void handleDeleteMessage(msg.messageId)}
                                >
                                  {deletingMessageId === msg.messageId ? 'Deleting…' : 'Delete'}
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        <div className={`fb-msg-bubble ${isMine ? 'sent' : 'received'}`}>
                          <p>{msg.message}</p>
                          <div className="fb-msg-meta">
                            <span>{formatMessageClock(msg.created)}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {isBlocked ? (
              <div className="fb-chat-blocked-banner" role="status">
                <strong>Messaging disabled:</strong> You cannot send messages in this conversation
                because one of you has blocked the other.
              </div>
            ) : (
              <form className="fb-chat-composer" onSubmit={handleSend}>
                <EmoticonBar compact onInsert={insertEmoticon} />
                <div className="fb-chat-input-row">
                  <input
                    type="text"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder={`Message ${activePartner.username || 'user'}…`}
                    disabled={sending}
                    aria-label="Write a message"
                  />
                  <button
                    type="submit"
                    className="primary small-btn fb-send-btn"
                    disabled={sending || !draft.trim()}
                  >
                    {sending ? 'Sending…' : 'Send'}
                  </button>
                </div>
              </form>
            )}
          </>
        )}
      </div>
    </section>
  );
}
