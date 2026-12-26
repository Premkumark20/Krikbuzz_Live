"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Lock, MessageSquare, Send } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useViewportSentinel } from "@/hooks/useViewportSentinel";
import { ChatMessageDTO } from "@/types/cricket";

interface FanChatPanelProps {
  matchId: string;
  messages: ChatMessageDTO[];
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  onMessagePosted?: (message: ChatMessageDTO) => void;
}

type ChatFilter = "all" | "mine" | "others";

export function FanChatPanel({
  matchId,
  messages,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  onMessagePosted,
}: FanChatPanelProps) {
  const { user, token } = useAuth();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ChatFilter>("all");
  const listRef = useRef<HTMLDivElement | null>(null);
  const [scrollReady, setScrollReady] = useState(false);
  const prevScrollHeightRef = useRef<number | null>(null);

  const handleLoadMore = () => {
    if (listRef.current) {
      prevScrollHeightRef.current = listRef.current.scrollHeight;
    }
    onLoadMore?.();
  };

  const topSentinelRef = useViewportSentinel({
    enabled: Boolean(scrollReady && hasMore && !loadingMore && onLoadMore),
    onIntersect: handleLoadMore,
    rootRef: listRef,
  });
  const lastNewestIdRef = useRef<string | null>(null);

  const myCount = useMemo(
    () => (user ? messages.filter((m) => m.userId === user.id).length : 0),
    [messages, user]
  );
  const otherCount = useMemo(
    () => (user ? messages.filter((m) => m.userId !== user.id).length : messages.length),
    [messages, user]
  );

  const visibleMessages = useMemo(() => {
    if (filter === "mine" && user) {
      return messages.filter((m) => m.userId === user.id);
    }
    if (filter === "others" && user) {
      return messages.filter((m) => m.userId !== user.id);
    }
    return messages;
  }, [messages, filter, user]);

  useEffect(() => {
    const el = listRef.current;
    const newestId = visibleMessages[visibleMessages.length - 1]?.id ?? null;

    if (el && prevScrollHeightRef.current !== null) {
      // Preserve viewport position when prepending older messages at top
      const delta = el.scrollHeight - prevScrollHeightRef.current;
      if (delta > 0) {
        el.scrollTop += delta;
      }
      prevScrollHeightRef.current = null;
    } else if (el && newestId && newestId !== lastNewestIdRef.current) {
      el.scrollTop = el.scrollHeight;
    }

    lastNewestIdRef.current = newestId;
    if (!scrollReady && visibleMessages.length > 0) {
      setScrollReady(true);
    }
  }, [visibleMessages, scrollReady]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;

    setError(null);
    setSending(true);
    try {
      const res = await fetch(
        `/api/matches/${encodeURIComponent(matchId)}/chat`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ text: trimmed }),
        }
      );

      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: ChatMessageDTO;
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to send message");
      }
      if (data.message && onMessagePosted) {
        onMessagePosted(data.message);
      }
      setText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Message could not be sent");
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Real-time fan chat"
      className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-base font-bold text-white">Fan Chat</h2>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setFilter("all")}
            className={`rounded-md px-2 py-1 font-medium transition ${
              filter === "all"
                ? "bg-emerald-500 text-slate-950"
                : "text-slate-400 hover:text-white"
            }`}
          >
            All ({messages.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter("mine")}
            className={`rounded-md px-2 py-1 font-medium transition ${
              filter === "mine"
                ? "bg-emerald-500 text-slate-950"
                : "text-slate-400 hover:text-white"
            }`}
          >
            My Chats ({myCount})
          </button>
          <button
            type="button"
            onClick={() => setFilter("others")}
            className={`rounded-md px-2 py-1 font-medium transition ${
              filter === "others"
                ? "bg-emerald-500 text-slate-950"
                : "text-slate-400 hover:text-white"
            }`}
          >
            Others ({otherCount})
          </button>
        </div>
      </div>

      {/* Chat message feed container */}
      <div
        ref={listRef}
        className="flex h-64 flex-col space-y-2.5 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60 p-3"
      >
        {hasMore && (
          <div ref={topSentinelRef} className="pb-1 text-center">
            {loadingMore ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                Loading older chat...
              </span>
            ) : (
              <button
                type="button"
                onClick={() => onLoadMore?.()}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-emerald-400 transition hover:border-emerald-400"
              >
                Load older messages
              </button>
            )}
          </div>
        )}

        {visibleMessages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center text-xs text-slate-400">
            <p>
              {filter === "mine"
                ? "You haven't sent a chat message yet."
                : filter === "others"
                  ? "No messages from other fans yet."
                  : "No messages yet. Start the match conversation!"}
            </p>
            {!user && (
              <div className="mt-4 flex flex-col items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-900/90 px-4 py-3">
                <div className="flex items-center gap-1.5 text-xs text-slate-300">
                  <Lock className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Sign in to send messages and track your fan chats.</span>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href="/login"
                    className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
                  >
                    Log in
                  </Link>
                  <Link
                    href="/signup"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500 hover:text-white"
                  >
                    Sign up
                  </Link>
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {visibleMessages.map((m) => {
              const isMine = Boolean(user && m.userId === user.id);
              return (
                <div
                  key={m.id}
                  className={`flex ${isMine ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm ${
                      isMine
                        ? "rounded-br-sm border border-emerald-500/30 bg-emerald-500/15 text-emerald-50"
                        : "rounded-bl-sm border border-slate-800 bg-slate-900 text-slate-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-[11px]">
                      <span
                        className={`font-semibold ${
                          isMine ? "text-emerald-300" : "text-sky-400"
                        }`}
                      >
                        {isMine ? "You (Sent)" : m.userName}
                      </span>
                      <time suppressHydrationWarning className="text-slate-500">
                        {new Date(m.createdAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                    </div>
                    <p className="mt-1 break-words leading-snug">{m.text}</p>
                  </div>
                </div>
              );
            })}
            {!user && (
              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2.5 text-xs">
                <span className="text-slate-300">
                  Log in to join the live fan chat.
                </span>
                <div className="flex items-center gap-2">
                  <Link
                    href="/login"
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
                  >
                    Log in
                  </Link>
                  <Link
                    href="/signup"
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-slate-500"
                  >
                    Sign up
                  </Link>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
          {error}
        </p>
      )}

      {user && (
        <form onSubmit={handleSend} className="mt-3 flex gap-2">
          <label htmlFor="chat-input" className="sr-only">
            Chat message
          </label>
          <input
            id="chat-input"
            type="text"
            value={text}
            maxLength={400}
            onChange={(e) => setText(e.target.value)}
            placeholder="Send message to live fan chat..."
            className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !text.trim()}
            aria-label="Send chat message"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="h-4 w-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{sending ? "Sending" : "Send"}</span>
          </button>
        </form>
      )}
    </section>
  );
}
