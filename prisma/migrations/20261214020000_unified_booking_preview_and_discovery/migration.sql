-- AlterTable
ALTER TABLE "events" ADD COLUMN     "is_price_estimated" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "locality" VARCHAR(120),
ADD COLUMN     "price_max" DECIMAL(10,2),
ADD COLUMN     "seating_preview_layout" "VenueLayoutType",
ADD COLUMN     "ticket_options" JSONB,
ADD COLUMN     "ticket_url" VARCHAR(800);

-- CreateTable
CREATE TABLE "saved_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "saved_events_user_id_created_at_idx" ON "saved_events"("user_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "saved_events_user_id_event_id_key" ON "saved_events"("user_id", "event_id");

-- AddForeignKey
ALTER TABLE "saved_events" ADD CONSTRAINT "saved_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_events" ADD CONSTRAINT "saved_events_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
