ALTER TYPE "public"."BookingStatus" ADD VALUE 'PENDING';
ALTER TYPE "public"."BookingStatus" ADD VALUE 'FAILED';

CREATE TYPE "public"."DemoPaymentStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED', 'CANCELLED', 'REFUNDED');
CREATE TYPE "public"."DemoPaymentMethod" AS ENUM ('UPI', 'CARD');
CREATE TYPE "public"."TicketStatus" AS ENUM ('ACTIVE', 'CHECKED_IN', 'CANCELLED', 'REFUNDED');

ALTER TABLE "public"."events"
  ADD COLUMN "organizer_name" VARCHAR(160) NOT NULL DEFAULT 'TICKORA Events',
  ADD COLUMN "cancellation_policy" VARCHAR(500) NOT NULL DEFAULT 'Contact the organizer for cancellation options.',
  ADD COLUMN "is_demo" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "demo_key" VARCHAR(80);

CREATE UNIQUE INDEX "events_demo_key_key" ON "public"."events"("demo_key");

CREATE TABLE "public"."ticket_tiers" (
  "id" UUID NOT NULL,
  "event_id" UUID NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "price" DECIMAL(10,2) NOT NULL,
  "total_seats" INTEGER NOT NULL,
  "available_seats" INTEGER NOT NULL,
  CONSTRAINT "ticket_tiers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ticket_tiers_price_nonnegative_check" CHECK ("price" >= 0),
  CONSTRAINT "ticket_tiers_seat_counts_check" CHECK ("total_seats" >= 0 AND "available_seats" >= 0 AND "available_seats" <= "total_seats")
);
CREATE UNIQUE INDEX "ticket_tiers_event_id_name_key" ON "public"."ticket_tiers"("event_id", "name");
CREATE INDEX "ticket_tiers_event_id_price_idx" ON "public"."ticket_tiers"("event_id", "price");
ALTER TABLE "public"."ticket_tiers" ADD CONSTRAINT "ticket_tiers_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "public"."bookings" ADD COLUMN "ticket_tier_id" UUID;
ALTER TABLE "public"."bookings" ADD CONSTRAINT "bookings_ticket_tier_id_fkey" FOREIGN KEY ("ticket_tier_id") REFERENCES "public"."ticket_tiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "public"."demo_payments" (
  "id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "idempotency_key" VARCHAR(100) NOT NULL,
  "method" "public"."DemoPaymentMethod" NOT NULL,
  "status" "public"."DemoPaymentStatus" NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "demo_payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "demo_payments_amount_nonnegative_check" CHECK ("amount" >= 0)
);
CREATE UNIQUE INDEX "demo_payments_booking_id_key" ON "public"."demo_payments"("booking_id");
CREATE UNIQUE INDEX "demo_payments_idempotency_key_key" ON "public"."demo_payments"("idempotency_key");
CREATE INDEX "demo_payments_user_id_created_at_idx" ON "public"."demo_payments"("user_id", "created_at" DESC);
ALTER TABLE "public"."demo_payments" ADD CONSTRAINT "demo_payments_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."demo_payments" ADD CONSTRAINT "demo_payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "public"."issued_tickets" (
  "id" UUID NOT NULL,
  "booking_id" UUID NOT NULL,
  "token" VARCHAR(100) NOT NULL,
  "status" "public"."TicketStatus" NOT NULL DEFAULT 'ACTIVE',
  "checked_at" TIMESTAMPTZ(3),
  "checked_by_id" UUID,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "issued_tickets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "issued_tickets_token_key" ON "public"."issued_tickets"("token");
CREATE INDEX "issued_tickets_booking_id_idx" ON "public"."issued_tickets"("booking_id");
ALTER TABLE "public"."issued_tickets" ADD CONSTRAINT "issued_tickets_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."issued_tickets" ADD CONSTRAINT "issued_tickets_checked_by_id_fkey" FOREIGN KEY ("checked_by_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "public"."ticket_check_ins" (
  "id" UUID NOT NULL,
  "ticket_id" UUID NOT NULL,
  "checked_by_id" UUID NOT NULL,
  "result" "public"."TicketStatus" NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ticket_check_ins_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ticket_check_ins_ticket_id_created_at_idx" ON "public"."ticket_check_ins"("ticket_id", "created_at" DESC);
ALTER TABLE "public"."ticket_check_ins" ADD CONSTRAINT "ticket_check_ins_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "public"."issued_tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "public"."ticket_check_ins" ADD CONSTRAINT "ticket_check_ins_checked_by_id_fkey" FOREIGN KEY ("checked_by_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
