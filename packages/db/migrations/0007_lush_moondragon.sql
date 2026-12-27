ALTER TABLE "tokens" ADD COLUMN "risk_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tokens" ADD COLUMN "risk_next_check_at" timestamp with time zone;