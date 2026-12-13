-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "public"."Role" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "public"."EventStatus" AS ENUM ('PUBLISHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "public"."BookingStatus" AS ENUM ('CONFIRMED', 'CANCELLED');

-- CreateTable
CREATE TABLE "public"."users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "password_hash" VARCHAR(100) NOT NULL,
    "role" "public"."Role" NOT NULL DEFAULT 'USER',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."events" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(180) NOT NULL,
    "description" TEXT NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "venue_name" VARCHAR(180) NOT NULL,
    "venue_address" VARCHAR(300) NOT NULL,
    "city" VARCHAR(100) NOT NULL,
    "country" VARCHAR(100) NOT NULL,
    "timezone" VARCHAR(80) NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "ticket_price" DECIMAL(10,2) NOT NULL,
    "total_seats" INTEGER NOT NULL,
    "available_seats" INTEGER NOT NULL,
    "status" "public"."EventStatus" NOT NULL DEFAULT 'PUBLISHED',
    "image_url" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."bookings" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "tickets" INTEGER NOT NULL,
    "unit_price_snapshot" DECIMAL(10,2) NOT NULL,
    "total_price" DECIMAL(18,2) NOT NULL,
    "booked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "public"."BookingStatus" NOT NULL DEFAULT 'CONFIRMED',

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "public"."users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "events_code_key" ON "public"."events"("code");

-- CreateIndex
CREATE INDEX "events_city_starts_at_idx" ON "public"."events"("city", "starts_at");

-- CreateIndex
CREATE INDEX "events_category_starts_at_idx" ON "public"."events"("category", "starts_at");

-- CreateIndex
CREATE INDEX "events_starts_at_ticket_price_idx" ON "public"."events"("starts_at", "ticket_price");

-- CreateIndex
CREATE INDEX "bookings_user_id_booked_at_idx" ON "public"."bookings"("user_id", "booked_at" DESC);

-- CreateIndex
CREATE INDEX "bookings_event_id_status_idx" ON "public"."bookings"("event_id", "status");

-- AddForeignKey
ALTER TABLE "public"."bookings" ADD CONSTRAINT "bookings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."bookings" ADD CONSTRAINT "bookings_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "public"."events"
  ADD CONSTRAINT "events_latitude_range_check" CHECK ("latitude" BETWEEN -90 AND 90),
  ADD CONSTRAINT "events_longitude_range_check" CHECK ("longitude" BETWEEN -180 AND 180),
  ADD CONSTRAINT "events_price_nonnegative_check" CHECK ("ticket_price" >= 0),
  ADD CONSTRAINT "events_seat_counts_check" CHECK (
    "total_seats" >= 0 AND "available_seats" >= 0 AND "available_seats" <= "total_seats"
  ),
  ADD CONSTRAINT "events_date_range_check" CHECK ("ends_at" > "starts_at");

ALTER TABLE "public"."bookings"
  ADD CONSTRAINT "bookings_tickets_positive_check" CHECK ("tickets" >= 1),
  ADD CONSTRAINT "bookings_prices_nonnegative_check" CHECK (
    "unit_price_snapshot" >= 0 AND "total_price" >= 0
  );

