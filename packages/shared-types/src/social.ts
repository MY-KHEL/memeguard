import { z } from "zod";

export const socialFreshnessSchema = z.enum(["fresh", "stale", "missing"]);

export const socialComponentSchema = z.object({
  key: z.string(),
  raw: z.number().nullable(),
  weight: z.number(),
  appliedWeight: z.number(),
  contribution: z.number().nullable(),
  status: z.enum(["ok", "unavailable"]),
  detail: z.string().optional(),
});

export const socialIntelligenceSchema = z.object({
  mint: z.string(),
  opportunity: z.number().int().nullable(),
  manipulationRisk: z.number().int().nullable(),
  confidence: z.number().int(),
  coverage: z.object({
    availableComponents: z.number().int(),
    totalComponents: z.number().int(),
  }),
  freshness: socialFreshnessSchema,
  scoreVersion: z.string(),
  opportunityComponents: z.array(socialComponentSchema),
  manipulationComponents: z.array(socialComponentSchema),
  decisionContribution: z.object({
    status: z.literal("informational"),
    reasonCodes: z.array(z.string()),
  }),
  asOf: z.string().datetime().nullable(),
  computedAt: z.string().datetime(),
  refresh: z.object({
    status: z.enum(["idle", "queued", "unavailable"]),
    requestedAt: z.string().datetime().nullable(),
  }),
  pending: z.boolean().optional(),
  providerModes: z
    .object({
      mindshare: z.enum(["fixture", "live", "live_pending", "not_configured"]).optional(),
      x: z.enum(["fixture", "live", "live_pending", "not_configured"]).optional(),
    })
    .optional(),
});
export type SocialIntelligenceDto = z.infer<typeof socialIntelligenceSchema>;

export const socialRefreshResponseSchema = z.object({
  mint: z.string(),
  refresh: z.object({
    status: z.enum(["queued", "disabled"]),
    requestedAt: z.string().datetime().nullable(),
  }),
});
export type SocialRefreshResponse = z.infer<typeof socialRefreshResponseSchema>;
