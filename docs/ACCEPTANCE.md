# Acceptance record

One row per acceptance test in [SPEC.md](SPEC.md). Fill in the date and the proof (test name, command output, screenshot or transaction) when it passes. "Code written" is not proof.

| Phase | Test | Date | Proof |
|---|---|---|---|
| 0 | `docker compose up` starts everything | 2026-12-27 | CI run 52179287652 on commit 954c3fa, 2026-12-27: Compose job on an empty database |
| 0 | Web app loads and shows worker health | | |
| 0 | Migrations run cleanly on an empty database | 2026-12-27 | CI run 52179287652 on commit 954c3fa, 2026-12-27: Compose job applies all migrations |
| 1 | Fresh coins show within 30 seconds of discovery | | |
| 1 | Search by contract address works | | |
| 1 | No provider error crashes a page | | |
| 2 | A known honeypot is BLOCKED with the right reason | | |
| 2 | A missing source gives UNVERIFIED and cannot be traded | | |
| 2 | Tests cover every hard filter and boundary | | |
| 3 | No limit can be exceeded | | |
| 3 | The daily-loss lock blocks buys until the next day | | |
| 3 | No position opens without a thesis | | |
| 3 | Paper profit and loss matches a manual calculation | | |
| 4 | Regime changes show within an hour | | |
| 4 | Alerts fire once per event | | |
| 4 | Calibration runs on at least a week of real outcomes | | |
| 5 | Tiny mainnet trades work end to end | | |
| 5 | A buy is refused if the verdict flips to BLOCKED | | |
| 5 | The kill switch stops all new live buys | | |
| 6 | Security checklist passed | | |
| 6 | Legal sign-off obtained | | |
| 6 | Beta users finish without support | | |
| 7 | Social snapshots are written and never affect trade gates | | |
| 7 | Missing keys show as missing, never as zero | | |
