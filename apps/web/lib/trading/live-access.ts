import { getRedis } from "@/lib/providers";
import { getWebEnv } from "@/lib/env";

export const LIVE_KILL_REDIS_KEY = "mg:live:kill_switch";

export type LiveGateFail = { ok: false; status: 403; error: string };
export type LiveGateOk = { ok: true };

/** Minimal settings slice to avoid importing the full user module. */
export type LiveAccessSettings = { liveAllowed?: boolean };

/** Env LIVE_ALLOWLIST is comma-separated wallets. Empty means no wallets are allowlisted. */
export function parseLiveAllowlist(raw: string | undefined): string[] {
  if (!raw || raw.trim().length === 0) return [];
  return raw
    .split(",")
    .map((w) => w.trim())
    .filter((w) => w.length > 0);
}

export function walletAllowlisted(wallet: string, allowlist: string[]): boolean {
  if (allowlist.length === 0) return false;
  const target = wallet.toLowerCase();
  return allowlist.some((w) => w.toLowerCase() === target);
}

export async function isLiveKillSwitchOn(): Promise<boolean> {
  const env = getWebEnv();
  if (env.LIVE_KILL_SWITCH) return true;
  try {
    const v = await getRedis().get(LIVE_KILL_REDIS_KEY);
    return v === "1" || v === "true";
  } catch {
    // Fail closed: cannot read kill switch → treat as on.
    return true;
  }
}

export async function setLiveKillSwitch(on: boolean): Promise<void> {
  if (on) await getRedis().set(LIVE_KILL_REDIS_KEY, "1");
  else await getRedis().del(LIVE_KILL_REDIS_KEY);
}

/**
 * Global + per-user live gates. Does not check tradability or size.
 * Allowlist is fail-closed when LIVE_TRADING is on: empty allowlist means nobody.
 * User settings can further deny with liveAllowed: false.
 */
export async function assertLiveAccess(opts: {
  wallet: string;
  settings?: LiveAccessSettings;
}): Promise<LiveGateOk | LiveGateFail> {
  const env = getWebEnv();
  if (!env.LIVE_TRADING) return { ok: false, status: 403, error: "live trading is off" };
  if (await isLiveKillSwitchOn()) return { ok: false, status: 403, error: "live kill switch on" };
  const allowlist = parseLiveAllowlist(env.LIVE_ALLOWLIST);
  if (!walletAllowlisted(opts.wallet, allowlist)) {
    return { ok: false, status: 403, error: "wallet not on live allowlist" };
  }
  if (opts.settings?.liveAllowed === false) {
    return { ok: false, status: 403, error: "live trading disabled for user" };
  }
  return { ok: true };
}
