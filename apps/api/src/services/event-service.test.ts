import { beforeEach, describe, expect, it, vi } from "vitest";
import { EventService, type EventRepository } from "./event-service.js";

describe("EventService", () => {
  const create = vi.fn<EventRepository["create"]>();
  const find = vi.fn<EventRepository["find"]>();
  const update = vi.fn<EventRepository["update"]>();
  const service = new EventService({ create, find, update } as unknown as EventRepository);
  const input = {
    code: "TCK-1", name: "Show", description: "Live show", category: "music",
    venueName: "Hall", venueAddress: "1 Main Street", city: "Pune", country: "India",
    timezone: "Asia/Kolkata", latitude: 18.52, longitude: 73.85,
    startsAt: new Date("2027-01-10T12:00:00Z"), endsAt: new Date("2027-01-10T14:00:00Z"),
    ticketPrice: 500, totalSeats: 40,
  };

  beforeEach(() => {
    create.mockReset();
    find.mockReset();
    update.mockReset();
  });

  it("delegates validated event creation to its repository", async () => {
    const created = { id: "event-1" } as Awaited<ReturnType<EventRepository["create"]>>;
    create.mockResolvedValue(created);
    await expect(service.create(input)).resolves.toBe(created);
    expect(create).toHaveBeenCalledWith(input);
  });

  it("rejects an update that would make the event end before it starts", async () => {
    find.mockResolvedValue({
      id: "event-1",
      startsAt: new Date("2027-01-10T12:00:00Z"),
      endsAt: new Date("2027-01-10T14:00:00Z"),
    } as Awaited<ReturnType<EventRepository["find"]>>);
    const error = await service.update("event-1", { endsAt: new Date("2027-01-09T12:00:00Z") }).catch((value: unknown) => value);
    expect(error).toMatchObject({ status: 400, code: "INVALID_EVENT_DATES" });
    expect(update).not.toHaveBeenCalled();
  });
});
