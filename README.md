# Meme Guard

A risk-reduced, non-custodial Solana meme coin app. It blocks avoidable losses (rugs, honeypots, bundled supply) and enforces discipline. It does not promise profit, and no check removes all risk. Meme coins can go to zero.

The full build spec lives in [docs/SPEC.md](docs/SPEC.md). Where the project stands and what comes next: [docs/ROADMAP.md](docs/ROADMAP.md). What has been proven: [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md).

## Layout

```
apps/web              Next.js: UI plus API route handlers
apps/worker           Node/TypeScript: scanner, risk reports, live quotes, regime, outcomes, alerts, social
packages/core         risk engine: hard filters, scoring, social scores, config
packages/providers    one module per external API
packages/db           Drizzle schema, migrations, client
packages/trading      paper fills, limits, exit plans, live order rules
packages/shared-types zod schemas and types shared by web and worker
```

## Run with Docker

```bash
cp .env.example .env
docker compose up --build
```

Postgres and Redis start, migrations run against the database, then the worker and web app start.
Open http://localhost:3000. The home page shows worker health.

## Run locally

Requires Node 20.9+ and pnpm 10.

```bash
cp .env.example .env
pnpm install
docker compose up postgres redis -d
pnpm db:migrate
pnpm dev
```

- Web: http://localhost:3000
- Worker health: http://localhost:4000/health

`pnpm dev`, `pnpm db:migrate` and `pnpm db:generate` load the root `.env` (via `dotenv-cli`) before running, so one file configures both apps. Stop the Docker `web` and `worker` containers first if they are running, or the ports will collide.

## Explore (Phase 1)

The worker scans DexScreener listing endpoints every `SCAN_INTERVAL_MS` (default 20 s), refreshes every coin seen in the last `TRACK_WINDOW_HOURS`, and stores snapshots for `SNAPSHOT_RETENTION_DAYS`. Open http://localhost:3000/explore to search by name, ticker or contract address, filter, sort, and open a coin for candles, holders and snapshots.

Data sources and what happens when one is missing:

| Data | Source | Without it |
| --- | --- | --- |
| Listings, price, liquidity, volume | DexScreener (no key) | Scanner keeps running, `lastError` in `/health` names the source, list keeps last good data |
| Candles | Birdeye if `BIRDEYE_API_KEY` is set, else GeckoTerminal (no key) | Chart shows "unavailable" with the reason |
| Holders, supply, mint and freeze authority | Birdeye for holders if configured, else Helius (`HELIUS_API_KEY`) | Panels show "not configured"; fields stay unknown, never zero |

## Risk, trading and alerts

- **Verdicts:** the worker runs hard filters, then scores the coins that pass. Every coin is `PASS`, `BLOCKED` or `UNVERIFIED`, with the reasons and numbers shown. Unverified and blocked coins cannot be bought. Thresholds live in [packages/core/risk-config.json](packages/core/risk-config.json).
- **Paper trading:** sizing caps, a daily-loss lock, a cooldown after losses, and a written reason for every buy. Settings live in [packages/trading/trading-config.json](packages/trading/trading-config.json).
- **Market mood, alerts, calibration:** the regime job runs every 30 minutes. Alerts cover stops, ladders, verdict changes and new PASS coins.
- **Live trading:** off by default (`LIVE_TRADING=false`) and never used with real money yet. Swaps are signed in the user's own wallet; the server never sees a key.
- **Social panel:** shadow mode. Without provider keys it shows sample data and does not affect verdicts.

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

GitHub runs the same four on every push, checks that the migration history matches the schema, and starts Docker Compose on an empty database.
