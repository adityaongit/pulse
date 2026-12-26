CREATE TABLE "hrv_days" (
	"user_id" integer NOT NULL,
	"bucket" integer NOT NULL,
	"offsets" integer[] NOT NULL,
	"values" double precision[] NOT NULL,
	CONSTRAINT "hrv_days_user_id_bucket_pk" PRIMARY KEY("user_id","bucket")
);
--> statement-breakpoint
ALTER TABLE "daily_scores" ADD COLUMN "detected" jsonb;--> statement-breakpoint
ALTER TABLE "daily_scores" ADD COLUMN "hrv_status" jsonb;--> statement-breakpoint
ALTER TABLE "daily_scores" ADD COLUMN "training" jsonb;--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "waist_cm" double precision;--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "sleep_goal_hours" double precision;--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "sleep_goal_method" text;--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "hr_zones" jsonb;--> statement-breakpoint
ALTER TABLE "hrv_days" ADD CONSTRAINT "hrv_days_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- The per-minute load series fed the old Energy Bank; nothing reads it now.
DELETE FROM "intraday_series" WHERE "kind" = 'load';
