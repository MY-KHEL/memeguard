export const metadata = { title: "Legal · Meme Guard" };

export default function LegalPage() {
  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Legal and compliance notes</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Draft for closed beta. Not legal advice. Counsel review required before public launch (Nigeria and other
          target markets).
        </p>
      </header>

      <ul className="list-disc space-y-3 pl-5 text-sm leading-relaxed text-muted-foreground">
        <li>
          Meme Guard is a non-custodial software interface. Users keep control of wallets; the product does not hold
          funds, private keys, or seed phrases.
        </li>
        <li>
          Risk scores and PASS/BLOCKED/UNVERIFIED verdicts are automated heuristics. They reduce some avoidable failure
          modes; they do not make trading safe or suitable for any person.
        </li>
        <li>
          No investment, brokerage, or deposit-taking service is offered. Live trading, when enabled, submits
          user-signed swaps through third-party routers (e.g. Jupiter) on Solana.
        </li>
        <li>
          Closed beta access may be limited by allowlist. Operators may disable new live trades via kill switch without
          notice.
        </li>
        <li>
          Nigeria and other jurisdictions: confirm local rules on crypto interfaces, marketing claims, and consumer
          disclosures with qualified counsel before opening to the public. Tax and AML/KYC obligations stay with the
          user and/or the operator entity as applicable.
        </li>
        <li>
          Notifications and emails must not deep-link to wallet-connect phishing pages. Official domain is shown in the
          app chrome when configured.
        </li>
      </ul>

      <p className="text-xs text-muted-foreground">
        Sign-off checklist lives in docs/SECURITY.md and docs/OPS.md. Public launch requires legal sign-off and a passed
        penetration checklist.
      </p>
    </section>
  );
}
