"use client";

import React, { useEffect, useRef, useState } from "react";
import { Bell, BellOff, Flame, X } from "lucide-react";
import { BallRecord } from "@/types/cricket";

interface WicketAlertBannerProps {
  latestBall: BallRecord | null;
}

async function dispatchWicketNotification(ball: BallRecord): Promise<void> {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") {
    return;
  }
  const title = "WICKET! — Krikbuzz Live";
  const body = `${ball.bowler} dismisses ${ball.batsman} (${ball.wicketType || "OUT"}) at ${ball.overNumber - 1}.${ball.ballNumber}`;

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, {
          body,
          tag: `wicket-${ball.seq}`,
        });
        return;
      }
    }
  } catch {
    // Fall back to Window Notification
  }

  new Notification(title, { body });
}

export function WicketAlertBanner({ latestBall }: WicketAlertBannerProps) {
  const [alertBall, setAlertBall] = useState<BallRecord | null>(null);
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState(false);
  const lastAlertedSeqRef = useRef<number>(0);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      setBrowserAlertsEnabled(true);
    }
  }, []);

  useEffect(() => {
    if (!latestBall) return;

    if (!initializedRef.current) {
      initializedRef.current = true;
      lastAlertedSeqRef.current = latestBall.seq;
      return;
    }

    if (latestBall.seq <= lastAlertedSeqRef.current) return;
    lastAlertedSeqRef.current = latestBall.seq;

    if (latestBall.isWicket) {
      setAlertBall(latestBall);
      if (browserAlertsEnabled) {
        void dispatchWicketNotification(latestBall);
      }
      const timer = setTimeout(() => setAlertBall(null), 6500);
      return () => clearTimeout(timer);
    }
  }, [latestBall, browserAlertsEnabled]);

  const toggleNotifications = async () => {
    if (typeof Notification === "undefined") return;
    if (browserAlertsEnabled) {
      setBrowserAlertsEnabled(false);
      return;
    }
    if (Notification.permission === "granted") {
      setBrowserAlertsEnabled(true);
      return;
    }
    const perm = await Notification.requestPermission();
    setBrowserAlertsEnabled(perm === "granted");
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end">
        <button
          type="button"
          onClick={() => void toggleNotifications()}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
            browserAlertsEnabled
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
              : "border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500"
          }`}
        >
          {browserAlertsEnabled ? (
            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {browserAlertsEnabled ? "Wicket Push Alerts On" : "Enable Wicket Push Alerts"}
        </button>
      </div>

      {alertBall && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/50 bg-rose-950/70 px-4 py-3 text-sm text-rose-100 shadow-lg"
        >
          <div className="flex items-center gap-2.5">
            <Flame className="h-5 w-5 shrink-0 text-rose-400" aria-hidden="true" />
            <div>
              <span className="font-extrabold uppercase tracking-wide text-rose-300">
                WICKET!
              </span>{" "}
              <strong>{alertBall.batsman}</strong> dismissed by{" "}
              <strong>{alertBall.bowler}</strong> ({alertBall.wicketType || "OUT"}) at{" "}
              {alertBall.overNumber - 1}.{alertBall.ballNumber}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAlertBall(null)}
            aria-label="Dismiss wicket alert"
            className="rounded p-1 text-rose-300 hover:bg-rose-900/60"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
