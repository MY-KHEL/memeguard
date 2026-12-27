import { looksLikeMint, socialRefreshResponseSchema } from "@meme-guard/shared-types";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { enqueueSocialRefresh } from "@/lib/social";

export const dynamic = "force-dynamic";

export const POST = withErrorBoundary(
  "POST /api/tokens/[mint]/social/refresh",
  async (_request: Request, ctx: { params: Promise<{ mint: string }> }) => {
    const { mint } = await ctx.params;
    if (!looksLikeMint(mint)) return jsonError(400, "invalid mint");
    try {
      const refresh = await enqueueSocialRefresh(mint);
      return jsonOk(socialRefreshResponseSchema.parse({ mint, refresh }));
    } catch {
      return jsonError(503, "social refresh unavailable");
    }
  },
);
