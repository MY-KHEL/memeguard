# Roadmap

Code exists for Phases 0 to 7 of [SPEC.md](SPEC.md). Written is not the same as proven: a phase is done only when its acceptance test has a dated entry in [ACCEPTANCE.md](ACCEPTANCE.md).

Report security problems privately to the repository owner. Do not list open ones here.

| Stage | Goal | Finished when |
|---|---|---|
| 0 | Save the work, clean baseline, automatic checks | All GitHub checks are green |
| 1 | Correct the risk checks, held-coin alerts, paper limits, calibration timing and provider costs | Each fix has a test that failed before it |
| 2 | Run on one server with Docker, HTTPS, backups and monitoring for seven days | Phases 0 to 4 are proven with no gaps in the results |
| 3 | Paper beta: security checklist, documents, paper auto-sell | Testers finish the paper path without help |
| 4 | Live trading for the owner's wallet only, tiny amounts | Real trades match the chain |
| 5 | Auto-sell for live trades | A stop sells with the browser closed |
| 6 | Real social data under a daily budget | Missing data shows as unknown, never zero |
| 7 | Later backlog, SPEC section 10 | Each item ships separately |

## Decisions

- **Selling is always allowed.** A BLOCKED verdict, an old report, the kill switch and the allowlist stop buying only.
- **Auto-sell is available but off by default.**
- **Hosting:** one server running web, worker, Postgres and Redis in Docker.
- **First launch:** testers use paper trading. Only the owner's wallet trades live.
