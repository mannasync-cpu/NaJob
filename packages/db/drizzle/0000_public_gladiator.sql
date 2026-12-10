CREATE TABLE "mfa_secrets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"totp_secret_encrypted" text NOT NULL,
	"backup_codes_hashes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mfa_secrets_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "ndpa_deletion_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"anonymized_user_hash" varchar(64) NOT NULL,
	"role_at_deletion" varchar(32) NOT NULL,
	"reason" text,
	"erased_entities_summary" jsonb NOT NULL,
	"anonymized_invoices_count" integer DEFAULT 0 NOT NULL,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_consents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"consent_type" varchar(64) NOT NULL,
	"version" varchar(32) NOT NULL,
	"granted" boolean NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"ip_address" varchar(64),
	"user_agent" varchar(255)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"full_name" varchar(160) NOT NULL,
	"phone" varchar(32),
	"role" varchar(32) DEFAULT 'CANDIDATE' NOT NULL,
	"status" varchar(24) DEFAULT 'ACTIVE' NOT NULL,
	"mfa_enabled" boolean DEFAULT false NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"retention_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "candidate_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"headline" varchar(180),
	"summary" text,
	"location" varchar(80),
	"skills" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"years_experience" integer DEFAULT 0,
	"current_role" varchar(140),
	"preferred_industries" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"expected_salary_min" integer,
	"expected_salary_currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidate_profiles_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "cv_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"original_filename" varchar(255) NOT NULL,
	"storage_key" varchar(255) NOT NULL,
	"mime_type" varchar(120) NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"uploaded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cv_files_storage_key_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "job_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"keywords" varchar(200),
	"industry" varchar(100),
	"location" varchar(80),
	"work_mode" varchar(24),
	"employment_type" varchar(24),
	"min_salary_ngn" integer,
	"frequency" varchar(16) DEFAULT 'DAILY' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_triggered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"candidate_id" uuid NOT NULL,
	"cv_file_id" uuid,
	"cover_note" text,
	"expected_salary_minor" integer,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"status" varchar(24) DEFAULT 'SUBMITTED' NOT NULL,
	"employer_notes" text,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "employers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid,
	"company_name" varchar(180) NOT NULL,
	"slug" varchar(200) NOT NULL,
	"industry" varchar(100) NOT NULL,
	"company_size" varchar(32) DEFAULT 'SME_11_50' NOT NULL,
	"website" varchar(255),
	"location" varchar(80) NOT NULL,
	"description" text,
	"cac_number" varchar(40),
	"tin_number" varchar(40),
	"registration_doc_ref" varchar(255),
	"contact_person_name" varchar(140),
	"contact_phone" varchar(32),
	"verification_status" varchar(24) DEFAULT 'UNSUBMITTED' NOT NULL,
	"verification_notes" text,
	"verified_at" timestamp with time zone,
	"subscription_tier" varchar(32) DEFAULT 'SME_FREE' NOT NULL,
	"subscription_status" varchar(24) DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "employers_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"employer_id" uuid NOT NULL,
	"title" varchar(180) NOT NULL,
	"slug" varchar(220) NOT NULL,
	"description" text NOT NULL,
	"requirements" text NOT NULL,
	"industry" varchar(100) NOT NULL,
	"location" varchar(80) NOT NULL,
	"salary_min" integer,
	"salary_max" integer,
	"salary_currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"salary_period" varchar(16) DEFAULT 'MONTHLY' NOT NULL,
	"experience_level" varchar(24) NOT NULL,
	"employment_type" varchar(24) NOT NULL,
	"work_mode" varchar(24) NOT NULL,
	"status" varchar(24) DEFAULT 'PENDING_APPROVAL' NOT NULL,
	"moderation_reason" text,
	"application_deadline" timestamp with time zone,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jobs_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "saved_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"candidate_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "career_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_number" varchar(32) NOT NULL,
	"user_id" uuid,
	"service_id" uuid NOT NULL,
	"cv_file_id" uuid,
	"amount_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"payment_status" varchar(24) DEFAULT 'UNPAID' NOT NULL,
	"delivery_status" varchar(24) DEFAULT 'PENDING' NOT NULL,
	"target_role" varchar(160),
	"notes" text,
	"delivery_notes" text,
	"deliverable_url" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "career_orders_order_number_unique" UNIQUE("order_number")
);
--> statement-breakpoint
CREATE TABLE "career_services" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(100) NOT NULL,
	"title" varchar(160) NOT NULL,
	"category" varchar(64) NOT NULL,
	"description" text NOT NULL,
	"deliverables" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"price_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"turnaround_days" integer NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "career_services_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "community_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"author_id" uuid,
	"author_name_snapshot" varchar(140) NOT NULL,
	"body" text NOT NULL,
	"status" varchar(24) DEFAULT 'PUBLISHED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "community_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author_id" uuid,
	"author_name_snapshot" varchar(140) NOT NULL,
	"title" varchar(200) NOT NULL,
	"body" text NOT NULL,
	"category" varchar(40) NOT NULL,
	"status" varchar(24) DEFAULT 'PUBLISHED' NOT NULL,
	"moderation_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "talent_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"display_name" varchar(140) NOT NULL,
	"headline" varchar(180) NOT NULL,
	"bio" text,
	"industry" varchar(100) NOT NULL,
	"location" varchar(80) NOT NULL,
	"experience_level" varchar(24) NOT NULL,
	"skills" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"availability" varchar(24) DEFAULT 'OPEN' NOT NULL,
	"portfolio_url" varchar(255),
	"is_visible" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "talent_profiles_user_id_unique" UNIQUE("user_id")
);
--> statement-breakpoint
CREATE TABLE "academy_programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(120) NOT NULL,
	"title" varchar(180) NOT NULL,
	"training_area" varchar(100) NOT NULL,
	"delivery_modes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"duration_weeks" integer NOT NULL,
	"certificate_type" varchar(80) NOT NULL,
	"accreditation_note" text NOT NULL,
	"description" text NOT NULL,
	"price_minor" integer,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "academy_programs_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "enquiries_bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"domain" varchar(32) NOT NULL,
	"submission_type" varchar(24) NOT NULL,
	"reference_entity_id" uuid,
	"full_name" varchar(160) NOT NULL,
	"email" varchar(255) NOT NULL,
	"phone" varchar(32),
	"organisation" varchar(180),
	"subject" varchar(200),
	"message" text,
	"preferred_date" timestamp with time zone,
	"participant_count" integer,
	"delivery_mode" varchar(40),
	"metadata" jsonb,
	"status" varchar(24) DEFAULT 'NEW' NOT NULL,
	"admin_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hr_packages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(120) NOT NULL,
	"title" varchar(180) NOT NULL,
	"target_segment" varchar(24) NOT NULL,
	"scope_pillars" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"description" text NOT NULL,
	"starting_price_minor" integer,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hr_packages_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "partnership_tiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" varchar(120) NOT NULL,
	"title" varchar(180) NOT NULL,
	"partner_type" varchar(64) NOT NULL,
	"benefits" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"description" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partnership_tiers_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"user_id" uuid,
	"invoice_number" varchar(32) NOT NULL,
	"fiscal_year" integer NOT NULL,
	"sequence_number" integer NOT NULL,
	"customer_name" varchar(180) NOT NULL,
	"customer_email" varchar(255) NOT NULL,
	"line_items" jsonb NOT NULL,
	"subtotal_minor" integer NOT NULL,
	"tax_minor" integer DEFAULT 0 NOT NULL,
	"total_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"status" varchar(24) DEFAULT 'ISSUED' NOT NULL,
	"is_anonymized" boolean DEFAULT false NOT NULL,
	"anonymized_at" timestamp with time zone,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoices_transaction_id_unique" UNIQUE("transaction_id"),
	CONSTRAINT "invoices_invoice_number_unique" UNIQUE("invoice_number")
);
--> statement-breakpoint
CREATE TABLE "payment_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"reference" varchar(100) NOT NULL,
	"provider" varchar(24) NOT NULL,
	"provider_reference" varchar(140),
	"entity_type" varchar(40) NOT NULL,
	"entity_id" uuid NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'NGN' NOT NULL,
	"status" varchar(24) DEFAULT 'INITIALIZED' NOT NULL,
	"authorization_url" text,
	"verified_at" timestamp with time zone,
	"raw_response" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_transactions_reference_unique" UNIQUE("reference")
);
--> statement-breakpoint
CREATE TABLE "payment_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" varchar(24) NOT NULL,
	"event_id" varchar(191) NOT NULL,
	"event_type" varchar(80) NOT NULL,
	"reference" varchar(100),
	"signature_valid" boolean NOT NULL,
	"payload" jsonb NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "refund_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"processed_by_user_id" uuid,
	"processed_by_role" varchar(32) NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" varchar(3) NOT NULL,
	"reason" text NOT NULL,
	"status" varchar(24) DEFAULT 'RECORDED' NOT NULL,
	"provider_refund_ref" varchar(140),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"actor_role" varchar(32),
	"action" varchar(100) NOT NULL,
	"resource_type" varchar(64) NOT NULL,
	"resource_id" varchar(100),
	"ip_address" varchar(64),
	"details" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_outbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"recipient_email" varchar(255) NOT NULL,
	"template_key" varchar(80) NOT NULL,
	"subject" varchar(255) NOT NULL,
	"body_text" text NOT NULL,
	"body_html" text NOT NULL,
	"provider" varchar(24) DEFAULT 'sandbox' NOT NULL,
	"status" varchar(24) DEFAULT 'SENT' NOT NULL,
	"provider_message_id" varchar(180),
	"error_message" text,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mfa_secrets" ADD CONSTRAINT "mfa_secrets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_consents" ADD CONSTRAINT "user_consents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_profiles" ADD CONSTRAINT "candidate_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cv_files" ADD CONSTRAINT "cv_files_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_alerts" ADD CONSTRAINT "job_alerts_candidate_id_users_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_candidate_id_users_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_cv_file_id_cv_files_id_fk" FOREIGN KEY ("cv_file_id") REFERENCES "public"."cv_files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "employers" ADD CONSTRAINT "employers_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_employer_id_employers_id_fk" FOREIGN KEY ("employer_id") REFERENCES "public"."employers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_jobs" ADD CONSTRAINT "saved_jobs_candidate_id_users_id_fk" FOREIGN KEY ("candidate_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_jobs" ADD CONSTRAINT "saved_jobs_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_orders" ADD CONSTRAINT "career_orders_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_orders" ADD CONSTRAINT "career_orders_service_id_career_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."career_services"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "career_orders" ADD CONSTRAINT "career_orders_cv_file_id_cv_files_id_fk" FOREIGN KEY ("cv_file_id") REFERENCES "public"."cv_files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_comments" ADD CONSTRAINT "community_comments_post_id_community_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."community_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_comments" ADD CONSTRAINT "community_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_posts" ADD CONSTRAINT "community_posts_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talent_profiles" ADD CONSTRAINT "talent_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiries_bookings" ADD CONSTRAINT "enquiries_bookings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_transaction_id_payment_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."payment_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_transactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_logs" ADD CONSTRAINT "refund_logs_transaction_id_payment_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."payment_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refund_logs" ADD CONSTRAINT "refund_logs_processed_by_user_id_users_id_fk" FOREIGN KEY ("processed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_user_consent_type" ON "user_consents" USING btree ("user_id","consent_type");--> statement-breakpoint
CREATE INDEX "idx_users_role" ON "users" USING btree ("role");--> statement-breakpoint
CREATE INDEX "idx_users_status" ON "users" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_cv_files_user" ON "cv_files" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_job_alerts_candidate" ON "job_alerts" USING btree ("candidate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_applications_candidate_job" ON "applications" USING btree ("candidate_id","job_id");--> statement-breakpoint
CREATE INDEX "idx_applications_job_status" ON "applications" USING btree ("job_id","status");--> statement-breakpoint
CREATE INDEX "idx_employers_verification" ON "employers" USING btree ("verification_status");--> statement-breakpoint
CREATE INDEX "idx_employers_owner" ON "employers" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "idx_jobs_status_published" ON "jobs" USING btree ("status","published_at");--> statement-breakpoint
CREATE INDEX "idx_jobs_industry" ON "jobs" USING btree ("industry");--> statement-breakpoint
CREATE INDEX "idx_jobs_location" ON "jobs" USING btree ("location");--> statement-breakpoint
CREATE INDEX "idx_jobs_work_mode" ON "jobs" USING btree ("work_mode");--> statement-breakpoint
CREATE INDEX "idx_jobs_employment_type" ON "jobs" USING btree ("employment_type");--> statement-breakpoint
CREATE INDEX "idx_jobs_experience_level" ON "jobs" USING btree ("experience_level");--> statement-breakpoint
CREATE INDEX "idx_jobs_salary" ON "jobs" USING btree ("salary_currency","salary_min","salary_max");--> statement-breakpoint
CREATE INDEX "idx_jobs_employer" ON "jobs" USING btree ("employer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_saved_jobs_candidate_job" ON "saved_jobs" USING btree ("candidate_id","job_id");--> statement-breakpoint
CREATE INDEX "idx_career_orders_user" ON "career_orders" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_career_orders_status" ON "career_orders" USING btree ("payment_status","delivery_status");--> statement-breakpoint
CREATE INDEX "idx_community_comments_post" ON "community_comments" USING btree ("post_id","created_at");--> statement-breakpoint
CREATE INDEX "idx_community_posts_status" ON "community_posts" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "idx_talent_visible_industry_loc" ON "talent_profiles" USING btree ("is_visible","industry","location");--> statement-breakpoint
CREATE INDEX "idx_enquiries_domain_status" ON "enquiries_bookings" USING btree ("domain","status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_invoices_year_seq" ON "invoices" USING btree ("fiscal_year","sequence_number");--> statement-breakpoint
CREATE INDEX "idx_pay_tx_user" ON "payment_transactions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_pay_tx_entity" ON "payment_transactions" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_pay_tx_status" ON "payment_transactions" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_webhook_provider_event" ON "payment_webhook_events" USING btree ("provider","event_id");--> statement-breakpoint
CREATE INDEX "idx_refund_logs_tx" ON "refund_logs" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_action" ON "audit_logs" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "idx_audit_logs_actor" ON "audit_logs" USING btree ("actor_user_id");--> statement-breakpoint
CREATE INDEX "idx_email_outbox_recipient" ON "email_outbox" USING btree ("recipient_email","created_at");