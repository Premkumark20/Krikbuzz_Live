import { getServerEnv } from "@/config/env";
import { WebSocketServerEvent } from "@/types/cricket";

type LocalPublisher = (matchId: string, event: WebSocketServerEvent) => void;

const globalForRealtime = globalThis as unknown as {
  __krikbuzzLocalPublisher?: LocalPublisher | null;
};

export function registerLocalEventPublisher(publisher: LocalPublisher): void {
  globalForRealtime.__krikbuzzLocalPublisher = publisher;
}

export async function publishMatchEvent(
  matchId: string,
  event: WebSocketServerEvent
): Promise<void> {
  const localPublisher = globalForRealtime.__krikbuzzLocalPublisher;
  if (localPublisher) {
    localPublisher(matchId, event);
    return;
  }

  const env = getServerEnv();
  if (!env.realtimeInternalUrl) return;

  try {
    await fetch(`${env.realtimeInternalUrl}/internal/publish`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-simulator-secret": env.simulatorSecret,
      },
      signal: AbortSignal.timeout(1500),
      body: JSON.stringify({ matchId, event }),
    });
  } catch {
    // Non-fatal when Next.js API runs without a reachable worker (e.g. unit tests)
  }
}

export async function triggerWorkerControl(
  matchId: string,
  action: "start" | "pause" | "reset"
): Promise<boolean> {
  const env = getServerEnv();
  if (!env.realtimeInternalUrl) return false;

  try {
    const res = await fetch(`${env.realtimeInternalUrl}/internal/control`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-simulator-secret": env.simulatorSecret,
      },
      signal: AbortSignal.timeout(2000),
      body: JSON.stringify({ matchId, action }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
