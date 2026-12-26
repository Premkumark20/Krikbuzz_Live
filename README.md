# Krikbuzz Live

A real-time cricket match centre with reconnect-safe WebSocket ball-by-ball delivery, multi-instance Redis Pub/Sub scaling, over-by-over fan predictions, an interactive leaderboard, AI-moderated fan chat, asynchronous Gemini AI commentary, innings summaries, and database-grounded **Ask the Match** Q&A.

- **Primary Live Link (Unified HTTP + WebSocket)**: https://krikbuzzliveapp.up.railway.app
- **Vercel Mirror (Frontend + API)**: https://krikbuzzliveapp.vercel.app
- **GitHub Repository**: https://github.com/Premkumark20/Krikbuzz_Live

---

## 1. Project Overview & Requirements Coverage

Krikbuzz Live is built for live cricket tracking under unreliable mobile networks. Every delivery is persisted transactionally with a monotonically increasing per-match sequence number (`seq`) before being broadcast over WebSockets, ensuring reconnecting clients replay missed balls in order without gaps or duplicates.

### Mandatory Requirements (`M1`–`M7`)
- **M1 Auth & Roles**: Secure `bcryptjs` signup/login with HS256 JWT (`jose`) HTTP-only cookie + Bearer support; `FAN` and `ADMIN` roles enforced server-side.
- **M2 Live Feed**: Sequential ball persistence (`seq`), legal-ball overs (`X.Y`), extras (`WIDE`, `NO_BALL`), wickets, batters/bowlers card, and CRR/RRR accurate to every delivery.
- **M3 Realtime**: WebSocket fan-out under `1s` (`/ws?matchId=<id>&since=<seq>`); race-safe replay buffer replays every missed ball (`seq > since`) in ascending order before live delivery.
- **M4 Predictions & Leaderboard**: Fans predict the next over's runs bucket (`0-5`, `6-10`, `11+`); locked atomically when the over starts (`HTTP 409`), restricted to one prediction per fan per over, scored (`10` exact, `3` adjacent, `0` otherwise) on over completion, with a live paginated leaderboard.
- **M5 Fan Chat**: Real-time match chat with server-enforced rate limit (`5` messages / `10s` → `HTTP 429`) and deterministic + Gemini AI moderation blocking abuse (`HTTP 422`; `HTTP 503` fail-safe on timeout).
- **M6 Grounded AI**:
  - *(a)* Asynchronous one-line AI commentary per ball generated strictly from recorded ball data without ever blocking the live feed.
  - *(b)* **Ask the Match** grounded strictly in computed `MatchFactSheet` facts from stored match data—never inventing numbers and explicitly refusing questions the data cannot answer.
- **M7 Product Quality**: Responsive mobile UI (mobile section tabs hidden cleanly on desktop), skeleton loaders, empty/error states, viewport-driven progressive pagination, ARIA landmarks, and keyboard navigation.

### Good-to-Have (`G1`–`G2`) & Unique Bonus Features
- **G1 Multi-Instance WebSocket Scaling**: Built-in `RedisPubSubBridge` (`src/server/websocket/redis-pubsub.ts`) scales WebSocket fan-out across 2+ worker instances whenever `REDIS_URL` is configured, paired with a DB `SimulatorLease` so only one worker steps the simulator.
- **G2 AI Innings Summary**: Automatically generates an innings overview with **3 highlights** when an innings completes.
- **Bonus Features Live**:
  - **Continuous Live Loop + Scheduled Upcoming Queue**: `demo` archives finished scorecards into `Previous Matches` and restarts a fresh live match after a 10s break (looping forever at 1 ball every 2.5s), while `Upcoming Matches` displays upcoming fixtures scheduled at randomized **3–8 hour** intervals.
  - **Over-by-Over Momentum Chart & Chase Meter**: Live run bars with wicket markers and required vs current run rate indicator.
  - **Wicket Live Alerts & Push Notifications**: In-app toast + optional Service Worker push/browser notification on wickets.
  - **Voice Ask the Match**: Web Speech API microphone input with animated listening indicator.
  - **PWA & Offline Scorecard Snapshot**: `manifest.webmanifest` + `sw.js` + clearly labeled offline `localStorage` fallback.

---

## 2. Tech Stack

- **Frontend & API**: Next.js 15 (App Router), React 19, TypeScript (strict mode), Tailwind CSS v4, Lucide Icons
- **Database**:
  - **Local Development & Testing**: SQLite3 (`file:./prisma/dev.db` / `file:./prisma/test.db`) with auto-created tables and WAL mode
  - **Production (Vercel)**: Neon PostgreSQL via Prisma ORM + Vercel Neon integration with automatic `prisma migrate deploy`
- **Realtime & Worker**: Node.js `ws` WebSocket server + optional Redis Pub/Sub bridge (`src/server/realtime-server.ts`)
- **Authentication & Validation**: `jose` (HS256 JWT), `bcryptjs` password hashing, `zod` input validation
- **AI**: Google Gemini API (`gemini-3.5-flash-lite` REST with `AbortSignal` timeouts and deterministic fallbacks)
- **Testing**: Vitest (`tests/unit`, `tests/integration`, `tests/contract`)

---

## 3. Local Setup (`pnpm` + Shared Store)

Prerequisites: Node.js `>= 20`, `pnpm`.

```powershell
pnpm config set store-dir "D:\Libraries\pnpm-store"
pnpm store path
pnpm install
pnpm db:generate
```

Copy `.env.example` to `.env` and set optional credentials (`GEMINI_API_KEY`, `JWT_SECRET`, `SIMULATOR_SECRET`). Local SQLite3 database files and tables are created automatically on startup (`src/lib/db/ensure-schema.ts`).

| Variable | Description | Default / Source |
| --- | --- | --- |
| `DATABASE_URL` | `file:./prisma/dev.db` locally; injected by Vercel Neon in prod | Local `.env` / Vercel Neon |
| `JWT_SECRET` | 32+ char secret for signing/verifying JWTs | Generate locally |
| `SIMULATOR_SECRET` | Shared secret between Next.js API and realtime worker | Generate locally |
| `GEMINI_API_KEY` | Google Gemini API key (deterministic fallback runs if omitted) | Google AI Studio |
| `WS_PORT` / `NEXT_PUBLIC_WS_PORT` | Local WebSocket worker port (`3001`) | Local `.env` |
| `NEXT_PUBLIC_WEBSOCKET_URL` | Production `wss://...` worker endpoint | Worker host |
| `REALTIME_INTERNAL_URL` | Production `https://...` worker URL for server publish/control | Worker host |
| `REDIS_URL` | Optional Redis connection URL for multi-instance WS scaling (`G1`) | Redis / Upstash / Railway |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Optional credentials for `pnpm db:seed` admin bootstrap | Local `.env` |

---

## 4. Running Locally & Accessing Over Wi-Fi / LAN

Start the database check, WebSocket/Simulator/AI worker, and Next.js server with **one command**:

```powershell
pnpm run dev --host
```

- **Local**: `http://localhost:3000` (WebSocket: `ws://localhost:3001/ws`)
- **Same Wi-Fi / LAN**: Open the Network IPv4 URL printed in the startup banner (e.g., `http://192.168.x.x:3000`); clients automatically connect to `ws://<host-lan-ip>:3001/ws`. Allow TCP ports `3000` and `3001` in Windows Defender Firewall for Private Networks if testing from a phone.

---

## 5. API & WebSocket Reference

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | Creates a `FAN` user, sets auth cookie, returns `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Verifies credentials, returns `{ token, user }` |
| `GET` | `/api/auth/me` | Cookie / Bearer | Verifies user still exists in DB; returns profile |
| `POST` | `/api/auth/logout` | Public | Clears auth cookie |
| `GET` | `/api/matches` | Public | Live/upcoming matches + paginated `status=COMPLETED&limit&offset` |
| `GET` | `/api/matches/:id` | Public | Match detail with windowed balls (`ballLimit`) & chat (`chatLimit`) |
| `GET` | `/api/matches/:id/balls` | Public | `?since=<seq>` replay or `?beforeSeq=<seq>&limit=<n>` scroll history |
| `POST` / `GET` | `/api/matches/:id/predictions` | Authenticated | Submit/list over bucket predictions (`409` once locked/duplicate) |
| `GET` | `/api/matches/:id/leaderboard` | Public | Paginated ranked fan leaderboard (`limit`, `offset`) |
| `POST` / `GET` | `/api/matches/:id/chat` | Post: Auth / Get: Public | Moderated fan chat (`429` rate limit, `422` rejected) + `before` pagination |
| `POST` | `/api/matches/:id/ask` | Public | Grounded match Q&A `{ question }` → `{ answer, source }` |
| `POST` | `/api/matches/:id/simulate` | Admin Only | `{ action: "step" \| "start" \| "pause" \| "reset" \| "next" }` |

**WebSocket**: `/ws?matchId=<id>&since=<seq>` emits `{ type: "ball", seq, ball }`, `connected`, `commentary`, `chat`, `prediction_scored`, `innings_summary`, and `error`.

---

## 6. Test Commands and Actual Results

```powershell
pnpm typecheck
pnpm test
```

**Observed verification results (`pnpm typecheck` + `pnpm test` via Vitest):**
- `tests/unit/cricket-engine.test.ts`: **5 passed** (overs/CRR math, wides/no-balls/wickets/boundaries, innings progression, prediction buckets & locking)
- `tests/unit/db-adapter.test.ts`: **4 passed** (dialect detection, SQLite/PostgreSQL serialization, `P2002` error detection, SQLite auto-DDL bootstrap)
- `tests/unit/ai-grounding.test.ts`: **3 passed** (commentary generation + fallback, grounded Ask the Match + refusal guard, chat moderation rejection + timeout fail-safe)
- `tests/unit/auth-security.test.ts`: **2 passed** (bcrypt password hashing, JWT verification & rejection)
- `tests/integration/websocket-hub.test.ts`: **5 passed** (50 concurrent WebSocket clients receiving live balls under 1s, race-safe reconnect replay buffering, invalid match rejection, **2-instance Redis Pub/Sub cross-instance fanout (`G1`)**, and unified HTTP + `/ws` server test)
- `tests/contract/api-contract.test.ts`: **5 passed** (real SQLite3 persistence across auth, roles, ordered `/balls?since=`, prediction locking/scoring/`409`, chat `422`/`429`, `/health`)
- **Total**: **6 test files passed, 24/24 tests passed** (`tsc --noEmit` exited with code `0`).

---

## 7. Feature Status

| Area | Feature | Status | Verification |
| --- | --- | --- | --- |
| **M1** | Auth & Roles (`fan` / `admin`) | Implemented | Verified in `auth-security.test.ts` & `api-contract.test.ts` |
| **M2** | Sequenced Live Feed & Scoreboard | Implemented | Verified in `cricket-engine.test.ts` & `api-contract.test.ts` |
| **M3** | WebSocket Fanout (< 1s) & Reconnect Replay | Implemented | Verified in `websocket-hub.test.ts` (50 clients + replay race test) |
| **M4** | Over Predictions, Locking & Leaderboard | Implemented | Verified in `cricket-engine.test.ts` & `api-contract.test.ts` |
| **M5** | Realtime Fan Chat, Rate Limit & AI Moderation | Implemented | Verified in `ai-grounding.test.ts` & `api-contract.test.ts` (`422` / `429`) |
| **M6** | Grounded AI Commentary & Ask the Match | Implemented | Verified in `ai-grounding.test.ts` |
| **M7** | Responsive Mobile UI, Skeletons & Accessibility | Implemented | Responsive mobile tabs (`lg:hidden`), loading/error states, ARIA |
| **G1** | Multi-Instance WS Scaling via Redis Pub/Sub | Implemented | Verified in `websocket-hub.test.ts` (2-instance Pub/Sub fanout) |
| **G2** | AI Innings Summary (3 Highlights) | Implemented | Async summary persistence + `innings_summary` broadcast |
| **Bonus** | Wicket Push Alerts, Offline PWA Scorecard, Voice Ask, Momentum Chart, 3–8h Queue | Implemented | `manifest.webmanifest`, `sw.js`, Web Speech mic, live chart |

---

## 8. Test Logins & Signup

The deployment database contains **no seeded dummy users or extra matches**—only the always-live `demo` match driven by the ball simulator.
- **Fan Accounts (Self-Service)**:
  - Open `/signup` (or `POST /api/auth/signup`) with any **Name**, **Email**, and **Password** (`>= 8` characters). Every new signup receives the `fan` role (`httpOnly` cookie + JWT Bearer token).
  - Returning fans sign in at `/login` (or `POST /api/auth/login`).
- **Admin Account (Optional Bootstrap)**:
  - Configure `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_NAME` in `.env` (or cloud environment variables, see [`.env.example`](.env.example)) and run `pnpm db:seed` to bootstrap the `admin` account for `/admin` and `POST /api/matches/:id/simulate`.

---

## 9. Deployment Instructions

### Option A (Recommended Single Live Link): Railway / Render / Fly.io + Neon PostgreSQL
Deploy Next.js, REST APIs, `/ws` WebSocket Hub, and the 2.5s Ball Simulator on **one single public URL** using [unified-server.ts](src/server/unified-server.ts) so both `https://<live-link>/api/*` and `wss://<live-link>/ws` work on the same origin:

1. **Provision Neon PostgreSQL** (via Neon dashboard or Vercel Neon integration) and copy `DATABASE_URL` (plus `DATABASE_URL_UNPOOLED` if using a pooled string).
2. **Create a Node Web Service on Railway / Render / Fly.io** from your GitHub repo:
   - **Install Command**: `pnpm install --frozen-lockfile`
   - **Build Command**: `pnpm run build:unified`
   - **Start Command**: `pnpm run start:unified`
   - **Healthcheck Path**: `/api/health`
3. **Set Environment Variables**:
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = `<Neon PostgreSQL URL>`
   - `DATABASE_URL_UNPOOLED` = `<Neon unpooled URL>` *(optional if `DATABASE_URL` is direct)*
   - `JWT_SECRET` = `<32+ char secret>`
   - `SIMULATOR_SECRET` = `<32+ char secret>`
   - `GEMINI_API_KEY` = `<Google AI Studio key>` *(optional; fallback runs if omitted)*
   - `REDIS_URL` = `<Redis URL>` *(optional, for `G1` multi-instance scaling)*
   - Do **not** set `NEXT_PUBLIC_WEBSOCKET_URL` — the client automatically connects same-origin to `wss://<your-live-domain>/ws`.
4. On startup, `start:unified` automatically applies `prisma migrate deploy`, ensures `demo` exists, binds Next.js + `/ws` to `process.env.PORT`, and runs the 2.5s ball simulator.

### Option B (Split Architecture): Vercel + Persistent Worker
If deploying the Next.js frontend on Vercel with Neon integration ([vercel.json](vercel.json) runs [scripts/vercel-build.ts](scripts/vercel-build.ts)), deploy the same repo separately on Railway/Render with `pnpm run worker` (`WS_PORT`/`PORT`), set `NEXT_PUBLIC_WEBSOCKET_URL=wss://<worker-domain>/ws` and `REALTIME_INTERNAL_URL=https://<worker-domain>` on Vercel, and redeploy.

---

## 10. AI Usage Log

- **Tools used**: Antigravity (coding assistant) and Google Gemini (`gemini-3.5-flash-lite` runtime integration).
- **Generated / Assisted**: Next.js App Router structure, Prisma dual-provider setup, WebSocket hub + Redis Pub/Sub bridge, cricket simulator, PWA/offline/voice enhancements, and Vitest test suites.
- **Manually Reviewed & Verified**:
  - Legal-ball over arithmetic and wide/no-ball rules (`src/lib/cricket/engine.ts`)
  - Race-safe WebSocket replay/live buffering order (`src/server/websocket/hub.ts`)
  - Rate-limit check prior to AI moderation (`src/server/services/chat-service.ts`)
  - Verified `tsc --noEmit` and all 24 Vitest tests across 6 suites.
