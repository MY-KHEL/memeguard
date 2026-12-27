import { looksLikeMint, socialIntelligenceSchema } from "@meme-guard/shared-types";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { loadSocialIntelligence } from "@/lib/social";

export const dynamic = "force-dynamic";

export const GET = withErrorBoundary(
  "GET /api/tokens/[mint]/social",
  async (_request: Request, ctx: { params: Promise<{ mint: string }> }) => {
    const { mint } = await ctx.params;
    if (!looksLikeMint(mint)) return jsonError(400, "invalid mint");
    const body = await loadSocialIntelligence(mint);
    return jsonOk(socialIntelligenceSchema.parse(body));
  },
);
