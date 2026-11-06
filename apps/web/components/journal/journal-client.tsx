"use client";

import { useEffect, useState } from "react";
import { MISTAKE_TAGS, type JournalEntryDto } from "@meme-guard/shared-types";
import { api, ApiError } from "@/lib/api-client";
import { useSession } from "@/components/wallet/session-provider";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function JournalClient() {
  const { me } = useSession();
  const [items, setItems] = useState<JournalEntryDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!me) return;
    void api
      .journal()
      .then((r) => setItems(r.items as JournalEntryDto[]))
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : "Could not load journal"));
  }, [me]);

  if (!me) return <p className="text-sm text-muted-foreground">Sign in to see your journal.</p>;
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (items.length === 0) return <p className="text-sm text-muted-foreground">No closed paper trades yet.</p>;

  return (
    <ul className="flex flex-col gap-3">
      {items.map((e) => (
        <li key={e.id}>
        <Card size="sm">
          <CardContent className="text-sm">
          <p className="font-medium">{e.symbol ?? e.mint ?? "Position"}</p>
          <p className="mt-1 text-xs text-muted-foreground">Thesis: {e.thesis}</p>
          <p className="mt-1 text-xs">{e.outcomeNotes}</p>
          <div className="mt-3 flex flex-col gap-1.5 text-xs text-muted-foreground">
            <span>Mistake tag</span>
            <Select
              value={e.mistakeTag ?? null}
              onValueChange={(tag) => {
                if (!tag) return;
                void api.patchJournal(e.id, tag).then(() => api.journal().then((r) => setItems(r.items as JournalEntryDto[])));
              }}
            >
              <SelectTrigger aria-label="Mistake tag" className="w-full max-w-56">
                <SelectValue placeholder="Set tag…" />
              </SelectTrigger>
              <SelectContent>
                {MISTAKE_TAGS.map((t) => (
                  <SelectItem key={t} value={t}>
                    {t.replaceAll("_", " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          </CardContent>
        </Card>
        </li>
      ))}
    </ul>
  );
}
