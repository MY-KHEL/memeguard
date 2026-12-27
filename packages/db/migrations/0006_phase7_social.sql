CREATE TYPE "public"."attribution_class" AS ENUM('OPT_IN_VERIFIED', 'DIRECT_PUBLIC', 'CORROBORATED', 'INFERRED');--> statement-breakpoint
CREATE TYPE "public"."attribution_status" AS ENUM('active', 'revoked', 'expired');--> statement-breakpoint
CREATE TYPE "public"."social_freshness" AS ENUM('fresh', 'stale', 'missing');--> statement-breakpoint
CREATE TABLE "mindshare_narratives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"display_name" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mindshare_narratives_key_unique" UNIQUE("key")
);--> statement-breakpoint
CREATE TABLE "mindshare_snapshots" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"narrative_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"mindshare_share" numeric(12, 6),
	"reported_delta_7d" numeric(12, 6),
	"source_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "token_mindshare" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mint" text NOT NULL,
	"narrative_id" uuid NOT NULL,
	"match_method" text NOT NULL,
	"confidence" integer NOT NULL,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "social_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"handle" text,
	"metrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "social_mentions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"provider_post_id" text NOT NULL,
	"account_id" uuid,
	"mint" text NOT NULL,
	"match_method" text NOT NULL,
	"posted_at" timestamp with time zone NOT NULL,
	"engagement" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"excerpt_ref" text,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "wallet_attributions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wallet" text NOT NULL,
	"chain" text DEFAULT 'solana' NOT NULL,
	"account_id" uuid,
	"attribution_class" "attribution_class" NOT NULL,
	"confidence" integer NOT NULL,
	"evidence_source" text NOT NULL,
	"evidence_ref" text,
	"status" "attribution_status" DEFAULT 'active' NOT NULL,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE "coordination_signals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mint" text NOT NULL,
	"window_start" timestamp with time zone NOT NULL,
	"window_end" timestamp with time zone NOT NULL,
	"signal_type" text NOT NULL,
	"severity" integer NOT NULL,
	"features" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"evidence_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"detector_version" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "social_risk_snapshots" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"mint" text NOT NULL,
	"opportunity" integer,
	"manipulation_risk" integer,
	"confidence" integer NOT NULL,
	"coverage" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"components" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"freshness" "social_freshness" NOT NULL,
	"score_version" text NOT NULL,
	"as_of" timestamp with time zone,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decision_contribution" jsonb DEFAULT '{"status":"informational","reasonCodes":[]}'::jsonb NOT NULL
);--> statement-breakpoint
ALTER TABLE "mindshare_snapshots" ADD CONSTRAINT "mindshare_snapshots_narrative_id_mindshare_narratives_id_fk" FOREIGN KEY ("narrative_id") REFERENCES "public"."mindshare_narratives"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "token_mindshare" ADD CONSTRAINT "token_mindshare_mint_tokens_mint_fk" FOREIGN KEY ("mint") REFERENCES "public"."tokens"("mint") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "token_mindshare" ADD CONSTRAINT "token_mindshare_narrative_id_mindshare_narratives_id_fk" FOREIGN KEY ("narrative_id") REFERENCES "public"."mindshare_narratives"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_mentions" ADD CONSTRAINT "social_mentions_account_id_social_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."social_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_mentions" ADD CONSTRAINT "social_mentions_mint_tokens_mint_fk" FOREIGN KEY ("mint") REFERENCES "public"."tokens"("mint") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_attributions" ADD CONSTRAINT "wallet_attributions_account_id_social_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."social_accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coordination_signals" ADD CONSTRAINT "coordination_signals_mint_tokens_mint_fk" FOREIGN KEY ("mint") REFERENCES "public"."tokens"("mint") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_risk_snapshots" ADD CONSTRAINT "social_risk_snapshots_mint_tokens_mint_fk" FOREIGN KEY ("mint") REFERENCES "public"."tokens"("mint") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mindshare_snapshots_narrative_observed_idx" ON "mindshare_snapshots" USING btree ("narrative_id","observed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mindshare_snapshots_provider_bucket_idx" ON "mindshare_snapshots" USING btree ("narrative_id","provider","observed_at");--> statement-breakpoint
CREATE INDEX "token_mindshare_mint_idx" ON "token_mindshare" USING btree ("mint","observed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "token_mindshare_mint_narrative_idx" ON "token_mindshare" USING btree ("mint","narrative_id");--> statement-breakpoint
CREATE UNIQUE INDEX "social_accounts_provider_id_idx" ON "social_accounts" USING btree ("provider","provider_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "social_mentions_provider_post_idx" ON "social_mentions" USING btree ("provider","provider_post_id");--> statement-breakpoint
CREATE INDEX "social_mentions_mint_posted_idx" ON "social_mentions" USING btree ("mint","posted_at");--> statement-breakpoint
CREATE INDEX "wallet_attributions_wallet_idx" ON "wallet_attributions" USING btree ("wallet","chain");--> statement-breakpoint
CREATE INDEX "wallet_attributions_account_idx" ON "wallet_attributions" USING btree ("account_id");--> statement-breakpoint
CREATE INDEX "coordination_signals_mint_window_idx" ON "coordination_signals" USING btree ("mint","window_start");--> statement-breakpoint
CREATE INDEX "social_risk_snapshots_mint_computed_idx" ON "social_risk_snapshots" USING btree ("mint","computed_at");
