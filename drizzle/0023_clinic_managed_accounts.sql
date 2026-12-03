ALTER TABLE "vestibulon2_users"
  ADD COLUMN "clinic_managed" boolean DEFAULT false NOT NULL,
  ADD COLUMN "setup_code_hash" text,
  ADD COLUMN "setup_code_expires_at" timestamp with time zone;
