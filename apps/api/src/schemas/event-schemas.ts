import { EventSourceType, VenueLayoutType } from "@prisma/client";
import { z } from "zod";

const latitudeSchema = z.number().finite().min(-90).max(90);
const longitudeSchema = z.number().finite().min(-180).max(180);
const dateSchema = z.coerce.date();
const timezoneSchema = z.string().min(1).max(80).refine((timezone) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}, "Use a valid IANA timezone.");

const eventFields = {
  code: z.string().trim().toUpperCase().min(1).max(40).regex(/^[A-Z0-9][A-Z0-9_-]*$/),
  name: z.string().trim().min(1).max(180),
  description: z.string().trim().min(1).max(10000),
  category: z.string().trim().min(1).max(60),
  venueName: z.string().trim().min(1).max(180),
  venueAddress: z.string().trim().min(1).max(300),
  city: z.string().trim().min(1).max(100),
  country: z.string().trim().min(1).max(100),
  timezone: timezoneSchema,
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  startsAt: dateSchema,
  endsAt: dateSchema,
  ticketPrice: z.number().finite().min(0).max(99999999.99).multipleOf(0.01),
  totalSeats: z.number().int().min(0).max(10000000),
  imageUrl: z.string().url().max(500).optional(),
  venueLayoutType: z.nativeEnum(VenueLayoutType).optional(),
  sourceType: z.nativeEnum(EventSourceType).optional(),
  externalUrl: z.string().url().max(800).optional(),
};

export const createEventSchema = z.object(eventFields).strict().refine(
  (event) => event.endsAt > event.startsAt,
  { path: ["endsAt"], message: "End time must be after start time." },
);

const updateFields = Object.fromEntries(
  Object.entries(eventFields)
    .filter(([key]) => key !== "totalSeats")
    .map(([key, schema]) => [key, schema.optional()]),
);
export const updateEventSchema = z.object(updateFields).strict().refine(
  (event) => Object.keys(event).length > 0,
  "Provide at least one event detail to update.",
);

export const addSeatsSchema = z.object({ seats: z.number().int().positive().max(10000000) }).strict();

const optionalNumber = z.string().optional().transform((value, context) => {
  if (value === undefined || value === "") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Expected a finite number." });
    return z.NEVER;
  }
  return number;
});

export const eventSearchSchema = z.object({
  q: z.string().trim().max(180).optional(),
  name: z.string().trim().max(180).optional(),
  venue: z.string().trim().max(180).optional(),
  category: z.string().trim().max(60).optional(),
  city: z.string().trim().max(100).optional(),
  sourceType: z.nativeEnum(EventSourceType).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  minPrice: optionalNumber.pipe(z.number().min(0).optional()),
  maxPrice: optionalNumber.pipe(z.number().min(0).optional()),
  latitude: optionalNumber.pipe(latitudeSchema.optional()),
  longitude: optionalNumber.pipe(longitudeSchema.optional()),
  radiusKm: optionalNumber.pipe(z.number().positive().max(500).optional()),
  west: optionalNumber.pipe(longitudeSchema.optional()),
  east: optionalNumber.pipe(longitudeSchema.optional()),
  south: optionalNumber.pipe(latitudeSchema.optional()),
  north: optionalNumber.pipe(latitudeSchema.optional()),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
}).strict().refine((filters) => !filters.from || !filters.to || filters.from <= filters.to, {
  path: ["to"], message: "The end date must be on or after the start date.",
}).refine((filters) => filters.minPrice === undefined || filters.maxPrice === undefined || filters.minPrice <= filters.maxPrice, {
  path: ["maxPrice"], message: "Maximum price must be at least the minimum price.",
}).refine((filters) => {
  const bounds = [filters.west, filters.east, filters.south, filters.north];
  return bounds.every((value) => value === undefined) || bounds.every((value) => value !== undefined)
    && filters.south! <= filters.north!;
}, { path: ["bounds"], message: "Provide complete, ordered map bounds." })
.refine((filters) => (filters.latitude === undefined) === (filters.longitude === undefined), {
  path: ["latitude"], message: "Latitude and longitude must be provided together.",
}).refine((filters) => filters.radiusKm === undefined || filters.latitude !== undefined, {
  path: ["radiusKm"], message: "A radius search requires latitude and longitude.",
});

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type EventSearchFilters = z.infer<typeof eventSearchSchema>;
