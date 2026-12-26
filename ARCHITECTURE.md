# Krikbuzz Live — System Architecture

## 1. High-Level Architecture

```mermaid
flowchart LR
    Browser["Browser / Mobile PWA"] -->|HTTP REST /api/*| Next["Next.js App Router (Vercel / Local :3000)"]
    Browser -->|WebSocket /ws?matchId&since| LB["Load Balancer"]
    LB -->|Instance 1| Worker1["Realtime Hub & Simulator (Worker 1)"]
    LB -->|Instance 2| Worker2["Realtime Hub (Worker 2)"]
    Worker1 <-->|PUBLISH / SUBSCRIBE| Redis[("Redis Pub/Sub (G1)")]
    Worker2 <-->|PUBLISH / SUBSCRIBE| Redis
    Next -->|Prisma Adapter| DB[("SQLite3 Local / Neon PostgreSQL Prod")]
    Worker1 -->|Prisma Adapter| DB
    Worker2 -->|Prisma Adapter| DB
    Next -->|POST /internal/publish| Worker1
    Worker1 -->|Async Non-Blocking| Gemini["Google Gemini API"]
    Next -->|Moderation / Ask Q&A| Gemini
```

## 2. Frontend & Backend Responsibilities

- **Next.js App Router (`src/app`)**:
  - Serves responsive mobile-first UI pages (`/`, `/matches/[id]`, `/matches/previous`, `/leaderboard`, `/login`, `/signup`, `/admin`) with skeleton loading states, keyboard/ARIA landmarks, and offline PWA scorecard support.
  - Handles stateless REST API routes (`/api/health`, `/api/auth/*`, `/api/matches/*`, `/api/admin/status`).
  - Never runs long-lived `setInterval` loops or persistent WebSocket servers inside serverless API routes.
- **Persistent Realtime Worker (`src/server/realtime-server.ts`)**:
  - Binds automatically to `process.env.PORT` on cloud hosts (Railway/Render/Fly) or `WS_PORT` (`3001`) locally, serving `/ws` and `/health`.
  - Runs the background cricket ball simulator (`2.5s` interval) and scheduled upcoming queue (`3–8 hours` randomized intervals aligned to `:00` / `:30` marks) under a `SimulatorLease` lock.
  - Runs the asynchronous AI commentary and innings summary generators without blocking ball delivery.
  - Connects to **Redis Pub/Sub** (`src/server/websocket/redis-pubsub.ts`) when `REDIS_URL` is set so multiple WebSocket worker instances fan out all match events cleanly.
  - Exposes secret-authenticated internal bridge endpoints (`/internal/publish`, `/internal/control`) so Next.js API mutations (e.g., fan chat messages, admin actions) broadcast immediately across all connected WebSocket instances.

## 3. Database Model & Dual-Provider Adapter

All data access goes through a reusable database adapter ([src/lib/db/adapter.ts](src/lib/db/adapter.ts) & [src/lib/db/prisma.ts](src/lib/db/prisma.ts)):
- **Local Development & Testing**: Uses SQLite3 ([prisma/schema.sqlite.prisma](prisma/schema.sqlite.prisma)) with WAL mode when `DATABASE_URL` starts with `file:` (auto-creating DB file and tables on startup via [src/lib/db/ensure-schema.ts](src/lib/db/ensure-schema.ts)).
- **Production (Vercel + Neon PostgreSQL)**: Uses PostgreSQL ([prisma/schema.prisma](prisma/schema.prisma) and committed migrations in `prisma/migrations/`) automatically when `DATABASE_URL` / `POSTGRES_PRISMA_URL` is a `postgres://` / `postgresql://` URI.
- Switching between SQLite3 and Neon PostgreSQL requires **configuration only**, with zero application code changes.

Models (identical across both schemas):

- `User`: `FAN` | `ADMIN`, unique `email`, bcrypt `passwordHash`.
- `Match`: `id` (`"demo"` for main live match), `status` (`UPCOMING` | `LIVE` | `COMPLETED`), `currentInnings`, `maxOvers`, `targetScore`, `lastSeq`.
- `Ball`: per-delivery facts with `@@unique([matchId, seq])` and indexes on `(matchId, seq)` and `(matchId, innings, overNumber)`.
- `Prediction`: `@@unique([userId, matchId, innings, overNumber])` preventing duplicate predictions per over, with `points` and `isScored` flags.
- `ChatMessage`: persistent match chat with `ModerationStatus` (`APPROVED`, `REJECTED`, `PENDING`) indexed by `(matchId, createdAt)`.
- `Commentary`: `@@unique([matchId, ballSeq])` preventing duplicate AI commentary per ball.
- `InningsSummary`: `@@unique([matchId, innings])` storing end-of-innings AI overview and 3 highlights (`G2`).
- `SimulatorLease`: distributed lease row (`matchId`, `ownerId`, `expiresAt`) ensuring single-writer simulator safety.

## 4. Ball Sequence Design & 3–8 Hour Match Queue

Every match maintains `lastSeq` on `Match`. Inside a single `prisma.$transaction`:
1. The worker reads `Math.max(match.lastSeq, max(ball.seq))`.
2. Inserts the new `Ball` with `seq = currentMaxSeq + 1`.
3. Updates `Match.lastSeq`, `currentInnings`, `targetScore`, and `status`.

Because `seq` is assigned and persisted inside the database before any WebSocket broadcast occurs, sequence numbers never decrease, never collide, and are never reused. After a match completes, `demo` pauses for a brief 10-second intermission (`MATCH_WAIT_WINDOW_MS`), archives the finished scorecard to `Previous Matches`, promotes the next fixture, and loops forever at 1 ball every 2.5s. Upcoming fixtures in the queue display randomized **3–8 hour** gaps aligned to `:00` / `:30` marks (`ensureUpcomingQueue` in `src/server/simulator/engine.ts`).

For single-origin cloud deployment (Railway / Render / Fly.io + Neon PostgreSQL), `src/server/unified-server.ts` (`pnpm run start:unified`) mounts Next.js and `startRealtimeServer` (`/ws` + simulator) on the exact same HTTP server and `PORT` so both REST APIs and WebSockets work on one live URL.

## 5. Walkthrough: How a Reconnecting Fan Gets Missed Balls (No Gaps, No Duplicates)

A naive implementation that queries historical balls first and subscribes to live broadcasts second can drop balls arriving between the two steps. Krikbuzz Live prevents this race condition in `src/server/websocket/hub.ts`:

```mermaid
sequenceDiagram
    participant C as Fan Client
    participant H as WebSocketMatchHub
    participant DB as Database
    C->>H: Connect /ws?matchId=demo&since=10
    H->>H: Add client to room (state = "replaying", buffer = [])
    H->>DB: SELECT balls WHERE seq > 10 ORDER BY seq ASC
    Note over H: Live ball seq=13 arrives -> pushed to client.buffer
    DB-->>H: Returns [11, 12]
    H->>C: Send ball 11, ball 12 (highWaterSeq = 12)
    H->>H: Drain buffer -> send ball 13 (drop if seq <= highWaterSeq)
    H->>H: Set state = "live"
    H->>C: Send { type: "connected", latestSeq: 13 }
```

On the client (`src/hooks/useMatchLive.ts`):
- Tracks `lastSeqRef` for the highest processed sequence.
- Drops duplicates (`seq <= lastSeqRef`).
- If a sequence gap (`seq > lastSeqRef + 1`) is detected, immediately calls `GET /api/matches/:id/balls?since=lastSeqRef` to backfill.
- Reconnects with exponential backoff (`1s` up to `15s`) passing `since=lastSeqRef`.

## 6. Multi-Instance WebSocket Scaling (G1) & Single-Runner Lease

- **Redis Pub/Sub (`src/server/websocket/redis-pubsub.ts`)**: When `REDIS_URL` is configured, every realtime worker subscribes to channel `krikbuzz:match:events` and publishes outgoing events tagged with its `originId`. Remote instances receive events from other instances and fan out locally without echoing back to the origin.
- **Single-Runner Simulator Lease**: `src/server/realtime-server.ts` acquires/renews a row in `SimulatorLease` (`TTL = 10s`) before every tick (`2.5s`). Across 2+ worker replicas, only the lease owner generates balls; if that worker crashes, a healthy instance takes over within 10 seconds.

## 7. Prediction Locking & Scoring (M4)

- **Open**: Over `N` has zero recorded deliveries in that innings and `currentInnings === targetInnings`.
- **Locked**: Rejected (`HTTP 409`) as soon as the first ball of over `N` is bowled or innings advances.
- **Scored**: When the 6th legal ball of over `N` (or 10th wicket) is persisted, `scoreCompletedOver` sums runs in over `N` inside a transaction, maps to `0-5`, `6-10`, or `11+`, awards `10` (exact), `3` (adjacent), or `0` points, updates the live leaderboard, and broadcasts `prediction_scored`.

## 8. Walkthrough: How We Stop the AI from Inventing Stats & Safeguard Chat (M5, M6, G2)

- **Ask the Match (`src/lib/ai/ask.ts`)**:
  1. Never lets Gemini query or fabricate statistics freely. First builds a deterministic `MatchFactSheet` directly from stored `Ball` and `Match` rows (`src/lib/cricket/stats.ts` — top scorer, leading bowler, batter/bowler figures, run rate, target, score).
  2. Common quantitative questions (current score, top scorer, leading bowler, run rate, overs, target) are answered directly from deterministic TypeScript calculations without trusting an LLM with math.
  3. Open questions receive **only** the compact JSON `MatchFactSheet` plus strict grounding rules instructing the model to refuse with `"I don't have enough recorded match data to answer that yet."` whenever the answer is not in the facts. Casual greetings/identity queries are handled politely without leaking hallucinated stats.
- **Per-Ball Commentary & Innings Summary (`src/lib/ai/commentary.ts`, `src/lib/ai/innings-summary.ts`)**: Enqueued asynchronously after ball persistence/broadcast (`4.5s` timeout, bounded retry) with unique constraints (`Commentary(matchId, ballSeq)`, `InningsSummary(matchId, innings)`) and deterministic fallbacks so AI latency never blocks the live feed.
- **Chat Moderation (`src/lib/ai/moderation.ts`)**: Enforces rate limiting (`5` messages / `10s` per user → `HTTP 429`) *before* moderation, runs fast deterministic abuse filtering first, then Gemini JSON moderation (`3.5s` timeout). Abusive messages return `HTTP 422`; AI timeouts fail safely with `HTTP 503` without persisting or broadcasting unmoderated content.

## 9. Walkthrough: What Breaks First at 100,000 Fans & Mitigations

1. **Single-node WebSocket fanout & OS file descriptors**: One Node process hits socket/CPU bottlenecks well before 100k concurrent TLS WebSocket connections broadcasting every 2.5s.
   - *Mitigation*: Already wired with `RedisPubSubBridge` (`G1`) + `SimulatorLease` so multiple WS worker instances sit behind a load balancer. At 100k scale, partition rooms across shards (`matchId` channels) and batch/coalesce bursts.
2. **Database connection exhaustion during reconnect storms**: 100k fans reconnecting after a mobile network drop and hitting `/api/matches/:id/balls?since=...` simultaneously will exhaust Postgres connections.
   - *Mitigation*: Use Neon/PgBouncer transaction pooling, cache the rolling window of recent deliveries (`last 200 seq`) in Redis for zero-DB reconnect replays, and add short TTL edge caching on `/api/matches`.
3. **Gemini API RPM/TPM rate limits**: Background commentary is only 1 call per 2.5s (unaffected by fan count), whereas 100k fans submitting `/ask` or `/chat` concurrently will saturate LLM quotas.
   - *Mitigation*: Cache normalized `/ask` responses per `(matchId, latestSeq)` in Redis, keep deterministic stat fast-paths in code, and enforce strict per-user rate limits (`429`) + deterministic local pre-filters before calling Gemini.
