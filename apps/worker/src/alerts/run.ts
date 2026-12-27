import { schema, type Database } from "@meme-guard/db";
import { DEFAULT_ALERT_PREFS, type AlertPrefs } from "@meme-guard/shared-types";
import type { JobStats } from "@meme-guard/shared-types";
import type { Providers } from "@meme-guard/providers";
import { resolveLimits, tradingConfig, type LimitOverrides } from "@meme-guard/trading";
import type { Logger } from "../logger";
import type { LiveBus } from "../live/bus";
import { solUsdPrice } from "../risk/gather";
import { loadHeldPositions, loadPaperEquity, loadPassingCoins } from "./load";
import { deliverWebPush } from "./push";
import { dailyLossAlert, passAlerts, positionAlerts } from "./rules";

function prefsOf(raw: unknown): AlertPrefs {
  if (!raw || typeof raw !== "object") return DEFAULT_ALERT_PREFS;
  const o = raw as { alerts?: Partial<AlertPrefs> };
  return { ...DEFAULT_ALERT_PREFS, ...o.alerts };
}

export async function insertNotification(
  db: Database,
  bus: LiveBus,
  row: { userId: string; type: string; dedupKey: string; payload: Record<string, unknown> },
  afterInsert?: () => Promise<void>,
): Promise<boolean> {
  const inserted = await db
    .insert(schema.notifications)
    .values({
      userId: row.userId,
      type: row.type,
      dedupKey: row.dedupKey,
      payload: row.payload,
    })
    .onConflictDoNothing()
    .returning({ id: schema.notifications.id });
  const id = inserted[0]?.id;
  if (!id) return false;
  await bus.publish({ type: "notification.new", userId: row.userId, notificationId: id, ts: new Date().toISOString() });
  if (afterInsert) {
    try {
      await afterInsert();
    } catch {
      // deliverWebPush already logs. A push failure must not fail the alert tick.
    }
  }
  return true;
}

export function createAlertWorker(deps: {
  db: Database;
  providers: Providers;
  bus: LiveBus;
  log: Logger;
  intervalMs: number;
  env: { VAPID_PUBLIC_KEY?: string; VAPID_PRIVATE_KEY?: string; VAPID_SUBJECT?: string };
}) {
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  const stats: JobStats = { lastRunAt: null, lastCycleMs: null, lastError: null };

  async function tick() {
    const started = performance.now();
    try {
      const now = new Date();
      const day = now.toISOString().slice(0, 10);
      const since = new Date(now.getTime() - tradingConfig.discipline.max_report_age_minutes * 60_000);
      const users = await deps.db.select().from(schema.users);
      const [held, passing, solUsd] = await Promise.all([
        loadHeldPositions(deps.db),
        loadPassingCoins(deps.db, since),
        solUsdPrice(deps.providers),
      ]);
      // Without a SOL price the paper total would be a guess, so the loss check waits.
      const equity = solUsd ? await loadPaperEquity(deps.db, solUsd) : null;

      for (const user of users) {
        const prefs = prefsOf(user.settings);
        const alerts = [
          ...passAlerts(passing, prefs, user.createdAt),
          ...held.filter((p) => p.userId === user.id).flatMap((p) => positionAlerts(p, prefs)),
        ];
        const settings = user.settings as { dailyLoss?: { date?: string; startEquitySol?: number }; limits?: LimitOverrides } | null;
        const equitySol = equity?.get(user.id);
        if (settings?.dailyLoss?.date === day && equitySol !== undefined) {
          const startEquitySol = Number(settings.dailyLoss.startEquitySol);
          const limitPct = resolveLimits(settings.limits).dailyLossPct;
          const loss = dailyLossAlert({ equitySol, startEquitySol, limitPct, day, userId: user.id }, prefs);
          if (loss) alerts.push(loss);
        }
        for (const alert of alerts) {
          await insertNotification(deps.db, deps.bus, { userId: user.id, ...alert }, () =>
            deliverWebPush({ db: deps.db, log: deps.log, env: deps.env, userId: user.id, payload: alert.payload }),
          );
        }
      }

      stats.lastError = null;
    } catch (error) {
      stats.lastError = error instanceof Error ? error.message : String(error);
      deps.log.warn({ err: stats.lastError }, "alert tick failed");
    } finally {
      stats.lastRunAt = new Date().toISOString();
      stats.lastCycleMs = Math.round(performance.now() - started);
    }
  }

  return {
    stats: () => stats,
    start() {
      stopped = false;
      deps.log.info({ intervalMs: deps.intervalMs }, "alert worker starting");
      const loop = async () => {
        if (stopped) return;
        await tick();
        if (!stopped) timer = setTimeout(() => void loop(), deps.intervalMs);
      };
      void loop();
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
