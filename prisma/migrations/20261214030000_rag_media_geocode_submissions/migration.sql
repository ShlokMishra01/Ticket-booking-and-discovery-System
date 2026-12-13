-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "EventSourceKind" ADD VALUE 'TICKETMASTER';
ALTER TYPE "EventSourceKind" ADD VALUE 'EVENTBRITE';
ALTER TYPE "EventSourceKind" ADD VALUE 'WIKIDATA';

-- AlterTable
ALTER TABLE "events" ADD COLUMN     "fingerprint" VARCHAR(128),
ADD COLUMN     "geohash" VARCHAR(16),
ADD COLUMN     "poster_attribution" VARCHAR(240),
ADD COLUMN     "poster_blurhash" VARCHAR(120),
ADD COLUMN     "poster_dominant_color" VARCHAR(20),
ADD COLUMN     "poster_height" INTEGER,
ADD COLUMN     "poster_source" VARCHAR(120),
ADD COLUMN     "poster_url" VARCHAR(800),
ADD COLUMN     "poster_width" INTEGER,
ADD COLUMN     "source_attributions" JSONB;

-- CreateTable
CREATE TABLE "event_embeddings" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "chunk_type" VARCHAR(40) NOT NULL,
    "content_hash" VARCHAR(64) NOT NULL,
    "text" TEXT NOT NULL,
    "embedding_json" JSONB NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "event_embeddings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "geocode_cache" (
    "id" UUID NOT NULL,
    "query_key" VARCHAR(300) NOT NULL,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "provider" VARCHAR(40) NOT NULL,
    "display_name" VARCHAR(300),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "geocode_cache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "submitted_events" (
    "id" UUID NOT NULL,
    "name" VARCHAR(180) NOT NULL,
    "description" TEXT NOT NULL,
    "category" VARCHAR(60) NOT NULL,
    "venue_name" VARCHAR(180) NOT NULL,
    "city" VARCHAR(100) NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "ticket_price" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "external_url" VARCHAR(800),
    "organizer_name" VARCHAR(160) NOT NULL,
    "submitter_email" VARCHAR(320) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "submitted_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "event_embeddings_event_id_idx" ON "event_embeddings"("event_id");

-- CreateIndex
CREATE UNIQUE INDEX "event_embeddings_event_id_chunk_type_key" ON "event_embeddings"("event_id", "chunk_type");

-- CreateIndex
CREATE UNIQUE INDEX "geocode_cache_query_key_key" ON "geocode_cache"("query_key");

-- CreateIndex
CREATE INDEX "submitted_events_status_created_at_idx" ON "submitted_events"("status", "created_at" DESC);

-- CreateIndex
CREATE INDEX "events_fingerprint_idx" ON "events"("fingerprint");

-- CreateIndex
CREATE INDEX "events_geohash_idx" ON "events"("geohash");

-- AddForeignKey
ALTER TABLE "event_embeddings" ADD CONSTRAINT "event_embeddings_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS events_fts_idx ON events USING GIN (to_tsvector('english', coalesce(name, '') || ' ' || coalesce(description, '') || ' ' || coalesce(venue_name, '') || ' ' || coalesce(city, '')));
CREATE INDEX IF NOT EXISTS events_name_trgm_idx ON events USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS events_city_trgm_idx ON events USING GIN (city gin_trgm_ops);
