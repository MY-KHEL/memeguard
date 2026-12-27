import { z } from "zod";
import rawConfig from "../social-config.json" with { type: "json" };

const weightsSchema = z.record(z.string(), z.number().nonnegative());

export const socialConfigSchema = z.object({
  config_version: z.string().min(1),
  notes: z.string().optional(),
  freshness: z.object({
    fresh_within_minutes: z.number().positive(),
    stale_after_minutes: z.number().positive(),
  }),
  opportunity: z.object({ weights: weightsSchema }),
  manipulation: z.object({
    weights: weightsSchema,
    high_risk_min_independent_signals: z.number().int().positive(),
  }),
  confidence: z.object({
    base_when_full_coverage: z.number().min(0).max(100),
    per_missing_component_penalty: z.number().nonnegative(),
    stale_penalty: z.number().nonnegative(),
  }),
});

export type SocialConfig = z.infer<typeof socialConfigSchema>;

export const socialConfig: SocialConfig = socialConfigSchema.parse(rawConfig);

export const SOCIAL_CONFIG_VERSION = socialConfig.config_version;
