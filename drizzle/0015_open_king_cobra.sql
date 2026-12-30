CREATE TABLE IF NOT EXISTS "oidc_logout_replay" (
	"issuer" text NOT NULL,
	"jti" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	CONSTRAINT "oidc_logout_replay_issuer_jti_pk" PRIMARY KEY("issuer","jti")
);
--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "oidc_issuer" text;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "oidc_subject" text;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "oidc_sid" text;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN IF NOT EXISTS "oidc_provider_id" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "oidc_logout_replay_expiry_idx" ON "oidc_logout_replay" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "session_oidc_subject_idx" ON "session" USING btree ("oidc_issuer","oidc_provider_id","oidc_subject");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "session_oidc_sid_idx" ON "session" USING btree ("oidc_issuer","oidc_provider_id","oidc_sid");
