import Link from "next/link";

export const metadata = { title: "Onboarding · Meme Guard" };

export default function OnboardingPage() {
  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Onboarding</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Meme Guard is risk-reduced and non-custodial. Passing filters does not mean a coin is safe.
        </p>
      </header>

      <article className="flex flex-col gap-2">
        <h2 className="text-base font-medium">What BLOCKED means</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          A hard filter failed (mint authority live, sell simulation broken, concentration, and similar). BLOCKED coins
          are not tradable here. UNVERIFIED means data was missing or stale — also not tradable. Only a fresh PASS can
          be traded.
        </p>
      </article>

      <article className="flex flex-col gap-2">
        <h2 className="text-base font-medium">Why position limits exist</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Caps on size per coin, open positions, low-mcap exposure, daily loss, and cooldown after a losing trade exist
          so one meme cannot wipe the paper (or live beta) book. Regime COLD tightens size further.
        </p>
      </article>

      <article className="flex flex-col gap-2">
        <h2 className="text-base font-medium">What a stop-loss can and cannot do</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Stops are plans, not guarantees. On thin meme liquidity they can slip, gap, or fail to fill. Live sells still
          need a route and a wallet signature. Always assume exits can be worse than the stop price.
        </p>
      </article>

      <article className="flex flex-col gap-2">
        <h2 className="text-base font-medium">Paper first, then live</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Practice on Paper. Live stays off until the server flag, allowlist, and kill switch allow it. Live size is
          capped for beta. Meme Guard never asks for a seed phrase.
        </p>
      </article>

      <p className="text-sm">
        <Link href="/trade" className="underline underline-offset-2">
          Go to Trade
        </Link>
        {" · "}
        <Link href="/legal" className="underline underline-offset-2">
          Legal notes
        </Link>
      </p>
    </section>
  );
}
