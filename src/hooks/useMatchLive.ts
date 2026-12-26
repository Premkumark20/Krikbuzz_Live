"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { applyBallToMatchSummary } from "@/lib/cricket/engine";
import {
  BallRecord,
  ChatMessageDTO,
  InningsSummaryDTO,
  MatchSummaryDTO,
  WebSocketServerEvent,
} from "@/types/cricket";

export type WsConnectionStatus = "connecting" | "live" | "reconnecting" | "offline";

export function safeCloseWebSocket(ws: WebSocket | null): void {
  if (!ws) return;
  if (ws.readyState === WebSocket.CONNECTING) {
    ws.onopen = () => ws.close();
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
    return;
  }
  if (ws.readyState === WebSocket.OPEN) {
    ws.close();
  }
}

export function resolveWebSocketUrl(matchId: string, sinceSeq: number): string {
  const configured = process.env.NEXT_PUBLIC_WEBSOCKET_URL?.trim();
  if (configured) {
    const base = configured.replace(/\/$/, "");
    const separator = base.includes("?") ? "&" : "?";
    return `${base}${separator}matchId=${encodeURIComponent(matchId)}&since=${sinceSeq}`;
  }

  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  // In local dev (Next on :3000 + WS worker on :3001), target wsPort explicitly;
  // in unified production deployments, connect same-origin on window.location.host.
  if (window.location.port === "3000") {
    const wsPort = process.env.NEXT_PUBLIC_WS_PORT?.trim() || "3001";
    return `${protocol}//${window.location.hostname}:${wsPort}/ws?matchId=${encodeURIComponent(
      matchId
    )}&since=${sinceSeq}`;
  }

  return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(
    matchId
  )}&since=${sinceSeq}`;
}

export function useMatchLive(matchId: string) {
  const [match, setMatch] = useState<MatchSummaryDTO | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageDTO[]>([]);
  const [summaries, setSummaries] = useState<InningsSummaryDTO[]>([]);
  const [totalBalls, setTotalBalls] = useState(0);
  const [hasMoreBalls, setHasMoreBalls] = useState(false);
  const [loadingMoreBalls, setLoadingMoreBalls] = useState(false);
  const [hasMoreChat, setHasMoreChat] = useState(false);
  const [loadingMoreChat, setLoadingMoreChat] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>("connecting");
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [lastScoredOverKey, setLastScoredOverKey] = useState<string | null>(null);

  const lastSeqRef = useRef(0);
  const gapFillingRef = useRef(false);
  const mountedRef = useRef(true);
  const offlineStorageKey = `krikbuzz_offline_${matchId}`;

  const mergeIncomingBalls = useCallback((incoming: BallRecord[]) => {
    if (incoming.length === 0) return;
    const sortedIncoming = [...incoming].sort((a, b) => a.seq - b.seq);

    setBalls((prev) => {
      const bySeq = new Map<number, BallRecord>();
      for (const b of prev) bySeq.set(b.seq, b);
      let newAdditions = 0;
      for (const b of sortedIncoming) {
        const existing = bySeq.get(b.seq);
        if (!existing) newAdditions += 1;
        bySeq.set(b.seq, {
          ...b,
          commentary: b.commentary ?? existing?.commentary ?? null,
        });
      }
      if (newAdditions > 0) {
        setTotalBalls((t) => t + newAdditions);
      }
      const next = Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);
      const maxSeq = next[next.length - 1]?.seq ?? 0;
      if (maxSeq > lastSeqRef.current) {
        lastSeqRef.current = maxSeq;
      }
      return next;
    });

    setMatch((prev) => {
      if (!prev) return prev;
      let updated = prev;
      for (const b of sortedIncoming) {
        updated = applyBallToMatchSummary(updated, b);
      }
      return updated;
    });
  }, []);

  const fetchMissingBalls = useCallback(
    async (since: number) => {
      if (gapFillingRef.current) return;
      gapFillingRef.current = true;
      try {
        const res = await fetch(
          `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`
        );
        if (res.ok) {
          const data = (await res.json()) as { balls: BallRecord[] };
          mergeIncomingBalls(data.balls);
        }
      } catch {
        // Retry on next reconnect
      } finally {
        gapFillingRef.current = false;
      }
    },
    [matchId, mergeIncomingBalls]
  );

  const loadOlderBalls = useCallback(async () => {
    if (loadingMoreBalls || !hasMoreBalls || balls.length === 0) return;
    const oldestSeq = balls[0]!.seq;
    setLoadingMoreBalls(true);
    try {
      const res = await fetch(
        `/api/matches/${encodeURIComponent(matchId)}/balls?beforeSeq=${oldestSeq}&limit=10`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        balls: BallRecord[];
        hasMore: boolean;
      };
      setHasMoreBalls(data.hasMore);
      if (data.balls.length > 0) {
        setBalls((prev) => {
          const bySeq = new Map<number, BallRecord>();
          for (const b of data.balls) bySeq.set(b.seq, b);
          for (const b of prev) bySeq.set(b.seq, b);
          return Array.from(bySeq.values()).sort((a, b) => a.seq - b.seq);
        });
      }
    } catch {
      // Ignore transient offline errors
    } finally {
      setLoadingMoreBalls(false);
    }
  }, [matchId, balls, hasMoreBalls, loadingMoreBalls]);

  const loadOlderChat = useCallback(async () => {
    if (loadingMoreChat || !hasMoreChat || chatMessages.length === 0) return;
    const oldestIso = chatMessages[0]!.createdAt;
    setLoadingMoreChat(true);
    try {
      const res = await fetch(
        `/api/matches/${encodeURIComponent(
          matchId
        )}/chat?before=${encodeURIComponent(oldestIso)}&limit=15`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        messages: ChatMessageDTO[];
        hasMore: boolean;
      };
      setHasMoreChat(data.hasMore);
      if (data.messages.length > 0) {
        setChatMessages((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const older = data.messages.filter((m) => !seen.has(m.id));
          return [...older, ...prev];
        });
      }
    } catch {
      // Ignore transient offline errors
    } finally {
      setLoadingMoreChat(false);
    }
  }, [matchId, chatMessages, hasMoreChat, loadingMoreChat]);

  const loadInitialMatch = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setLoading(true);
      }
      setError(null);
      try {
        // Fetch ONLY the initial viewport slice (10 balls + 15 chat messages)
        const res = await fetch(
          `/api/matches/${encodeURIComponent(matchId)}?ballLimit=10&chatLimit=15`
        );
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(body.error || "Failed to load match");
        }
        const data = (await res.json()) as {
          match: MatchSummaryDTO;
          balls: BallRecord[];
          chatMessages: ChatMessageDTO[];
          summaries: InningsSummaryDTO[];
          totalBalls?: number;
          hasMoreBalls?: boolean;
          hasMoreChat?: boolean;
        };

        if (!mountedRef.current) return;
        setMatch(data.match);
        setBalls(data.balls);
        setChatMessages(data.chatMessages);
        setSummaries(data.summaries);
        setTotalBalls(data.totalBalls ?? data.balls.length);
        setHasMoreBalls(Boolean(data.hasMoreBalls));
        setHasMoreChat(Boolean(data.hasMoreChat));
        setIsOfflineSnapshot(false);
        setCachedAt(null);
        lastSeqRef.current =
          data.balls.length > 0
            ? data.balls[data.balls.length - 1]!.seq
            : data.match.latestSeq;

        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(
              offlineStorageKey,
              JSON.stringify({
                match: data.match,
                balls: data.balls,
                summaries: data.summaries,
                savedAt: new Date().toISOString(),
              })
            );
          } catch {
            // Ignore quota errors
          }
        }
      } catch (err) {
        if (mountedRef.current && !options?.silent) {
          if (typeof window !== "undefined") {
            try {
              const raw = window.localStorage.getItem(offlineStorageKey);
              if (raw) {
                const cached = JSON.parse(raw) as {
                  match: MatchSummaryDTO;
                  balls: BallRecord[];
                  summaries: InningsSummaryDTO[];
                  savedAt: string;
                };
                setMatch(cached.match);
                setBalls(cached.balls);
                setSummaries(cached.summaries || []);
                setTotalBalls(cached.balls.length);
                setIsOfflineSnapshot(true);
                setCachedAt(cached.savedAt);
                setWsStatus("offline");
                return;
              }
            } catch {
              // Ignore invalid cache
            }
          }
          setError(err instanceof Error ? err.message : "Unable to load match");
        }
      } finally {
        if (mountedRef.current && !options?.silent) {
          setLoading(false);
        }
      }
    },
    [matchId, offlineStorageKey]
  );

  const appendChatMessage = useCallback((message: ChatMessageDTO) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === message.id)) return prev;
      return [...prev, message];
    });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadInitialMatch();
    return () => {
      mountedRef.current = false;
    };
  }, [loadInitialMatch]);

  useEffect(() => {
    if (loading || error || !match?.id) return;
    if (match.status === "COMPLETED" && match.id !== "demo") {
      setWsStatus("offline");
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let closedByEffect = false;

    const connect = () => {
      if (closedByEffect || !mountedRef.current) return;
      setWsStatus(attempt === 0 ? "connecting" : "reconnecting");

      const url = resolveWebSocketUrl(matchId, lastSeqRef.current);
      ws = new WebSocket(url);

      ws.onopen = () => {
        attempt = 0;
        if (mountedRef.current) {
          setWsStatus("live");
        }
      };

      ws.onmessage = (msgEvent) => {
        if (!mountedRef.current) return;
        try {
          const event = JSON.parse(String(msgEvent.data)) as WebSocketServerEvent;

          if (event.type === "ball") {
            const expectedNext = lastSeqRef.current + 1;
            if (event.seq <= lastSeqRef.current) {
              return;
            }
            if (lastSeqRef.current > 0 && event.seq > expectedNext) {
              void fetchMissingBalls(lastSeqRef.current);
            }
            mergeIncomingBalls([event.ball]);
            return;
          }

          if (event.type === "commentary") {
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === event.ballSeq ? { ...b, commentary: event.text } : b
              )
            );
            return;
          }

          if (event.type === "chat") {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === event.message.id)) return prev;
              return [...prev, event.message];
            });
            return;
          }

          if (
            event.type === "prediction_scored" ||
            event.type === "prediction_submitted"
          ) {
            setLastScoredOverKey(
              event.type === "prediction_scored"
                ? `${event.innings}:${event.overNumber}:${event.actualBucket}`
                : `sub:${event.innings}:${event.overNumber}:${Date.now()}`
            );
            return;
          }

          if (event.type === "innings_summary") {
            setSummaries((prev) => {
              if (prev.some((s) => s.innings === event.summary.innings)) {
                return prev;
              }
              return [...prev, event.summary];
            });
            return;
          }

          if (event.type === "match_transition") {
            lastSeqRef.current = 0;
            void loadInitialMatch({ silent: true });
          }
        } catch {
          // Ignore malformed frame safely
        }
      };

      ws.onclose = () => {
        if (closedByEffect || !mountedRef.current) return;
        setWsStatus("reconnecting");
        const delayMs = Math.min(1000 * 2 ** attempt, 15000);
        attempt += 1;
        reconnectTimer = setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const initialConnectTimer = setTimeout(connect, 50);

    return () => {
      closedByEffect = true;
      clearTimeout(initialConnectTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      safeCloseWebSocket(ws);
    };
  }, [loading, error, match?.id, match?.status, matchId, fetchMissingBalls, mergeIncomingBalls, loadInitialMatch]);

  // Keep offline snapshot updated cleanly
  useEffect(() => {
    if (!match || isOfflineSnapshot || typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        offlineStorageKey,
        JSON.stringify({
          match,
          balls: balls.slice(-15),
          summaries,
          savedAt: new Date().toISOString(),
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [match, balls, summaries, isOfflineSnapshot, offlineStorageKey]);

  return {
    match,
    balls,
    totalBalls,
    hasMoreBalls,
    loadingMoreBalls,
    loadOlderBalls,
    chatMessages,
    hasMoreChat,
    loadingMoreChat,
    loadOlderChat,
    summaries,
    loading,
    error,
    wsStatus,
    isOfflineSnapshot,
    cachedAt,
    lastScoredOverKey,
    appendChatMessage,
    reload: (silent = true) => loadInitialMatch({ silent }),
  };
}
