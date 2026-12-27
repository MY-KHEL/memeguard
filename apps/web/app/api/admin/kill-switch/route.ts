import { z } from "zod";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { requireUser } from "@/lib/auth/user";
import { getWebEnv } from "@/lib/env";
import { isLiveKillSwitchOn, setLiveKillSwitch } from "@/lib/trading/live-access";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  on: z.boolean(),
});

function isAdmin(wallet: string): boolean {
  const env = getWebEnv();
  return Boolean(env.CALIBRATION_ADMIN_WALLET && env.CALIBRATION_ADMIN_WALLET === wallet);
}

export const GET = withErrorBoundary("GET /api/admin/kill-switch", async () => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);
  if (!isAdmin(auth.user.walletAddress)) return jsonError(403, "admin only");
  const on = await isLiveKillSwitchOn();
  return jsonOk({ on, envKill: getWebEnv().LIVE_KILL_SWITCH });
});

export const POST = withErrorBoundary("POST /api/admin/kill-switch", async (request: Request) => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);
  if (!isAdmin(auth.user.walletAddress)) return jsonError(403, "admin only");

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid body");

  if (getWebEnv().LIVE_KILL_SWITCH && !parsed.data.on) {
    return jsonError(409, "LIVE_KILL_SWITCH env is on; clear env to disable");
  }

  await setLiveKillSwitch(parsed.data.on);
  return jsonOk({ on: parsed.data.on });
});
