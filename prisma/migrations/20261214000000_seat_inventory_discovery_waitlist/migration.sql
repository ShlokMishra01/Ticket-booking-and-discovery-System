-- CreateEnum
CREATE TYPE "EventSourceType" AS ENUM ('INTERNAL', 'DEMO', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "EventSourceKind" AS ENUM ('ICS', 'RSS', 'HTML_JSONLD', 'API_JSON');

-- CreateEnum
CREATE TYPE "EventVerificationStatus" AS ENUM ('VERIFIED', 'UNVERIFIED', 'DEMO');

-- CreateEnum
CREATE TYPE "VenueLayoutType" AS ENUM ('GENERAL_ADMISSION', 'CINEMA', 'STADIUM', 'CONCERT', 'THEATRE', 'AUDITORIUM');

-- CreateEnum
CREATE TYPE "SeatInventoryStatus" AS ENUM ('AVAILABLE', 'HELD', 'BOOKED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "SeatHoldStatus" AS ENUM ('ACTIVE', 'CONVERTED', 'RELEASED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "WaitlistStatus" AS ENUM ('WAITING', 'OFFERED', 'ACCEPTED', 'EXPIRED', 'CANCELLED');

-- AlterTable
ALTER TABLE "events" ADD COLUMN     "external_id" VARCHAR(255),
ADD COLUMN     "external_url" VARCHAR(800),
ADD COLUMN     "seat_map_config" JSONB,
ADD COLUMN     "source_id" UUID,
ADD COLUMN     "source_type" "EventSourceType" NOT NULL DEFAULT 'INTERNAL',
ADD COLUMN     "venue_layout_type" "VenueLayoutType" NOT NULL DEFAULT 'GENERAL_ADMISSION',
ADD COLUMN     "verification_status" "EventVerificationStatus" NOT NULL DEFAULT 'VERIFIED';

-- AlterTable
ALTER TABLE "issued_tickets" ADD COLUMN     "seat_id" UUID,
ADD COLUMN     "seat_label" VARCHAR(80);

-- CreateTable
CREATE TABLE "event_sources" (
    "id" UUID NOT NULL,
    "name" VARCHAR(140) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "kind" "EventSourceKind" NOT NULL,
    "url" VARCHAR(800) NOT NULL,
    "default_city" VARCHAR(100),
    "default_country" VARCHAR(100),
    "default_timezone" VARCHAR(80),
    "default_latitude" DOUBLE PRECISION,
    "default_longitude" DOUBLE PRECISION,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_synced_at" TIMESTAMPTZ(3),
    "last_sync_status" VARCHAR(200),
    "last_sync_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "event_sources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seats" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "ticket_tier_id" UUID,
    "section" VARCHAR(80) NOT NULL,
    "row_label" VARCHAR(20) NOT NULL,
    "seat_number" VARCHAR(20) NOT NULL,
    "label" VARCHAR(40) NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "status" "SeatInventoryStatus" NOT NULL DEFAULT 'AVAILABLE',

    CONSTRAINT "seats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seat_holds" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "seat_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "booking_id" UUID,
    "status" "SeatHoldStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seat_holds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waitlist_entries" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "requested_seats" INTEGER NOT NULL DEFAULT 1,
    "status" "WaitlistStatus" NOT NULL DEFAULT 'WAITING',
    "offer_token" VARCHAR(100),
    "offer_expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "event_sources_slug_key" ON "event_sources"("slug");

-- CreateIndex
CREATE INDEX "seats_event_id_status_idx" ON "seats"("event_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "seats_event_id_section_row_label_seat_number_key" ON "seats"("event_id", "section", "row_label", "seat_number");

-- CreateIndex
CREATE INDEX "seat_holds_event_id_seat_id_status_idx" ON "seat_holds"("event_id", "seat_id", "status");

-- CreateIndex
CREATE INDEX "seat_holds_expires_at_status_idx" ON "seat_holds"("expires_at", "status");

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_entries_offer_token_key" ON "waitlist_entries"("offer_token");

-- CreateIndex
CREATE INDEX "waitlist_entries_event_id_status_created_at_idx" ON "waitlist_entries"("event_id", "status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_entries_event_id_user_id_key" ON "waitlist_entries"("event_id", "user_id");

-- CreateIndex
CREATE INDEX "events_source_type_starts_at_idx" ON "events"("source_type", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "events_source_id_external_id_key" ON "events"("source_id", "external_id");

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "event_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issued_tickets" ADD CONSTRAINT "issued_tickets_seat_id_fkey" FOREIGN KEY ("seat_id") REFERENCES "seats"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seats" ADD CONSTRAINT "seats_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seats" ADD CONSTRAINT "seats_ticket_tier_id_fkey" FOREIGN KEY ("ticket_tier_id") REFERENCES "ticket_tiers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_holds" ADD CONSTRAINT "seat_holds_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_holds" ADD CONSTRAINT "seat_holds_seat_id_fkey" FOREIGN KEY ("seat_id") REFERENCES "seats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_holds" ADD CONSTRAINT "seat_holds_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seat_holds" ADD CONSTRAINT "seat_holds_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
