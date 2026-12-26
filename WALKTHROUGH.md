# Krikbuzz Live — Walkthrough & Submission Guide

## Three-Line Submission Description (under 600 characters)

> Krikbuzz Live is a real-time cricket match centre with live scoring, reconnect-safe WebSocket ball-by-ball updates, over predictions, moderated fan chat, and an interactive leaderboard. Built with Next.js, TypeScript, Prisma (SQLite locally / Neon PostgreSQL in prod), native WebSockets with Redis Pub/Sub scaling, a lease-locked ball simulator, PWA offline scorecard & voice Ask the Match, and database-grounded Gemini AI commentary and Q&A.

---

## 15–20 Minute Technical Walkthrough Cheat Sheet

1. **What problem Krikbuzz Live solves**
   Live sports fans on unstable mobile networks frequently miss deliveries or see stale scores during brief disconnects. Krikbuzz Live delivers low-latency ball updates with guaranteed ordering, zero-gap reconnect replay, interactive over predictions, and AI features that never hallucinate match statistics.

2. **Overall architecture**
   Two coordinated services sharing one Neon PostgreSQL database:
   - **Next.js 15 App Router** (`src/app`): UI + stateless REST APIs (`/api/*`).
   - **Realtime Worker** (`src/server/realtime-server.ts`): Native `ws` WebSocket hub (`/ws`), lease-locked ball simulator, and async AI commentary worker.
   Locally, `pnpm run dev --host` (`scripts/dev-orchestrator.ts`) launches and manages both in one terminal with dynamic LAN IP detection.

3. **Frontend structure**
   - `src/hooks/useMatchLive.ts`: Connects to `/ws`, tracks `lastSeqRef`, detects gaps and backfills via `/api/matches/:id/balls`, reconnects with exponential backoff, and derives live scoreboards via the shared `buildMatchSummary` function.
   - Reusable components under `src/components/` (`ScoreboardCard`, `BallFeed`, `PredictionPanel`, `LeaderboardTable`, `FanChatPanel`, `AskMatchPanel`, `AuthForm`).

4. **Backend structure**
   - `src/lib/cricket/engine.ts` & `stats.ts`: Shared pure cricket math & fact aggregation.
   - `src/server/services/`: `match-service.ts`, `prediction-service.ts`, `chat-service.ts`, `realtime-bridge.ts`.
   - `src/lib/ai/`: `gemini.ts`, `commentary.ts`, `moderation.ts`, `ask.ts`, `innings-summary.ts`.

5. **Database schema (`prisma/schema.prisma`)**
   7 core tables (`User`, `Match`, `Ball`, `Prediction`, `ChatMessage`, `Commentary`, `InningsSummary`) plus `SimulatorLease`. Key constraints: `Ball(matchId, seq)` unique, `Prediction(userId, matchId, innings, overNumber)` unique, `Commentary(matchId, ballSeq)` unique.

6. **Authentication and roles**
   - Passwords hashed with `bcryptjs` (`SALT_ROUNDS = 10`).
   - Signed HS256 JWTs via `jose`, returned in JSON and set as `httpOnly` cookie.
   - Public `/api/auth/signup` always assigns `FAN` and ignores any client-supplied role.
   - `/api/matches/:id/simulate` and `/api/admin/status` enforce `user.role === "admin"` server-side (`401` unauthenticated, `403` for fans).
   - Admin accounts are created only via `scripts/seed.ts` reading `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`.

7. **How the simulator works**
   `stepMatchSimulation` (`src/server/simulator/engine.ts`) picks realistic weighted cricket outcomes (dots, singles, 2s, 3s, 4s, 6s, wides, no-balls, wickets), advances overs/innings/targets, persists inside a Prisma transaction, broadcasts immediately, scores completed overs, and enqueues async AI commentary.

8. **How ball sequence numbers are generated**
   Inside `prisma.$transaction`, `nextSeq = Math.max(match.lastSeq, max(ball.seq)) + 1`, updating `Match.lastSeq` atomically alongside inserting `Ball`. Sequence numbers are strictly monotonic and never reused.

9. **How the WebSocket hub works**
   `WebSocketMatchHub` (`src/server/websocket/hub.ts`) maintains per-match rooms on `/ws?matchId=<id>&since=<seq>`, validates `matchId`, handles pings/malformed frames safely, and cleans up disconnected sockets.

10. **How reconnect replay prevents missing balls**
    Before querying PostgreSQL for `seq > since`, the hub adds the client to the room in `"replaying"` state with a `buffer`. Any live ball broadcast while the DB query runs goes into `buffer`. After DB replay finishes, `buffer` is drained with `seq <= highWaterSeq` deduplication before switching the client to `"live"`.

11. **How predictions are locked and scored**
    Predictions (`0-5`, `6-10`, `11+`) are only accepted when no ball of `(innings, targetOver)` exists and `currentInnings === innings`. Once the 6th legal ball (or 10th wicket) of that over lands, `scoreCompletedOver` runs in a transaction: `10` pts exact, `3` pts adjacent, `0` otherwise.

12. **How chat moderation works**
    `postMatchChatMessage` enforces `5` messages per `10s` per user (`HTTP 429`) first, then runs deterministic profanity/spam checks followed by Gemini JSON moderation (`3.5s` timeout). Rejected content returns `HTTP 422` and is not saved/broadcast; AI timeouts fail safely with `HTTP 503`.

13. **How AI commentary is generated asynchronously**
    Ball persistence and WebSocket broadcast happen first. `enqueueBallCommentary` runs fire-and-forget with a `Match+Seq` deduplication set, bounded retries (`2` attempts), DB upsert on `(matchId, ballSeq)`, and a deterministic fallback if Gemini fails.

14. **How Ask the Match avoids hallucinating statistics**
    `buildMatchFactSheet` computes all totals, batters, bowlers, sixes, and recent over stats deterministically from PostgreSQL. Common stat questions hit deterministic handlers; general questions send *only* the compact JSON facts to Gemini with strict refusal instructions (`"I don't have enough recorded match data to answer that yet."`).

15. **What breaks first at 100,000 fans**
    Single-process WebSocket connection limits/fanout and PostgreSQL reconnect replay query storms. Solved with Redis Pub/Sub across multiple WebSocket gateway instances, Redis caching of the latest 200 balls for replay, and PgBouncer connection pooling.

16. **Implemented Good-to-Have & Bonus Features**
    Added Redis Pub/Sub (`src/server/websocket/redis-pubsub.ts`) for multi-instance WebSocket scaling (`G1`), end-of-innings AI summaries with 3 highlights (`G2`), a single-origin production server (`src/server/unified-server.ts`), PWA service worker offline scorecard snapshot, push wicket alerts, over-by-over momentum chart, and Voice "Ask the match".

17. **Where AI helped**
    Antigravity accelerated TypeScript scaffolding, Prisma schema/adapter setup, UI components, and Vitest tests; Google Gemini powers runtime commentary, chat moderation, innings summaries, and grounded natural-language Q&A.

18. **What I manually checked and tested**
    Verified cricket legal-ball and wide/no-ball math, WebSocket replay/live buffering order, rate-limit ordering in `chat-service.ts`, strict TypeScript compilation (`pnpm typecheck`), and all 24 automated unit, integration (including 50-client WS fanout and 2-instance Redis Pub/Sub), and API contract tests (`pnpm test`).
