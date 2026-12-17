import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowUp,
  History,
  Link2,
  Pencil,
  Plus,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { api, streamChat } from '../api';
import type { ChatMessage as ChatMsg, ChatMode, Conversation, ConversationSummary } from '../api/types';
import { errMsg, useAsync } from '../hooks/useAsync';
import { ChatMessage } from '../components/ChatMessage';
import { useToast } from '../components/Toast';
import { Skeleton } from '../components/ui';

const MODES: { id: ChatMode; label: string; hint: string }[] = [
  { id: 'explain', label: 'Explain', hint: 'Intuition, approach, dry run, code, complexity' },
  { id: 'hints', label: 'Hints', hint: 'One progressive hint at a time' },
  { id: 'debug', label: 'Debug', hint: 'Find bugs or bottlenecks and minimal fix' },
  { id: 'interview', label: 'Interview', hint: 'Mock interviewer — one question at a time' },
];

export function DoubtSolver() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();

  const linkedItemIdParam = searchParams.get('itemId');

  const statusQ = useAsync((sig) => api.aiStatus(sig), []);
  const convsQ = useAsync((sig) => api.conversations(sig), []);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [mode, setMode] = useState<ChatMode>('explain');
  const [linkedItem, setLinkedItem] = useState<{ _id: string; title: string; trackKey: string } | null>(null);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
  const [editingTitleVal, setEditingTitleVal] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!linkedItemIdParam) return;
    api
      .item(linkedItemIdParam)
      .then((res) => {
        setActiveId(null);
        setMessages([]);
        setLinkedItem({ _id: res.item._id, title: res.item.title, trackKey: res.item.trackKey });
      })
      .catch(() => {});
  }, [linkedItemIdParam]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [input]);

  const openConversation = async (c: ConversationSummary) => {
    abortRef.current?.abort();
    setStreaming(false);
    setStreamError(null);
    setActiveId(c._id);
    setHistoryOpen(false);
    try {
      const full: Conversation = await api.conversation(c._id);
      setMessages(full.messages);
      setMode(full.mode || 'explain');
      setLinkedItem(full.item);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const startNewChat = () => {
    abortRef.current?.abort();
    setStreaming(false);
    setStreamError(null);
    setActiveId(null);
    setMessages([]);
    setLinkedItem(null);
    if (linkedItemIdParam) {
      const next = new URLSearchParams(searchParams);
      next.delete('itemId');
      setSearchParams(next, { replace: true });
    }
  };

  const deleteConv = async (id: string) => {
    try {
      await api.deleteConversation(id);
      if (activeId === id) startNewChat();
      await convsQ.reload(true);
      toast.info('Chat deleted');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const saveRename = async (id: string) => {
    if (!editingTitleVal.trim()) {
      setEditingTitleId(null);
      return;
    }
    try {
      await api.renameConversation(id, editingTitleVal.trim());
      await convsQ.reload(true);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setEditingTitleId(null);
    }
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || streaming || !statusQ.data?.enabled) return;

    setInput('');
    setStreamError(null);
    setStreaming(true);

    const tempUser: ChatMsg = {
      _id: `temp-u-${Date.now()}`,
      role: 'user',
      content: text,
      at: new Date().toISOString(),
      feedback: null,
    };
    const tempAsstId = `temp-a-${Date.now()}`;
    const tempAsst: ChatMsg = {
      _id: tempAsstId,
      role: 'assistant',
      content: '',
      at: new Date().toISOString(),
      feedback: null,
    };

    setMessages((prev) => [...prev, tempUser, tempAsst]);

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    let resolvedConvId = activeId;

    await streamChat(
      {
        conversationId: activeId,
        itemId: linkedItem?._id ?? null,
        mode,
        message: text,
      },
      {
        onMeta: (meta) => {
          resolvedConvId = meta.conversationId;
          setActiveId(meta.conversationId);
        },
        onDelta: (delta) => {
          setMessages((prev) =>
            prev.map((m) => (m._id === tempAsstId ? { ...m, content: m.content + delta } : m)),
          );
        },
        onError: (msg) => {
          setStreamError(msg);
          setMessages((prev) => prev.filter((m) => m._id !== tempAsstId || m.content.length > 0));
        },
        onDone: ({ conversationId, assistantMessageId }) => {
          if (assistantMessageId) {
            setMessages((prev) =>
              prev.map((m) => (m._id === tempAsstId ? { ...m, _id: assistantMessageId } : m)),
            );
          }
          setActiveId(conversationId);
        },
      },
      ctrl.signal,
    );

    setStreaming(false);
    abortRef.current = null;
    if (resolvedConvId) convsQ.reload(true);
  };

  const handleFeedback = async (msgId: string, fb: 'up' | 'down' | null) => {
    if (!activeId) return;
    setMessages((prev) => prev.map((m) => (m._id === msgId ? { ...m, feedback: fb } : m)));
    try {
      await api.feedback(activeId, msgId, fb);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const aiOn = statusQ.data?.enabled ?? false;

  return (
    <div className="mx-auto flex h-[calc(100vh-8rem)] max-w-3xl flex-col sm:h-[calc(100vh-6rem)]">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((o) => !o)}
            className="btn-outline px-2.5 py-1 text-xs"
          >
            <History className="h-3.5 w-3.5 text-muted" />
            History {convsQ.data?.length ? `(${convsQ.data.length})` : ''}
          </button>
          <button type="button" onClick={startNewChat} className="btn-ghost px-2.5 py-1 text-xs">
            <Plus className="h-3.5 w-3.5" /> New chat
          </button>
        </div>

        <div className="flex items-center gap-2">
          {linkedItem && (
            <span className="chip border-line bg-card2 text-fg">
              <Link2 className="h-3 w-3 text-muted" />
              <Link to={`/tracks/${linkedItem.trackKey}?item=${linkedItem._id}`} className="max-w-44 truncate hover:text-primary">
                {linkedItem.title}
              </Link>
              <button type="button" onClick={() => setLinkedItem(null)} aria-label="Unlink item">
                <X className="h-3 w-3 text-muted" />
              </button>
            </span>
          )}
          {statusQ.data && (
            <span className="hidden font-mono text-[11px] text-muted sm:inline">{statusQ.data.model}</span>
          )}
        </div>
      </div>

      {historyOpen && (
        <div className="card mb-3 max-h-52 overflow-y-auto p-1.5">
          {convsQ.loading && !convsQ.data ? (
            <Skeleton className="h-10" />
          ) : (convsQ.data?.length ?? 0) === 0 ? (
            <div className="p-3 text-center text-xs text-muted">No saved chats.</div>
          ) : (
            convsQ.data!.map((c) => (
              <div
                key={c._id}
                className={`group flex items-center gap-1 rounded px-2.5 py-1.5 text-xs transition ${
                  activeId === c._id ? 'bg-card2 font-medium text-fg' : 'hover:bg-card2/60'
                }`}
              >
                {editingTitleId === c._id ? (
                  <form
                    className="flex flex-1 gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      saveRename(c._id);
                    }}
                  >
                    <input
                      autoFocus
                      value={editingTitleVal}
                      onChange={(e) => setEditingTitleVal(e.target.value)}
                      onBlur={() => saveRename(c._id)}
                      className="input py-0.5 text-xs"
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => openConversation(c)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-medium">{c.title}</div>
                    <div className="truncate text-[11px] text-muted">{c.preview || c.mode}</div>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingTitleId(c._id);
                    setEditingTitleVal(c.title);
                  }}
                  aria-label="Rename chat"
                  className="hidden rounded p-1 text-muted hover:text-fg group-hover:inline-flex"
                >
                  <Pencil className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteConv(c._id)}
                  aria-label="Delete chat"
                  className="hidden rounded p-1 text-muted hover:text-red-600 group-hover:inline-flex"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {statusQ.data && !statusQ.data.enabled && (
        <div className="mb-3 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Add <code className="font-mono">NEBIUS_API_KEY</code> to <code className="font-mono">server/.env</code> and
            restart to enable AI chat.
          </span>
        </div>
      )}

      <div className="flex-1 space-y-5 overflow-y-auto px-1 py-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <h1 className="text-base font-semibold">Ask AI</h1>
            <p className="mt-1 max-w-sm text-xs text-muted">
              Choose Explain, Hints, Debug, or Interview below. Link any problem from its drawer to include context.
            </p>
            {linkedItem && (
              <p className="mt-2 font-mono text-xs text-primary">Context: {linkedItem.title}</p>
            )}
          </div>
        ) : (
          messages.map((m, idx) => (
            <ChatMessage
              key={m._id}
              message={m}
              streaming={streaming && idx === messages.length - 1 && m.role === 'assistant'}
              onFeedback={(fb) => handleFeedback(m._id, fb)}
            />
          ))
        )}

        {streamError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-300">
            {streamError}
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Crisp minimal composer */}
      <div className="card mt-2 p-2.5">
        <textarea
          ref={textareaRef}
          rows={1}
          maxLength={4000}
          disabled={!aiOn || streaming}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder={aiOn ? `Message (${mode} mode)…` : 'Configure NEBIUS_API_KEY to chat'}
          className="max-h-44 min-h-[38px] w-full resize-none bg-transparent px-1.5 py-1 text-[13.5px] text-fg placeholder:text-muted/75 focus:outline-none"
        />

        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
          <div className="inline-flex overflow-hidden rounded-md border border-line bg-card text-xs">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                title={m.hint}
                onClick={() => setMode(m.id)}
                className={`px-2.5 py-1 font-medium transition ${
                  mode === m.id
                    ? 'border border-primary bg-primary-soft/50 text-fg'
                    : 'text-muted hover:bg-card2 hover:text-fg'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {streaming ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="btn-danger px-2.5 py-1 text-xs"
            >
              <Square className="h-3 w-3" /> Stop
            </button>
          ) : (
            <button
              type="button"
              disabled={!aiOn || !input.trim()}
              onClick={handleSend}
              className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-white transition hover:bg-primary-hover disabled:opacity-40"
              aria-label="Send message"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
