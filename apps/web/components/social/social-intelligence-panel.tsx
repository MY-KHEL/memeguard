"use client";

import { useEffect, useState } from "react";
import type { SocialIntelligenceDto } from "@meme-guard/shared-types";
import { api } from "@/lib/api-client";
import { humanizeSnake, resultLabel } from "@/lib/risk-labels";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

function scoreLabel(value: number | null): string {
  return value === null ? "—" : String(value);
}

export function SocialIntelligencePanel({ mint }: { mint: string }) {
  const [report, setReport] = useState<SocialIntelligenceDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const next = await api.social(mint);
      setReport(next);
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    let cancelled = false;
    api
      .social(mint)
      .then((r) => {
        if (!cancelled) {
          setReport(r);
          setError(null);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [mint]);

  async function refresh() {
    setBusy(true);
    try {
      await api.socialRefresh(mint);
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <Card size="sm">
        <CardHeader>
          <CardTitle>Social Intelligence</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{error}</p>
        </CardContent>
      </Card>
    );
  }

  if (!report) {
    return (
      <Card size="sm">
        <CardHeader>
          <CardTitle>Social Intelligence</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Loading social snapshot…</p>
        </CardContent>
      </Card>
    );
  }

  const topReasons = [...report.opportunityComponents, ...report.manipulationComponents]
    .filter((c) => c.detail)
    .slice(0, 4);

  return (
    <Card size="sm">
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle>Social Intelligence</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Shadow assessment. Does not change PASS, BLOCKED, or UNVERIFIED. Risk-reduced, not safe.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void refresh()}>
          {busy ? "Queuing" : "Refresh"}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {report.pending ? (
          <p className="text-sm text-muted-foreground">
            No snapshot yet{report.refresh.status === "queued" ? "; queued for the worker" : ""}. Missing social data is not
            manipulation.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Metric label="Opportunity" value={scoreLabel(report.opportunity)} />
              <Metric label="Manipulation risk" value={scoreLabel(report.manipulationRisk)} />
              <Metric label="Confidence" value={String(report.confidence)} />
              <Metric
                label="Coverage"
                value={`${report.coverage.availableComponents}/${report.coverage.totalComponents}`}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Freshness {report.freshness}
              {report.asOf ? ` · as of ${report.asOf}` : ""} · {report.scoreVersion}
              {report.providerModes?.mindshare ? ` · mindshare ${report.providerModes.mindshare}` : ""}
              {report.providerModes?.x ? ` · x ${report.providerModes.x}` : ""}
            </p>
            {topReasons.length > 0 ? (
              <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
                {topReasons.map((reason) => (
                  <li key={reason.key}>
                    <span className="font-medium text-foreground">{humanizeSnake(reason.key)}</span>
                    <span className="text-muted-foreground">
                      {" · "}
                      {reason.status === "ok" ? "OK" : resultLabel(reason.status)}
                      {reason.detail ? ` · ${reason.detail}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-[11px] text-muted-foreground">
              Scores describe possible attention patterns, not identity, intent, or a buy recommendation. Decision contribution:{" "}
              {report.decisionContribution.status}.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-muted/40 px-3 py-2">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 font-mono text-sm">{value}</p>
    </div>
  );
}
