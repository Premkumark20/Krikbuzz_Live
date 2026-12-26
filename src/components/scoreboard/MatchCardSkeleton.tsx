"use client";

import React from "react";

export function MatchCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="animate-pulse rounded-2xl border border-slate-800 bg-slate-900/90 p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="h-3.5 w-48 rounded bg-slate-800" />
        <div className="h-5 w-14 rounded-full bg-slate-800" />
      </div>

      <div className="mt-5 flex items-baseline justify-between gap-4">
        <div className="space-y-2">
          <div className="h-5 w-28 rounded bg-slate-700/80" />
          <div className="h-3 w-36 rounded bg-slate-800" />
        </div>
        <div className="flex flex-col items-end space-y-2">
          <div className="h-8 w-24 rounded bg-slate-700/80" />
          <div className="h-3.5 w-32 rounded bg-emerald-950/80" />
        </div>
      </div>

      <div className="mt-5 flex items-center justify-between border-t border-slate-800 pt-3">
        <div className="h-3 w-16 rounded bg-slate-800" />
        <div className="h-3.5 w-32 rounded bg-slate-800" />
      </div>
    </div>
  );
}

export function MatchDetailSkeleton() {
  return (
    <div aria-label="Loading match centre" className="space-y-5">
      {/* Scoreboard Skeleton */}
      <div className="animate-pulse rounded-2xl border border-slate-800 bg-slate-900/90 p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="space-y-2">
            <div className="h-3.5 w-52 rounded bg-slate-800" />
            <div className="h-3 w-40 rounded bg-slate-800/80" />
          </div>
          <div className="flex gap-2">
            <div className="h-6 w-14 rounded-full bg-slate-800" />
            <div className="h-6 w-20 rounded-full bg-slate-800" />
          </div>
        </div>

        <div className="mt-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="space-y-2.5">
            <div className="h-4 w-36 rounded bg-slate-800" />
            <div className="h-11 w-44 rounded bg-slate-700/80" />
          </div>
          <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 sm:min-w-[260px]">
            <div className="h-8 rounded bg-slate-800" />
            <div className="h-8 rounded bg-slate-800" />
            <div className="h-8 rounded bg-slate-800" />
          </div>
        </div>

        <div className="mt-5 flex gap-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-8 w-8 rounded-lg bg-slate-800" />
          ))}
        </div>
      </div>

      {/* Feed + Side Panels Skeleton */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="animate-pulse rounded-2xl border border-slate-800 bg-slate-900/90 p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <div className="h-5 w-40 rounded bg-slate-800" />
            <div className="h-4 w-24 rounded-full bg-slate-800" />
          </div>
          <div className="space-y-2.5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="flex items-start gap-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3"
              >
                <div className="h-10 w-8 rounded bg-slate-800" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-44 rounded bg-slate-800" />
                  <div className="h-3.5 w-full rounded bg-slate-800/70" />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-5 lg:col-span-5">
          <div className="animate-pulse rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
            <div className="h-5 w-36 rounded bg-slate-800" />
            <div className="mt-4 grid grid-cols-3 gap-2">
              <div className="h-10 rounded-xl bg-slate-800" />
              <div className="h-10 rounded-xl bg-slate-800" />
              <div className="h-10 rounded-xl bg-slate-800" />
            </div>
            <div className="mt-3 h-10 rounded-xl bg-slate-800" />
          </div>
          <div className="animate-pulse rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
            <div className="h-5 w-32 rounded bg-slate-800" />
            <div className="mt-3 h-32 rounded-xl bg-slate-950/70" />
          </div>
        </div>
      </div>
    </div>
  );
}
