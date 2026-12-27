# Security checklist (Phase 6 closed beta)

## Always on

- Non-custodial: private keys and seed phrases never leave the browser wallet.
- `LIVE_TRADING` defaults false. Live also requires `LIVE_ALLOWLIST` and a clear kill switch (`LIVE_KILL_SWITCH` or `POST /api/admin/kill-switch`).
- Fail closed: missing provider data → `UNVERIFIED`, not tradable.
- Session cookies are httpOnly; `SESSION_SECRET` is required.
- Proxy (`apps/web/proxy.ts`) applies security headers, optional CORS allowlist (`CORS_ALLOWED_ORIGINS`), and per-IP rate limits on `/api/auth`, `/api/trade`, `/api/admin`.

## Review before public launch

- [ ] Dependency audit: `pnpm audit` and fix high/critical issues.
- [ ] Secrets only in host env / secret manager — never committed.
- [ ] Confirm production `CORS_ALLOWED_ORIGINS` lists only the official app origin(s).
- [ ] Confirm `CALIBRATION_ADMIN_WALLET` is set for kill-switch and calibration admin routes.
- [ ] Push / email notifications never deep-link to wallet-connect phishing pages; they open in-app paths only.
- [ ] Official domain is visible in the app chrome (`OfficialDomain` component).

## Phishing defense

- Display the configured `NEXT_PUBLIC_APP_ORIGIN` (or host) in the header.
- Notifications link to `/explore/...`, `/portfolio`, `/settings` — never to third-party connect URLs.
- Copy never asks for a seed phrase.
