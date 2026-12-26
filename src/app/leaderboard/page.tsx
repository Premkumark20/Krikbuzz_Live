"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { LeaderboardTable } from "@/components/leaderboard/LeaderboardTable";
import { resolveWebSocketUrl, safeCloseWebSocket } from "@/hooks/useMatchLive";
import { LeaderboardEntry, WebSocketServerEvent } from "@/types/cricket";

const PAGE_SIZE = 10;

export default function LeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setSyncing(true);
    try {
      const res = await fetch(
        `/api/matches/demo/leaderboard?limit=${PAGE_SIZE}&offset=0`
      );
      if (!res.ok) throw new Error("Failed to load leaderboard");
      const data = (await res.json()) as {
        leaderboard: LeaderboardEntry[];
        total?: number;
        hasMore?: boolean;
      };
      setEntries(data.leaderboard);
      setTotalCount(data.total ?? data.leaderboard.length);
      setHasMore(Boolean(data.hasMore));
      setError(null);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : "Error loading leaderboard");
      }
    } finally {
      if (!silent) setLoading(false);
      setSyncing(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/matches/demo/leaderboard?limit=${PAGE_SIZE}&offset=${entries.length}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        leaderboard: LeaderboardEntry[];
        total?: number;
        hasMore?: boolean;
      };
      setEntries((prev) => [...prev, ...data.leaderboard]);
      setTotalCount(data.total ?? entries.length + data.leaderboard.length);
      setHasMore(Boolean(data.hasMore));
    } catch {
      // Ignore transient offline errors
    } finally {
      setLoadingMore(false);
    }
  }, [entries.length, hasMore, loadingMore]);

  useEffect(() => {
    void load(false);

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    let lastKnownSeq = 0;
    let attempt = 0;

    const connect = () => {
      if (closed) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;

      ws = new WebSocket(resolveWebSocketUrl("demo", lastKnownSeq));
      ws.onopen = () => {
        attempt = 0;
      };
      ws.onmessage = (evt) => {
        try {
          const event = JSON.parse(String(evt.data)) as WebSocketServerEvent;
          if (event.type === "ball") {
            lastKnownSeq = Math.max(lastKnownSeq, event.seq);
          } else if (
            event.type === "prediction_scored" ||
            event.type === "prediction_submitted"
          ) {
            void load(true);
          }
        } catch {
          // Ignore malformed frame
        }
      };
      ws.onclose = () => {
        if (!closed) {
          const delayMs = Math.min(2000 * 2 ** attempt, 30000);
          attempt += 1;
          reconnectTimer = setTimeout(connect, delayMs);
        }
      };
      ws.onerror = () => ws?.close();
    };

    let initialConnectTimer: ReturnType<typeof setTimeout> | null = null;
    void fetch("/api/matches")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { matches?: Array<{ id: string; latestSeq: number }> } | null) => {
        const demo = data?.matches?.find((m) => m.id === "demo");
        lastKnownSeq = demo?.latestSeq ?? 0;
      })
      .catch(() => undefined)
      .finally(() => {
        if (!closed) {
          initialConnectTimer = setTimeout(connect, 50);
        }
      });

    return () => {
      closed = true;
      if (initialConnectTimer) clearTimeout(initialConnectTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      safeCloseWebSocket(ws);
    };
  }, [load]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <Link
          href="/matches/demo"
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-emerald-400 transition hover:border-emerald-400 hover:text-emerald-300"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Live Match
        </Link>
        <button
          type="button"
          disabled={syncing}
          onClick={() => void load(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          {syncing ? "Syncing..." : "Sync Now"}
        </button>
      </div>

      <LeaderboardTable
        entries={entries}
        totalCount={totalCount}
        loading={loading}
        loadingMore={loadingMore}
        hasMore={hasMore}
        onLoadMore={() => void loadMore()}
        error={error}
      />
    </div>
  );
}
