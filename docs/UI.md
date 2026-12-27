# Meme Guard interface

This document is the visual specification for the web app and the inventory of behavior a restyle must keep. A later implementation may change layout, type, color, spacing, and the chrome around controls. It must not change routes, query parameters, API calls, form fields, verdict rules, or the copy listed under [Language](#language).

The product is a risk desk, not a casino. The screen should feel quiet, precise, and expensive in the way a well-set newspaper page does: lots of air, one accent, hairline rules, and numbers that can be read at a glance. Verdict color is the only loud signal.

## Visual system

### Type

- Keep Geist Sans for prose and Geist Mono for every number, address, timestamp, rule name, and score.
- Page titles are `text-2xl`, semibold, tight tracking. The home headline is the only display size (`text-4xl`, `text-5xl` from `sm`).
- Supporting copy is `text-sm` in the muted foreground, with relaxed line height. Captions and meta are `text-xs` or `text-[11px]`.
- Section labels inside cards are uppercase, wide tracking, 11px, muted. They label; they do not shout.
- Do not introduce a second display face, a script, or a condensed trading font.

### Color

- One accent, the existing primary. Use it for the live-feed dot, the primary action, and the selected nav state. Do not paint profit, loss, and the brand accent with the same hue.
- Pass is emerald. Blocked and destructive errors are red. Unverified is a quiet outline in the muted foreground. These three never share a color, including in dark mode.
- Positive 1h change is emerald. Negative 1h change is red. A missing change is muted, not green.
- Authority revoked is emerald. Authority still live is red, with the warning hint under the value.
- Regime and disclosure stay amber when they are warnings. HOT may use the accent wash. NEUTRAL stays muted. COLD stays amber.
- Cards are the card surface with a 1px ring at low contrast (`ring-foreground/10`). No drop shadows on page cards. The notification panel is the one surface that may lift, because it floats over the page.
- Borders are `border-border`. Dividers inside lists are 80% of that, so a table does not look like a spreadsheet grid.

### Shape and space

- Page column is `max-w-6xl`, padded `px-4` and `sm:px-6`. Vertical rhythm of a page is `gap-4` between sections, `gap-6` on the coin page.
- Cards use `rounded-2xl`. Controls use `rounded-lg`. The theme switch is a pill. Avatars are circles.
- Stat grids are 2 columns, 4 from `md`.
- Touch targets on filters, tabs, and the mobile menu are at least 32px tall.
- Hover on a row is a muted wash, not a scale or a glow.

### Motion

- Loading placeholders are a soft pulse of the same height as the content they replace. The chart placeholder is 360px tall.
- Do not add page transitions, parallax, or animated numbers. Live values simply replace.

### Themes

Light, dark, and system remain. The control is a radiogroup labelled "Color theme" with Light, Dark, and System. The choice is stored and applied before paint so the page does not flash. Every color above has a dark counterpart. Do not ship a theme that removes the amber disclosure.

## Language

These lines are product rules, not decoration. A restyle keeps the meaning even if a line wraps differently.

- "Risk-reduced, not risk-free."
- Nothing is "safe", "guaranteed", or a promise of profit.
- PASS means every hard filter passed and a score exists. The badge title is: "Passed every hard filter and has a risk score. Risk-reduced, not risk-free."
- BLOCKED means at least one hard filter failed. Visible, never tradable.
- UNVERIFIED means a source was missing or the coin has not been evaluated. Fail closed: not tradable.
- Score bands, shown with the underscore as a space: LOWER RISK from 75, MEDIUM from 50, HIGH below 50. HIGH is still a pass. It is not a block.
- "Meme Guard never asks for a seed phrase or private key." The footer states that the app never holds funds, seed phrases, or private keys.
- A disabled risk rule shows the detail "rule disabled in config". That is a pass because the rule is off, and the row must still be visible. Do not hide it or restyle it as a check that ran.

## Global chrome

The shell is [apps/web/app/layout.tsx](../apps/web/app/layout.tsx). It wraps every route.

```
header (sticky)
regime strip
risk disclosure
main
footer
```

### Header

Sticky, `z-40`, 56px tall and 64px from `sm`, hairline bottom border, background at 75% opacity with a backdrop blur.

Left to right:

1. Menu button, visible below `lg`, `aria-label` "Open menu". It opens a left sheet titled "Meme Guard", no wider than 20rem. The sheet lists the six links stacked, then the live-status line. Choosing a link closes the sheet.
2. Wordmark "Meme Guard", semibold, links to `/`.
3. Desktop nav from `lg`. Links, in order: Explore, Trade, Portfolio, Journal, Settings, Calibration. The current page is `aria-current="page"` and uses the secondary button style. A route matches when the path equals the href or starts with `href/`, so `/explore/[mint]` keeps Explore current. Other links are ghost buttons.
4. A right-hand cluster, pushed to the end:
   - Live status, hidden below `lg` (it lives in the sheet instead). A 6px dot and the word "Live" in the accent when the feed socket is up, or "Feed paused" in muted when it is not.
   - Theme radiogroup.
   - Notification bell. Rendered only after sign-in.
   - Wallet button.

### Regime strip

A full-width hairline bar under the header, same page width as the header content.

- Always shows "Market regime" and one of HOT, NEUTRAL, COLD.
- When a snapshot has loaded, append "BTC {trend} · ETH {trend} · SOL {trend}". A missing trend is an em dash.
- COLD adds: size caps are reduced to the configured cold multiplier, shown as a percent, and paper trading remains available inside the tighter limits. The bar is amber.
- HOT and NEUTRAL add: "Risk-reduced, not risk-free. Regime updates within the hour."

The regime value updates from the live feed. The trend words come from the last fetched snapshot.

### Risk disclosure

A full-width note, `role="note"`, amber in both themes, centered, under the regime strip:

"Meme coins can go to zero. Meme Guard reduces avoidable risk; no check removes all risk. Nothing here is a promise of profit."

It is not dismissible.

### Footer

Hairline top border, centered, muted, small:

"Non-custodial. Meme Guard never holds funds, seed phrases or private keys. Risk-reduced, not risk-free."

### Page titles

Each route sets `document.title` to "{Name} · Meme Guard". The coin page uses a shortened mint. Home is "Meme Guard".

## Home

Route: `/`. Source: [apps/web/app/page.tsx](../apps/web/app/page.tsx).

### Layout

Two stacked regions, `gap-14`, the first inset slightly from the top.

**Hero.** Max width about 48rem.

- Eyebrow, uppercase, tracked, accent: "Risk-reduced · Non-custodial".
- Headline: "Meme coin trading with the avoidable losses blocked."
- One paragraph: the app blocks rugs, honeypots, and bundled supply, then enforces sizing, stops, and cooldowns. Every verdict shows the rule, the value, and the threshold. The user connects their own wallet and signs every transaction. End on "Risk-reduced, not risk-free."
- Two links: Explore (primary, large) to `/explore`, Trade (outline, large) to `/trade`.

**System status.** A small muted heading "System status", then the worker health card, then one caption: "Risk config version {CONFIG_VERSION}. Thresholds live in packages/core/risk-config.json and are calibrated from outcome data." The version is read from the package, not typed into the page.

### Worker health

Polls every 10 seconds.

| State | What shows |
| --- | --- |
| Loading | "Checking worker health..." |
| Error | "Health check failed" and the message in mono |
| Ready | A dot and "Worker healthy", "Worker degraded", or "Worker unavailable", plus the check time in 24-hour form |

When the worker is reachable, the card lists Postgres and Redis (dot, latency in ms, or the error), uptime and version, then Scanner, Risk, Regime, Outcomes, and Alerts. Each job shows a green dot when fresh and a red dot when stale. The detail is the last error, or cycle time and last run, plus tracked count on Scanner and report count on Risk. A job with no row says "waiting". A missing run inside the grace window says "starting"; after it, "stuck". When the worker is unreachable, show its error in mono and omit the rows.

## Explore

Route: `/explore`. Source: [apps/web/components/explore/explore-table.tsx](../apps/web/components/explore/explore-table.tsx).

Purpose: every coin the scanner has seen, including blocked and unverified. The list is a research surface. It is not a buy list.

### Header row

Title "Explore". Subcopy: every fresh Solana coin the scanner sees, including blocked and unverified ones. Badges are risk-reduced signals, not guarantees.

On the right, wrapping on small screens: "{n} tracked", "updated {local time}" once a response has arrived, and a toggle button. The toggle reads "Pause live" or "Resume live" and sets `aria-pressed`.

### Filters

One wrapping row. The URL is the source of truth, so a filtered view can be shared and survives refresh. Changing any filter removes `cursor`.

| Control | Query key | Behavior |
| --- | --- | --- |
| Search, `aria-label` "Search coins" | `q` | Placeholder "Search name, ticker or paste a contract address". The draft updates as the user types. The URL updates 350ms after they pause. |
| Launchpad select, `aria-label` "Launchpad" | `launchpad` | "All launchpads", then pump.fun, moonshot, launchlab, meteora-dbc. |
| Verdict select, `aria-label` "Verdict" | `verdict` | "All verdicts", then PASS, BLOCKED, UNVERIFIED. |
| Min liq $ | `minLiquidity` | Number, min 0. Applied on blur or Enter. |
| Min vol 24h $ | `minVolume24h` | Same. |
| Max age h | `maxAgeHours` | Same. |
| Clear | — | Shown only when any of the above is set. Empties the search draft and replaces the URL with the bare path. |

Sort and direction are also in the URL: `sort` is one of `first_seen`, `market_cap`, `volume_24h`, `liquidity`, `age`. `dir` is `asc` or `desc`. Clicking the active sort flips direction. Clicking another sort selects it descending.

### Table

Horizontal scroll, minimum width about 880px, so phones scroll rather than drop columns. Columns, in order:

1. Coin. Avatar or a plain circle. Symbol, or a shortened mint. Launchpad chip when present. Second line: name, a middle dot, shortened mint. The whole cell links to `/explore/{mint}`.
2. Verdict badge, with the score beside PASS only.
3. Price. Not sortable.
4. Market cap. Sortable, label "Market cap".
5. Volume 24h. Sortable.
6. Liquidity. Sortable.
7. Pair age. Sortable, label "Pair age".
8. 1h change. Not sortable. Colored by sign.
9. Seen. Sortable as `first_seen`, label "Seen", shown as "{age} ago".
10. Links. DexScreener and Solscan, compact labels "DEX" and "SOL". Clicks do not follow the row link.

An active sort header shows an arrow. Numbers are mono and right-aligned in spirit; keep them tabular.

### States

- Loading, no rows yet: one cell, "Loading coins…".
- Empty, with a search: "No tracked coin matches. New coins appear within about 30 seconds of being listed."
- Empty, without a search: "No coins yet. The worker scanner fills this list within about 30 seconds of starting."
- Error: an alert, "Could not refresh the list.", the message, and Retry. If rows already exist, add "Showing the last successful result." and keep them.

### Live behavior

- The visible mints are subscribed to the quote feed. Price, cap, liquidity, volume, and 1h change update in place.
- A full refetch runs every 120 seconds while the tab is visible, unless live is paused.
- "Load more" appears when `nextCursor` is set. It appends the next page, drops duplicate mints, and pauses the 120-second refresh so paging is not reset to page one. The button is outline, centered.

Do not remove blocked or unverified rows from this page. Do not add a buy button to a row.

## Coin

Route: `/explore/[mint]`. Source: [apps/web/app/explore/[mint]/page.tsx](../apps/web/app/explore/[mint]/page.tsx).

A mint that does not look like a Solana address, or a mint with no stored token, is a 404. The page is server-rendered for the stored row and metadata. Chart, holders, and the risk report load on the client. The page does not call risk providers itself.

### Breadcrumb

"Explore" links to `/explore`. Then a slash and the mint shortened to six characters each side, in mono.

### Identity

A row that stacks on small screens and sits beside the price from `md`.

- Avatar, 48px circle, or an empty circle when there is no image. The image is decorative (`alt=""`).
- Title: symbol, or the shortened mint. Beside it, the live verdict badge, and a muted mono chip with the launchpad when one exists.
- Name, or "Name unknown".
- Full mint, selectable, breaking onto more than one line if needed, plus DexScreener and Solscan.

**Price block.** Live price, and the 1h change colored by sign. The same live object feeds the market stats below, so the header price and the stat grid do not disagree.

### Stat grid

Eight cells, two columns, four from `md`. Each cell is a label, a mono value, and an optional hint. The 1h change stays in the price block, not in this grid. Market cap, liquidity, and volume update from the same live quote as the price.

| Label | Value | Tone |
| --- | --- | --- |
| Market cap | USD | — |
| Liquidity | USD | — |
| Volume 24h | USD | — |
| Pair age | age from `createdAt` | — |
| Supply | formatted supply, or an em dash | Hint "Helius" or "needs Helius" |
| Decimals | the number, or an em dash | — |
| Mint authority | "revoked", a shortened address, or an em dash when metadata is not from Helius | Green when revoked, red when live. Hint when live: "supply can still be inflated" |
| Freeze authority | same pattern | Hint when live: "accounts can be frozen" |

When metadata did not come from Helius, show a notice titled "On-chain metadata unavailable": Helius is not configured or did not answer, so supply and authority are unknown. Unknown is unverified, not safe.

### Trade gate

A quiet panel whose sentence depends on the live verdict, which can move after the page loaded:

- UNVERIFIED: a source was missing or the coin has not been evaluated. Unverified coins are never tradable here.
- BLOCKED: a hard filter failed. It stays visible so the reader can learn from it, and it is never tradable here.
- PASS: the coin passed the hard filters. That is risk-reduced, not safe.

Under the sentence, the paper-buy form. On PASS it is usable. On BLOCKED the form is replaced by the reason "BLOCKED coins have no buy button." On UNVERIFIED the reason is "UNVERIFIED coins are never tradable." Do not render a working submit button in those two cases.

### Risk report

Card titled "Risk report", with the verdict badge on the right.

- Loading: "Loading stored report…"
- Error: the error message, title still "Risk report".
- Ready: a one-sentence summary, then meta, then the rule table.

Summary:

- BLOCKED: "Blocked by {comma-separated failing rule names, or 'a hard filter'}. Visible so you can see why; never tradable here."
- UNVERIFIED and pending: "Not evaluated yet. The worker has been asked to write a report; this page never calls providers itself."
- UNVERIFIED otherwise: "Unverified because a source was missing or down ({sources, or 'unknown'}). Fail closed: not tradable."
- PASS: "Passed every hard filter with score {score or an em dash}. That is risk-reduced, not safe."

Meta line: "Config {version}", then the band with the underscore turned into a space when a band exists, then "evaluated {local datetime}" unless the report is pending.

The table scrolls sideways below about 28rem. Columns: Rule, Value, Threshold, Result. Rule titles are plain language (for example "Mint authority revoked"), not snake_case ids. A rule's `detail` sits under the title, muted; the data source sits under that in mono. Value and threshold use readable units (% , SOL, ×, $) when the rule implies them. Result is "Pass" / "Fail" / "Unverified" and colored. Null is an em dash. Booleans are "yes" and "no".

When `factors` is non-empty, a heading "Score factors" and a list. Each row is a plain-language factor title, "(not scored yet)" or "(data missing)" when those flags are set, the detail underneath, and the score to two decimals or an em dash.

When `unavailableSources` is non-empty: "Unavailable sources: {comma list}".

The report refetches when a live verdict timestamp arrives for this mint.

### Price chart

Card titled "Price". A tablist labelled "Timeframe" with `1m`, `5m`, `15m`, `1h`, `4h`, `1d`. Default `1m`. The selected tab is `aria-selected`.

| State | What shows |
| --- | --- |
| Loading | 360px pulse |
| Request error | "Chart unavailable" plus the message, and Retry |
| Provider not ok | "Chart unavailable" plus a reason from the provider code: not configured, rate limited, timed out, not found, unexpected response, or unavailable. Retry |
| Empty list | "No candles yet" and "{source} has no {tf} history for this pair yet. Try a smaller timeframe or check back shortly." No retry button |
| Candles | The chart. `1m` may show seconds. Caption, right-aligned mono: "{n} candles · {source} · cached · {time}". Omit "cached" when the response was fresh |

The chart refetches every 30 seconds while the tab is visible. Live quotes paint the latest candle. A Birdeye history may also take a live candle bar. Switching timeframe starts a new request. Do not draw a chart from an empty or failed response.

### Holders and snapshots

Two columns from `lg`, stacked below that.

**Top holders.**

- Loading: "Loading holders…"
- Error or a failed provider: "Holders unavailable", the reason, Retry.
- Empty success: "No holder data returned by {source}."
- Rows: rank, shortened address linking to `https://solscan.io/account/{address}` in a new tab with no referrer, a "token acct" chip when the address is a token account rather than the owner, the amount, and the percent to two decimals or an em dash. Caption: source, "cached" when cached, and "· % needs total supply (Helius)" when any percent is null.

**Recent scanner snapshots.** Up to 12, newest first. Columns: Time (UTC clock from the timestamp), Price, Mcap, Liq, Vol 5m. Empty: "No snapshots yet. The scanner refreshes tracked coins every cycle."

### Closing line

Muted, small: "First seen {age} ago · last refreshed {age} ago" or "never" · the dex id or "dex unknown".

## Trade

Route: `/trade`. Source: [apps/web/app/trade/page.tsx](../apps/web/app/trade/page.tsx).

Purpose: the only place a list of buys is offered, and only for coins whose latest report is PASS, newer than the report-age cap, ranked by score. Each row shows 1h and 24h volume. Paper fills use the live Jupiter quote, including impact. The intro says that passing filters is risk-reduced, not safe.

An invisible watcher reloads this server page about 400ms after any verdict is saved, including a new PASS the page was not already watching.

### Empty

A card: "No coins currently pass with a fresh report. Quiet volume, missing data, and reports older than the age cap stay off this list. BLOCKED and UNVERIFIED never appear here."

### Row

A card.

- Left: avatar, symbol or six mint characters, PASS badge with score, band in mono with the underscore as a space. Under that, the candidate summary, truncated. The identity block links to the coin page.
- Right, from `sm`: mcap, "1h {usd} · 24h {usd}", liquidity. Below `sm` those three sit on one line under the identity.
- Quotes and the verdict subscribe to the live feed. If the live verdict becomes BLOCKED or UNVERIFIED, replace the form with "Verdict flipped to {verdict}. Not tradable."

### Paper buy

Used here and on the coin page. Same fields, same gates.

Signed out: "Connect a wallet and sign in to paper trade. Meme Guard never asks for a seed phrase." No fields.

Signed in:

- Title "Paper buy {symbol}" and "{balance to 3 decimals} SOL virtual".
- Size (SOL). Number, min 0.01, step 0.01. Default "1".
- Why I am buying. Textarea. Must reach the configured minimum thesis length.
- What would make me sell. Textarea. Must reach the configured minimum sell-reason length.
- Stop-loss %. Number, 1 to 90. Default from config.
- A standing note: default scale-out is 30% at 2x, 30% at 3x, 40% at 5x. Stops on thin liquidity can slip or fail. Passing filters is risk-reduced, not safe.
- When a preview exists: "Quote {price} SOL/token · impact {pct} · out {amount}". The preview is requested when the form is ready, and again every 8 seconds.
- The submit button reads "Paper buy", or "Filling…" while the request is in flight. It stays disabled until size is above zero, both texts meet their minimums, and there is no disabled reason. A hint under the button says which of those is missing, using the configured character counts.
- Success: "Paper buy filled at the live quote. Risk-reduced, not safe."
- Failure: the API message, or "Buy failed".

**FOMO.** If the 1h change, or the preview flag, meets the configured threshold, the first submit does not buy. An amber panel asks: "This coin is already up a large percentage in the last hour. Would you still buy at this price with no chart in front of you?" Actions: "Yes, still buy" and "Cancel". Only the first confirms and then submits. Cancel dismisses the panel and does not buy.

The ladder sent with the buy is the configured default. Do not invent a different ladder in the form.

## Portfolio

Route: `/portfolio`.

Intro: open paper positions, mark-to-market PnL, exposure, and limit status. Stops on thin liquidity can slip or fail.

| State | What shows |
| --- | --- |
| Signed out | "Sign in to see paper positions. No seed phrase is ever requested." |
| Error | The message, in red |
| Loading | "Loading portfolio…" |
| Ready | Four stats, then the lock banner if needed, then the positions |

Stats: Paper cash, Equity, Exposure, each in SOL to three decimals. Limits shows "Daily loss lock", or "Cooldown", or "{max % per coin}% / {max open} open".

When the daily-loss lock is on, an amber banner: "Daily-loss lock is on. New paper buys are blocked until the next UTC day."

Empty positions: "No open paper positions."

Each open position is a card:

- Symbol, or a shortened mint, linking to the coin page.
- "mark {usd} · uPnL {sol} SOL ({percent})". Mark price prefers the live tick.
- "Thesis: {text}".
- If the stop level is hit: "Stop level hit. Stops on thin liquidity can slip or fail."
- If ladder multiples have hit: "Ladder hit: {n}x, …".
- If a recheck is due: "This position is up substantially. Would you buy it now at this price?" and a text button "Acknowledged", which records the acknowledgement and reloads the portfolio.
- An outline button "Close paper", labelled "Selling…" while that position is closing. It closes the whole position.

Open mints are subscribed to quotes. The portfolio reloads when the live session says positions changed.

## Journal

Route: `/journal`.

Intro: one entry per closed paper position, with the thesis, the result, and a mistake tag.

| State | What shows |
| --- | --- |
| Signed out | "Sign in to see your journal." |
| Error | The message |
| Empty | "No closed paper trades yet." |

Each entry is a card: symbol, or mint, or "Position"; "Thesis: {text}"; the outcome notes; a label "Mistake tag" and a select. The select starts at "Set tag…" and offers oversized, ignored red flag, emotional entry, no exit plan, and other (the stored values use underscores; the labels use spaces). Choosing a tag saves it and reloads the list. Choosing the empty option does nothing.

## Settings

Route: `/settings`.

Intro: wallet sign-in, discipline limits, and in-app alert preferences. Meme Guard never asks for a seed phrase or private key. The form column stays narrow, about 32rem.

Signed in, a mono line: "Signed in as {wallet}. Paper balance {sol} SOL." Then "Regime {regime}." when known. In COLD, add that effective size caps are the configured percent of the values below.

Signed out: "Connect Phantom or Solflare and sign a message to create a session. Meme Guard never asks for a seed phrase." Plus a small "Dev sign-in" button. On failure: "Dev sign-in is off. Set DEV_WALLET in .env." or the API message. This button is a local development aid. Keep it visually secondary. Do not make it look like the real wallet connect.

Limit fields are numbers. Each label includes the configured min and max. The saved value is clamped to those bounds. Do not hardcode the numbers into the label; read them from trading config.

- Max % per coin
- Max open positions
- Low-mcap % cap
- Daily loss %
- Cooldown minutes after a loss
- HIGH-risk % cap

**Alerts.** Heading "Alerts". "In-app alerts fire once per event. Web push and email stay off until those providers are configured."

Checkboxes:

- New PASS coins
- Minimum PASS score (a number, beside the pass-coins toggle)
- Stop and ladder hits
- Daily loss lock
- Held coin turns BLOCKED
- Web push (not configured) — disabled, always unchecked
- Email (not configured) — disabled, always unchecked

"Save settings" is disabled until signed in, and reads "Saving…" while the request runs. Success: "Saved. Limit values were clamped to the safe bounds." Failure: "Could not save" or the API message.

## Calibration

Route: `/calibration`.

Intro: per-rule precision from 24h outcomes. Thresholds stay in risk-config.json; this page only reports evidence. It does not edit a threshold.

Loading: "Loading outcomes…". Error: the message.

A lead sentence: "{n} twenty-four-hour outcomes" and, when a range exists, "from {date} to {date}". Then either "A week of history is available." or "Need at least a week of outcome rows before treating rates as evidence."

Three tables. Each has a title, horizontal scroll, and an empty line instead of a blank table.

1. **Blocked rules vs rugs (24h drop).** Columns: rule, blocked count, rugged count, rugged rate as a whole percent or an em dash. Empty: "No BLOCKED outcomes yet. Helius 429s keep many coins UNVERIFIED."
2. **PASS coins by score band (avg 24h return).** Columns: band, pass count, average return to one decimal with a percent sign, or an em dash. Empty: "No PASS 24h outcomes yet."
3. **Config versions.** Columns: version, report count, rugged count. No empty override; an empty body is acceptable.

This page must not grow a control that writes `risk-config.json`.

## Shared components

### Verdict badge

Three variants only.

| Verdict | Look | Title |
| --- | --- | --- |
| PASS | Solid accent badge, mono, plus the score at reduced opacity when it is a number | Passed every hard filter and has a risk score. Risk-reduced, not risk-free. |
| BLOCKED | Destructive | Failed at least one hard filter. Visible, never tradable. |
| UNVERIFIED | Outline | No risk report yet or a data source was unavailable. Not tradable until verified. |

The title is the tooltip. Do not abbreviate the words. Do not add a fourth verdict.

### Wallet

States, in order:

- Session still loading: a muted ellipsis. No button.
- Signed in: shortened wallet from `sm` up, and "Disconnect". Disconnect ends the session and the wallet connection.
- Signed out: one button. Label is "Connect wallet", "Connecting…", "Sign in", or "Signing…". Below `sm` the idle label shortens to "Connect". The button is disabled while connecting or signing.

Connect prefers an installed Phantom, otherwise the first installed wallet, otherwise opens the wallet modal and explains that the page must be opened in Chrome or Brave with Phantom installed, because the embedded preview cannot see the extension. After the wallet connects, the app requests a nonce and a message signature, then verifies it. Rejection copy: "Rejected in the wallet. Click Connect wallet to try again." Other errors show the wallet or API message, on the right of the button from `md`, and under it on smaller screens.

Signing happens in the browser. The interface never asks for a seed phrase, a private key, or a password.

### Notifications

Hidden until signed in. A ghost icon button, `aria-label` "Notifications". Unread count is a destructive pill, "9+" above nine.

The panel anchors to the right of the button, no wider than the viewport minus 2rem, max list height 20rem. Title "Notifications" and a link button "Mark all read". Empty: "No alerts yet." Each item is a button with a title and a body. Urgent items are red. Activating an item marks that one read. The list refreshes when the live feed says notifications changed.

### External links

Always a new tab, `noopener noreferrer nofollow`. DexScreener uses the pair address when one exists, otherwise the mint. Solscan uses the mint. Compact labels are "DEX" and "SOL"; full labels are "DexScreener" and "Solscan". In a table row, the click must not also open the coin page.

### Provider notice

A short title, a detail sentence, and an optional "Retry" text button. Used by the chart, the holders list, and the metadata warning. Retry repeats the same request. It does not change the verdict.

## Responsive behavior

| Width | What changes |
| --- | --- |
| Below `lg` (1024px) | Nav moves into the sheet. Live status moves into the sheet. Header stays one row. |
| Below `md` | Coin header stacks. Stat grid is two columns. Trade-row market figures move under the name. |
| Below `sm` | Wallet label shortens. Wallet address hides. Page padding stays 16px. Tables scroll; they do not drop the verdict column or the rule column. |

Do not build a separate mobile information architecture. The same controls exist; they wrap or scroll.

## What a restyle must not change

- Routes: `/`, `/explore`, `/explore/[mint]`, `/trade`, `/portfolio`, `/journal`, `/settings`, `/calibration`.
- Explore query keys: `q`, `launchpad`, `verdict`, `minLiquidity`, `minVolume24h`, `maxAgeHours`, `sort`, `dir`, `cursor`.
- The six nav labels and their order. Explore stays current on a coin page.
- Any control in this document, including Clear, Pause live, Load more, Retry, the timeframe tabs, Dev sign-in, Acknowledged, Close paper, the mistake-tag select, Mark all read, and both FOMO buttons.
- A working paper buy on anything other than a live PASS.
- Blocked and unverified coins on Explore. They stay in the table.
- Wallet signing in the browser. No key, no seed, no custodian step.
- Thresholds, character minimums, stop bounds, the cold-regime multiplier, and the default ladder. They are read from config. The page displays them; it does not invent them.
- The words in [Language](#language), the disclosure, and the footer.
- A disabled rule still rendered as its own row, with the detail that it is disabled in config.
- Calibration as a report. It does not save a new threshold.
- 404 for a mint that is not a mint, or for a mint the app has never stored.
