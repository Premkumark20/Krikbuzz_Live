"use client";

import React, { use, useCallback, useEffect, useState } from "react";
import { RefreshCw, Sparkles, WifiOff } from "lucide-react";
import { useMatchLive } from "@/hooks/useMatchLive";
import { ScoreboardCard } from "@/components/scoreboard/ScoreboardCard";
import { MatchInsightsStrip } from "@/components/scoreboard/MatchInsightsStrip";
import { MomentumChart } from "@/components/scoreboard/MomentumChart";
import { MatchDetailSkeleton } from "@/components/scoreboard/MatchCardSkeleton";
import { BallFeed } from "@/components/match/BallFeed";
import { WicketAlertBanner } from "@/components/match/WicketAlertBanner";
import { PredictionPanel } from "@/components/predictions/PredictionPanel";
import { LeaderboardTable } from "@/components/leaderboard/LeaderboardTable";
import { FanChatPanel } from "@/components/chat/FanChatPanel";
import { AskMatchPanel } from "@/components/match/AskMatchPanel";
import { LeaderboardEntry } from "@/types/cricket";

type SectionTab = "all" | "chat" | "ask" | "feed" | "predict";

const LEADERBOARD_PAGE_SIZE = 10;

export default function MatchDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const {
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
    reload,
  } = useMatchLive(id);

  const [activeTab, setActiveTab] = useState<SectionTab>("chat");
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardTotal, setLeaderboardTotal] = useState(0);
  const [leaderboardHasMore, setLeaderboardHasMore] = useState(false);
  const [lbLoading, setLbLoading] = useState(true);
  const [lbLoadingMore, setLbLoadingMore] = useState(false);

  const loadLeaderboard = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/matches/${encodeURIComponent(id)}/leaderboard?limit=${LEADERBOARD_PAGE_SIZE}&offset=0`
      );
      if (res.ok) {
        const data = (await res.json()) as {
          leaderboard: LeaderboardEntry[];
          total?: number;
          hasMore?: boolean;
        };
        setLeaderboard(data.leaderboard);
        setLeaderboardTotal(data.total ?? data.leaderboard.length);
        setLeaderboardHasMore(Boolean(data.hasMore));
      }
    } catch {
      // Offline / transient network failure — keep existing leaderboard state cleanly
    } finally {
      setLbLoading(false);
    }
  }, [id]);

  const loadMoreLeaderboard = useCallback(async () => {
    if (lbLoadingMore || !leaderboardHasMore) return;
    setLbLoadingMore(true);
    try {
      const res = await fetch(
        `/api/matches/${encodeURIComponent(
          id
        )}/leaderboard?limit=${LEADERBOARD_PAGE_SIZE}&offset=${leaderboard.length}`
      );
      if (res.ok) {
        const data = (await res.json()) as {
          leaderboard: LeaderboardEntry[];
          total?: number;
          hasMore?: boolean;
        };
        setLeaderboard((prev) => [...prev, ...data.leaderboard]);
        setLeaderboardTotal(data.total ?? leaderboard.length + data.leaderboard.length);
        setLeaderboardHasMore(Boolean(data.hasMore));
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setLbLoadingMore(false);
    }
  }, [id, lbLoadingMore, leaderboardHasMore, leaderboard.length]);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard, lastScoredOverKey]);

  if (loading) {
    return <MatchDetailSkeleton />;
  }

  if (error || !match) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-6 text-center"
      >
        <p className="text-sm font-semibold text-rose-300">
          {error || "Match not found"}
        </p>
        <button
          type="button"
          onClick={() => void reload(false)}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </button>
      </div>
    );
  }

  const latestBall = balls.length > 0 ? balls[balls.length - 1]! : null;

  const tabs: Array<{ key: SectionTab; label: string }> = [
    { key: "chat", label: "Chat" },
    { key: "ask", label: "Ask AI" },
    { key: "feed", label: "Feed" },
    { key: "predict", label: "Predict" },
    { key: "all", label: "All" },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      {isOfflineSnapshot && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200"
        >
          <div className="flex items-center gap-2">
            <WifiOff className="h-4 w-4 text-amber-400" aria-hidden="true" />
            <span>
              <strong>Offline Cached Scorecard (Not Live)</strong>
              {cachedAt
                ? ` · Last synced ${new Date(cachedAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}`
                : ""}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void reload(false)}
            className="rounded-lg bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-200 hover:bg-amber-500/30"
          >
            Reconnect
          </button>
        </div>
      )}

      <WicketAlertBanner latestBall={isOfflineSnapshot ? null : latestBall} />
      <ScoreboardCard
        match={match}
        wsStatus={wsStatus}
        lastUpdatedAt={latestBall?.createdAt ?? null}
      />

      {/* Mobile-only compact section switcher (hidden on desktop) */}
      <div
        role="tablist"
        aria-label="Match sections"
        className="flex items-center gap-1 overflow-x-auto rounded-xl border border-slate-800 bg-slate-900 p-1 lg:hidden"
      >
        {tabs.map((tab) => (
          <button
            key={tab.key}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex-1 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-semibold transition ${
              activeTab === tab.key
                ? "bg-emerald-500 text-slate-950"
                : "text-slate-300 hover:bg-slate-800 hover:text-white"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Insights & Momentum (always shown on desktop; shown on mobile under Feed or All) */}
      <div
        className={`grid gap-4 lg:grid lg:grid-cols-2 ${
          activeTab === "all" || activeTab === "feed" ? "grid" : "hidden"
        }`}
      >
        <MatchInsightsStrip match={match} />
        <MomentumChart match={match} balls={balls} />
      </div>

      {/* Top Priority Messaging Row (always visible on desktop; tabbed on mobile) */}
      <div
        className={`grid gap-5 lg:grid lg:grid-cols-12 ${
          activeTab === "all" || activeTab === "chat" || activeTab === "ask"
            ? "grid"
            : "hidden"
        }`}
      >
        <div
          className={`lg:col-span-6 lg:block ${
            activeTab === "all" || activeTab === "chat" ? "block" : "hidden"
          }`}
        >
          <FanChatPanel
            matchId={id}
            messages={chatMessages}
            hasMore={hasMoreChat}
            loadingMore={loadingMoreChat}
            onLoadMore={() => void loadOlderChat()}
            onMessagePosted={appendChatMessage}
          />
        </div>
        <div
          className={`lg:col-span-6 lg:block ${
            activeTab === "all" || activeTab === "ask" ? "block" : "hidden"
          }`}
        >
          <AskMatchPanel matchId={id} />
        </div>
      </div>

      {summaries.length > 0 && (
        <section
          aria-label="Innings summaries"
          className="grid gap-3 md:grid-cols-2"
        >
          {summaries.map((sum) => (
            <div
              key={sum.innings}
              className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4"
            >
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Innings {sum.innings} AI Summary
              </div>
              <p className="mt-1.5 text-sm text-slate-200">{sum.summary}</p>
              {sum.highlights.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-300">
                  {sum.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>
      )}

      {/* Ball-by-ball Feed + Predictions & Leaderboard (always visible on desktop; tabbed on mobile) */}
      <div
        className={`grid gap-5 lg:grid lg:grid-cols-12 ${
          activeTab === "all" || activeTab === "feed" || activeTab === "predict"
            ? "grid"
            : "hidden"
        }`}
      >
        <div
          className={`lg:col-span-7 lg:block ${
            activeTab === "all" || activeTab === "feed" ? "block" : "hidden"
          }`}
        >
          <BallFeed
            balls={balls}
            totalBalls={totalBalls}
            hasMore={hasMoreBalls}
            loadingMore={loadingMoreBalls}
            onLoadMore={() => void loadOlderBalls()}
          />
        </div>

        <div
          className={`space-y-5 lg:col-span-5 lg:block ${
            activeTab === "all" || activeTab === "predict" ? "block" : "hidden"
          }`}
        >
          <PredictionPanel
            match={match}
            lastScoredOverKey={lastScoredOverKey}
            onSubmitted={loadLeaderboard}
          />
          <LeaderboardTable
            entries={leaderboard}
            totalCount={leaderboardTotal}
            loading={lbLoading}
            loadingMore={lbLoadingMore}
            hasMore={leaderboardHasMore}
            onLoadMore={() => void loadMoreLeaderboard()}
          />
        </div>
      </div>
    </div>
  );
}
