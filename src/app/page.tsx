"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Calendar,
  Clock,
  History,
  Radio,
  Shield,
  Trophy,
  Zap,
} from "lucide-react";
import { resolveWebSocketUrl, safeCloseWebSocket } from "@/hooks/useMatchLive";
import { MatchCardSkeleton } from "@/components/scoreboard/MatchCardSkeleton";
import { MatchSummaryDTO, WebSocketServerEvent } from "@/types/cricket";

function formatScheduledTime(iso?: string | null): string {
  if (!iso) return "Scheduled Soon";
  const dt = new Date(iso);
  const now = new Date();
  const isSameDay = dt.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const isTomorrow = dt.toDateString() === tomorrow.toDateString();

  const timeStr = dt.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (isSameDay) return `Today · ${timeStr}`;
  if (isTomorrow) return `Tomorrow · ${timeStr}`;
  const dayStr = dt.toLocaleDateString([], { month: "short", day: "numeric" });
  return `${dayStr} · ${timeStr}`;
}

function formatCompletedDateTime(iso?: string | null): string {
  if (!iso) return "Completed";
  const dt = new Date(iso);
  return dt.toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function summarizeCompletedResult(match: MatchSummaryDTO): string {
  const inn1 = match.innings1;
  const inn2 = match.innings2;
  if (!inn2) {
    return `${inn1.battingTeam} ${inn1.totalRuns}/${inn1.wickets} (${inn1.overs} ov)`;
  }
  if (inn2.totalRuns > inn1.totalRuns) {
    const wicketsLeft = Math.max(1, 10 - inn2.wickets);
    return `${inn2.battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}`;
  }
  if (inn1.totalRuns > inn2.totalRuns) {
    const margin = inn1.totalRuns - inn2.totalRuns;
    return `${inn1.battingTeam} won by ${margin} run${margin === 1 ? "" : "s"}`;
  }
  return "Match Tied";
}

export default function HomePage() {
  const [matches, setMatches] = useState<MatchSummaryDTO[]>([]);
  const [previousMatches, setPreviousMatches] = useState<MatchSummaryDTO[]>([]);
  const [totalPreviousCount, setTotalPreviousCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [wsLive, setWsLive] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<string | null>(null);

  const loadMatches = useCallback(async (silent = false): Promise<number> => {
    try {
      const [mainRes, prevRes] = await Promise.all([
        fetch("/api/matches"),
        fetch("/api/matches?status=COMPLETED&limit=2&offset=0"),
      ]);
      if (!mainRes.ok) throw new Error("Failed to load matches");
      const mainData = (await mainRes.json()) as { matches: MatchSummaryDTO[] };
      setMatches(mainData.matches);

      if (prevRes.ok) {
        const prevData = (await prevRes.json()) as {
          matches: MatchSummaryDTO[];
          total: number;
        };
        setPreviousMatches(prevData.matches.slice(0, 2));
        setTotalPreviousCount(prevData.total);
      }

      setLastSyncTime(new Date().toISOString());
      setError(null);
      const demo = mainData.matches.find((m) => m.id === "demo");
      return demo?.latestSeq ?? 0;
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : "Unable to load matches");
      }
      return 0;
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    let lastKnownSeq = 0;
    let attempt = 0;

    const connect = () => {
      if (closed) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setWsLive(false);
        return;
      }

      ws = new WebSocket(resolveWebSocketUrl("demo", lastKnownSeq));
      ws.onopen = () => {
        attempt = 0;
        setWsLive(true);
      };
      ws.onmessage = (evt) => {
        try {
          const event = JSON.parse(String(evt.data)) as WebSocketServerEvent;
          if (event.type === "ball") {
            lastKnownSeq = Math.max(lastKnownSeq, event.seq);
            void loadMatches(true);
          } else if (
            event.type === "prediction_scored" ||
            event.type === "prediction_submitted" ||
            event.type === "match_transition"
          ) {
            if (event.type === "match_transition") {
              lastKnownSeq = 0;
            }
            void loadMatches(true);
          }
        } catch {
          // Ignore malformed frame
        }
      };
      ws.onclose = () => {
        setWsLive(false);
        if (!closed) {
          const delayMs = Math.min(2000 * 2 ** attempt, 30000);
          attempt += 1;
          reconnectTimer = setTimeout(connect, delayMs);
        }
      };
      ws.onerror = () => ws?.close();
    };

    const handleOnline = () => {
      if (!closed && (!ws || ws.readyState === WebSocket.CLOSED)) {
        attempt = 0;
        connect();
      }
    };

    window.addEventListener("online", handleOnline);

    let initialConnectTimer: ReturnType<typeof setTimeout> | null = null;
    void loadMatches(false).then((seq) => {
      if (closed) return;
      lastKnownSeq = seq;
      initialConnectTimer = setTimeout(connect, 50);
    });

    return () => {
      closed = true;
      window.removeEventListener("online", handleOnline);
      if (initialConnectTimer) clearTimeout(initialConnectTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      safeCloseWebSocket(ws);
    };
  }, [loadMatches]);

  const demoMatch = matches.find((m) => m.id === "demo") ?? null;
  const liveMatches = matches.filter((m) => m.status === "LIVE");
  const upcomingMatches = matches.filter((m) => m.status === "UPCOMING").slice(0, 2);

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/30 p-6 sm:p-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300">
              <span className="live-dot h-2 w-2 rounded-full bg-emerald-400" />
              REAL-TIME MATCH CENTRE
            </div>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Every Ball. Zero Gaps. Grounded AI.
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-300 sm:text-base">
              Watch live cricket ball-by-ball updates over reconnect-safe WebSockets,
              predict runs every over, chat with fans, and ask grounded match questions.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href="/matches/demo"
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-emerald-400"
            >
              <Radio className="h-4 w-4" aria-hidden="true" />
              Open Live Match
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/leaderboard"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-sm font-semibold text-slate-200 transition hover:bg-slate-800"
            >
              <Trophy className="h-4 w-4 text-amber-400" aria-hidden="true" />
              Leaderboard
            </Link>
          </div>
        </div>
      </section>

      {/* Live Match */}
      <section aria-label="Live matches" className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-white">Live Match</h2>
          <span className="text-xs font-medium text-emerald-400">
            {wsLive ? "WebSocket Live Sync" : "Connecting Live Feed..."}
          </span>
        </div>

        {loading ? (
          <MatchCardSkeleton />
        ) : error ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-sm text-rose-300"
          >
            {error}
          </div>
        ) : liveMatches.length === 0 && demoMatch ? (
          <div className="rounded-2xl border border-amber-500/40 bg-slate-900/90 p-5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold uppercase tracking-wider text-amber-300">
                {demoMatch.title}
              </span>
              <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 font-semibold text-amber-300">
                COMPLETED · WAITING FOR NEXT MATCH
              </span>
            </div>
            <div className="mt-3 text-lg font-bold text-white">
              {demoMatch.innings1.battingTeam} {demoMatch.innings1.totalRuns}/
              {demoMatch.innings1.wickets} vs{" "}
              {demoMatch.innings2?.battingTeam ?? demoMatch.teamB}
              {demoMatch.innings2
                ? ` ${demoMatch.innings2.totalRuns}/${demoMatch.innings2.wickets}`
                : ""}
            </div>
            <p className="mt-1 text-xs font-medium text-emerald-400">
              {summarizeCompletedResult(demoMatch)}
            </p>
            <p className="mt-2 text-xs text-slate-300">
              {upcomingMatches[0]
                ? `Archiving final scorecard. Next live match (${upcomingMatches[0].teamA} vs ${upcomingMatches[0].teamB}) begins after a 10-second break.`
                : "Archiving final scorecard. Next live match begins in a few seconds."}
            </p>
            <div className="mt-4 flex justify-end">
              <Link
                href="/matches/demo"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                View Match Centre
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid gap-4">
            {liveMatches.map((match) => {
              const active = match.activeScoreboard;
              const updatedLabel = new Date(
                lastSyncTime || Date.now()
              ).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

              return (
                <div
                  key={match.id}
                  className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5 transition hover:border-emerald-500/50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      {match.title}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 px-2.5 py-0.5 text-xs font-semibold text-rose-300">
                      <span className="live-dot h-1.5 w-1.5 rounded-full bg-rose-400" />
                      {match.status}
                    </span>
                  </div>

                  <div className="mt-4 flex items-baseline justify-between gap-4">
                    <div>
                      <div className="text-xl font-bold text-white">
                        {active.battingTeam}
                      </div>
                      <div className="text-xs text-slate-400">
                        vs {active.bowlingTeam} · Innings {active.innings}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-3xl font-extrabold text-white">
                        {active.totalRuns}/{active.wickets}
                      </div>
                      <div className="text-xs font-semibold text-emerald-400">
                        {active.overs} ov · CRR {active.runRate.toFixed(2)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-slate-800 pt-3 text-xs text-slate-400">
                    <span>
                      Updated <time suppressHydrationWarning>{updatedLabel}</time>
                    </span>
                    <Link
                      href={`/matches/${match.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400"
                    >
                      Enter Match Centre
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Upcoming (strictly 2) & Previous Matches (shows 2 + conditional View All button) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="Upcoming matches" className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <h2 className="text-base font-bold text-white">Upcoming Matches</h2>
            </div>
            <span className="text-xs text-slate-400">Next 2 Scheduled</span>
          </div>

          <div className="space-y-3">
            {loading ? (
              <>
                <MatchCardSkeleton />
                <MatchCardSkeleton />
              </>
            ) : (
              upcomingMatches.map((m, idx) => {
                const scheduledLabel = formatScheduledTime(m.scheduledAt);
                const isWaitingForSchedule =
                  idx === 0 && demoMatch?.status === "COMPLETED";
                return (
                  <div
                    key={m.id}
                    className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">{m.title}</span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2.5 py-0.5 font-semibold text-sky-300">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {isWaitingForSchedule ? "Starting at Scheduled Time" : "Waiting"}
                      </span>
                    </div>
                    <div className="mt-2 font-bold text-white">
                      {m.teamA} vs {m.teamB}
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Scheduled Start:{" "}
                      <time suppressHydrationWarning className="font-medium text-sky-300">
                        {scheduledLabel}
                      </time>
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section aria-label="Previous matches" className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <h2 className="text-base font-bold text-white">Previous Matches</h2>
            </div>
            <span className="text-xs text-slate-400">Recent Results</span>
          </div>

          <div className="space-y-3">
            {loading ? (
              <>
                <MatchCardSkeleton />
                <MatchCardSkeleton />
              </>
            ) : (
              previousMatches.map((m) => (
                <div
                  key={m.id}
                  className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400">{m.title}</span>
                    <time
                      suppressHydrationWarning
                      className="rounded-full bg-slate-800 px-2.5 py-0.5 font-medium text-slate-300"
                    >
                      {formatCompletedDateTime(m.completedAt)}
                    </time>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-white">
                        {m.innings1.battingTeam} {m.innings1.totalRuns}/
                        {m.innings1.wickets} vs {m.innings2?.battingTeam ?? m.teamB}
                        {m.innings2
                          ? ` ${m.innings2.totalRuns}/${m.innings2.wickets}`
                          : ""}
                      </div>
                      <p className="mt-1 text-xs font-medium text-emerald-400">
                        {summarizeCompletedResult(m)}
                      </p>
                    </div>
                    <Link
                      href={`/matches/${m.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-semibold text-emerald-400 transition hover:border-emerald-400 hover:text-emerald-300"
                    >
                      View Result
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>

          {totalPreviousCount > 2 && (
            <div className="pt-1">
              <Link
                href="/matches/previous"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-emerald-400 hover:text-white"
              >
                View All Previous Matches
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </section>
      </div>

      {/* Feature Highlights */}
      <section className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <Zap className="h-5 w-5 text-emerald-400" aria-hidden="true" />
          <h3 className="mt-2 text-sm font-bold text-white">Reconnect-Safe Replay</h3>
          <p className="mt-1 text-xs text-slate-400">
            Sequence-numbered WebSocket delivery with buffering and REST gap backfill on reconnect.
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <Trophy className="h-5 w-5 text-amber-400" aria-hidden="true" />
          <h3 className="mt-2 text-sm font-bold text-white">Over Predictions</h3>
          <p className="mt-1 text-xs text-slate-400">
            Predict 0-5, 6-10, or 11+ runs before an over starts; auto-locked & scored in transactions.
          </p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
          <Shield className="h-5 w-5 text-sky-400" aria-hidden="true" />
          <h3 className="mt-2 text-sm font-bold text-white">Grounded Gemini AI</h3>
          <p className="mt-1 text-xs text-slate-400">
            Non-blocking ball commentary, moderated fan chat, and database-verified Ask the Match.
          </p>
        </div>
      </section>
    </div>
  );
}
