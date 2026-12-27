# Closed beta iteration

## Gate before inviting wallets

1. Paper buy → mark → close works for each beta user.
2. `LIVE_TRADING=true` only with a non-empty `LIVE_ALLOWLIST` and a tested kill switch.
3. `max_order_sol` remains at the beta hard cap in `trading-config.json`.
4. Onboarding (`/onboarding`) and legal draft (`/legal`) reviewed.
5. Uptime + optional Sentry receiving events (see docs/OPS.md).

## Iterate from calibration

- Run calibration against at least a week of outcomes.
- Adjust `packages/core/risk-config.json` weights/thresholds from evidence — never invent PASS.
- Keep `SOCIAL_DECISION_HOOKS=false` until shadow social data is reviewed; when enabled, hooks only downgrade PASS→UNVERIFIED.

## Exit criteria toward public launch

- Penetration checklist in docs/SECURITY.md checked.
- Legal sign-off for Nigeria (+ other targets) recorded.
- Beta users complete paper→live without support tickets for seed phrases or custodial confusion.
