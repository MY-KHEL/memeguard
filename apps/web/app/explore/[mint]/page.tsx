import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { looksLikeMint, type ScoreBand, type TokenDetail } from "@meme-guard/shared-types";
import { ExternalLinks } from "@/components/external-links";
import { CandlesPanel } from "@/components/token/candles-panel";
import { HoldersPanel } from "@/components/token/holders-panel";
import { RiskCard } from "@/components/risk/risk-card";
import { SocialIntelligencePanel } from "@/components/social/social-intelligence-panel";
import { ProviderNotice } from "@/components/token/provider-notice";
import { LiveMarket, LivePrice } from "@/components/token/live-stats";
import { LiveVerdictBadge, LiveTradeGate } from "@/components/token/live-verdict";
import { fmtAge, fmtNumber, fmtPrice, fmtUsd, shortAddress } from "@/lib/format";
import { loadOnChain, loadStoredToken } from "@/lib/token-detail";
import { latestRisk } from "@/lib/trading/execute";

export const dynamic = "force-dynamic";

// Server component: stored data renders at once and the Helius part streams in
// after it, so a slow Helius never holds up the page. Candles and holders load client-side.

export async function generateMetadata({ params }: PageProps<"/explore/[mint]">): Promise<Metadata> {
  const { mint } = await params;
  return { title: `${shortAddress(mint)} · Explore · Meme Guard` };
}

export default async function TokenDetailPage({ params }: PageProps<"/explore/[mint]">) {
  const { mint } = await params;
  if (!looksLikeMint(mint)) notFound();
  const [token, risk] = await Promise.all([loadStoredToken(mint), latestRisk(mint)]);
  if (!token) notFound();
  const scoreBand = (risk?.scoreBreakdown as { band?: ScoreBand } | null)?.band ?? null;

  return (
    <article className="flex flex-col gap-6">
      <nav className="text-xs text-muted-foreground">
        <Link href="/explore" className="hover:underline">
          Explore
        </Link>{" "}
        / <span className="font-mono">{shortAddress(mint, 6)}</span>
      </nav>

      <header className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          {token.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- remote hosts vary per token
            <img src={token.imageUrl} alt="" width={48} height={48} className="h-12 w-12 rounded-full bg-black/5 object-cover" />
          ) : (
            <span className="inline-block h-12 w-12 rounded-full bg-black/10 dark:bg-white/10" aria-hidden />
          )}
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
              {token.symbol ?? shortAddress(mint)}
              <LiveVerdictBadge mint={mint} verdict={token.verdict} score={token.riskScore} />
              {token.launchpad ? <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">{token.launchpad}</span> : null}
            </h1>
            <p className="text-sm text-muted-foreground">{token.name ?? "Name unknown"}</p>
            <p className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground">
              <span className="break-all select-all">{mint}</span>
              <ExternalLinks mint={mint} pairAddress={token.pairAddress} compact />
            </p>
          </div>
        </div>
        <LivePrice
          mint={mint}
          priceUsd={token.priceUsd}
          marketCapUsd={token.marketCapUsd}
          liquidityUsd={token.liquidityUsd}
          volume24hUsd={token.volume24hUsd}
          priceChange1hPct={token.priceChange1hPct}
        />
      </header>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <LiveMarket
          mint={mint}
          priceUsd={token.priceUsd}
          marketCapUsd={token.marketCapUsd}
          liquidityUsd={token.liquidityUsd}
          volume24hUsd={token.volume24hUsd}
          priceChange1hPct={token.priceChange1hPct}
        />
        <Stat label="Pair age" value={fmtAge(token.createdAt)} suppressHydrationWarning />
        <Suspense
          fallback={["Supply", "Decimals", "Mint authority", "Freeze authority"].map((label) => (
            <Stat key={label} label={label} value="…" />
          ))}
        >
          <OnChainStats mint={mint} />
        </Suspense>
      </section>

      <SocialIntelligencePanel mint={mint} />

      <section className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(20rem,1fr)] lg:items-stretch">
        <CandlesPanel mint={mint} />
        <div className="min-w-0 lg:sticky lg:top-4 lg:max-h-[calc(100vh-5rem)] lg:overflow-y-auto">
          <LiveTradeGate
            mint={mint}
            symbol={token.symbol}
            verdict={token.verdict}
            priceChange1hPct={token.priceChange1hPct}
            marketCapUsd={token.marketCapUsd}
            scoreBand={scoreBand}
          />
        </div>
      </section>

      <RiskCard mint={mint} />

      <div className="grid gap-6 lg:grid-cols-2">
        <HoldersPanel mint={mint} />
        <SnapshotsPanel snapshots={token.snapshots} />
      </div>

      <p className="text-xs text-muted-foreground" suppressHydrationWarning>
        First seen {fmtAge(token.firstSeenAt)} ago · last refreshed {token.lastSnapshotAt ? `${fmtAge(token.lastSnapshotAt)} ago` : "never"} · {token.dexId ?? "dex unknown"}
      </p>
    </article>
  );
}

async function OnChainStats({ mint }: { mint: string }) {
  const chain = await loadOnChain(mint);
  if (!chain) {
    return (
      <div className="col-span-2 md:col-span-4">
        <ProviderNotice
          title="On-chain metadata unavailable"
          detail="Helius is not configured or did not answer, so supply and authority fields are unknown. Unknown is treated as unverified, not as safe."
        />
      </div>
    );
  }
  const { mintAuthority, freezeAuthority } = chain;
  return (
    <>
      <Stat label="Supply" value={fmtNumber(chain.supplyUi)} hint="Helius" />
      <Stat label="Decimals" value={chain.decimals === null ? "—" : String(chain.decimals)} />
      <Stat
        label="Mint authority"
        value={mintAuthority ? shortAddress(mintAuthority) : "revoked"}
        hint={mintAuthority ? "supply can still be inflated" : undefined}
        tone={mintAuthority ? "bad" : "good"}
      />
      <Stat
        label="Freeze authority"
        value={freezeAuthority ? shortAddress(freezeAuthority) : "revoked"}
        hint={freezeAuthority ? "accounts can be frozen" : undefined}
        tone={freezeAuthority ? "bad" : "good"}
      />
    </>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
  suppressHydrationWarning,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "good" | "bad";
  suppressHydrationWarning?: boolean;
}) {
  const toneClass = tone === "good" ? "text-emerald-600 dark:text-emerald-400" : tone === "bad" ? "text-red-600 dark:text-red-400" : "";
  return (
    <div className="rounded-2xl bg-card p-3 shadow-[0_1px_1px_rgb(15_23_42/0.04),0_18px_40px_-28px_rgb(30_64_175/0.35)] ring-1 ring-slate-200/90 dark:shadow-none dark:ring-stone-800">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={`mt-1 font-mono text-sm ${toneClass}`} suppressHydrationWarning={suppressHydrationWarning}>
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function SnapshotsPanel({ snapshots }: { snapshots: TokenDetail["snapshots"] }) {
  const recent = [...snapshots].reverse().slice(0, 12);
  return (
    <section className="rounded-2xl bg-card p-4 shadow-[0_1px_1px_rgb(15_23_42/0.04),0_18px_40px_-28px_rgb(30_64_175/0.35)] ring-1 ring-slate-200/90 dark:shadow-none dark:ring-stone-800">
      <h2 className="mb-3 text-sm font-medium">Recent scanner snapshots</h2>
      {recent.length === 0 ? (
        <p className="text-sm text-muted-foreground">No snapshots yet. The scanner refreshes tracked coins every cycle.</p>
      ) : (
        <div className="max-w-full overflow-x-auto">
        <table className="w-full min-w-[22rem] text-xs">
          <thead className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="py-1 font-medium">Time</th>
              <th className="py-1 font-medium">Price</th>
              <th className="py-1 font-medium">Mcap</th>
              <th className="py-1 font-medium">Liq</th>
              <th className="py-1 font-medium">Vol 5m</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {recent.map((s) => (
              <tr key={s.ts} className="border-t border-border/80">
                <td className="py-1 text-muted-foreground">{s.ts.slice(11, 19)}</td>
                <td className="py-1">{fmtPrice(s.priceUsd)}</td>
                <td className="py-1">{fmtUsd(s.marketCapUsd)}</td>
                <td className="py-1">{fmtUsd(s.liquidityUsd)}</td>
                <td className="py-1">{fmtUsd(s.volume5mUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
    </section>
  );
}
