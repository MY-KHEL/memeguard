# Ops and observability (Phase 6)

## Hosting

- Web: Next.js App Router (`apps/web`) on a Node host or Vercel-compatible runtime.
- Worker: `apps/worker` as a long-running Node process (scanner, risk, regime, social). Do not put long jobs in route handlers.
- Postgres + Redis: required. Docker Compose services `db` / `redis` for local; managed instances for beta.
- Env templates: root `.env.example`. Keep `LIVE_TRADING=false` until allowlist + kill switch are verified.

## Observability

- Structured logs: pino in web and worker (`LOG_LEVEL`).
- Optional Sentry: set `SENTRY_DSN` (and install `@sentry/nextjs`). Wired via `apps/web/instrumentation.ts`.
- Uptime: probe `GET /api/health` (and worker health if exposed) from an external checker every 1–5 minutes.
- Provider failures: circuit breaker keys `circuit:<provider>:open_until` in Redis; rate budgets `ratelimit:*`.
- Cost tracking: export provider call volume from Redis rate-limit counters or host metrics; Birdeye/Helius dashboards remain source of truth for billed usage.

## Load / backoff

- Provider client retries 429/5xx with exponential backoff (`packages/providers/src/http.ts`).
- Shared Redis rate limiters + circuit breakers trip after repeated upstream failures.
- Closed-beta load tip: run worker with conservative `RISK_PER_CYCLE` / `SOCIAL_PER_CYCLE` under provider plan limits.

## Closed beta gate

1. Paper path works end-to-end for each beta wallet.
2. Live allowlist contains only beta wallets; kill switch flips off new lives.
3. Sentry (or log drain) receives a test error.
4. Uptime check green for 24h.
