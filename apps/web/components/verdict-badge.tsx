import type { Verdict } from "@meme-guard/shared-types";
import { Badge } from "@/components/ui/badge";

const STYLES: Record<Verdict, { variant: "default" | "destructive" | "outline"; label: string; title: string }> = {
  PASS: {
    variant: "default",
    label: "PASS",
    title: "Passed every hard filter and has a risk score. Risk-reduced, not risk-free.",
  },
  BLOCKED: {
    variant: "destructive",
    label: "BLOCKED",
    title: "Failed at least one hard filter. Visible, never tradable.",
  },
  UNVERIFIED: {
    variant: "outline",
    label: "UNVERIFIED",
    title: "No risk report yet or a data source was unavailable. Not tradable until verified.",
  },
};

export function VerdictBadge({ verdict, score }: { verdict: Verdict; score?: number | null }) {
  const s = STYLES[verdict];
  return (
    <Badge
      variant={s.variant}
      title={s.title}
      className={
        verdict === "PASS"
          ? "bg-emerald-700 font-sans tracking-wide text-white dark:bg-emerald-500 dark:text-emerald-950"
          : verdict === "BLOCKED"
            ? "bg-rose-700 font-sans tracking-wide text-white dark:bg-rose-500 dark:text-rose-950"
            : "border-stone-300 bg-stone-50 font-sans tracking-wide text-stone-600 dark:border-stone-600 dark:bg-stone-900 dark:text-stone-300"
      }
    >
      {s.label}
      {verdict === "PASS" && typeof score === "number" ? <span className="opacity-70">{score}</span> : null}
    </Badge>
  );
}
