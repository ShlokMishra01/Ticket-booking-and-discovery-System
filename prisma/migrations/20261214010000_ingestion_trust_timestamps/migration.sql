-- AlterTable
ALTER TABLE "event_sources" ADD COLUMN     "consecutive_failures" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "events" ADD COLUMN     "has_verified_coordinates" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "last_seen_at" TIMESTAMPTZ(3),
ADD COLUMN     "last_verified_at" TIMESTAMPTZ(3),
ADD COLUMN     "price_known" BOOLEAN NOT NULL DEFAULT true;
