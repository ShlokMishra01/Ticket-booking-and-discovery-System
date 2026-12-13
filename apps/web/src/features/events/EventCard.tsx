import { useState } from "react";
import { ArrowUpRight, CalendarDays, ExternalLink, Grid3X3, MapPin, Ticket } from "lucide-react";
import { Link } from "react-router-dom";
import { useNow } from "../../hooks/useNow.js";
import type { EventSummary } from "../../types/event.js";

type EventCardProps = {
  event: EventSummary;
  selected?: boolean;
  onSelect: (event: EventSummary) => void;
  onBook: (event: EventSummary) => void;
};

export function EventCard({ event, selected = false, onSelect, onBook }: EventCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const now = useNow();
  const startsAt = new Date(event.startsAt);
  const hasStarted = startsAt.getTime() <= now;
  const isExternal = event.sourceType === "EXTERNAL";
  const soldOut = !isExternal && event.availableSeats <= 0;
  const hasSeatMap = !isExternal && Boolean(event.venueLayoutType && event.venueLayoutType !== "GENERAL_ADMISSION");

  return (
    <article className={`event-card group ${selected ? "is-selected" : ""}`}>
      <button
        className="event-art"
        type="button"
        onClick={() => onSelect(event)}
        aria-label={`Show ${event.name} on map`}
      >
        {event.imageUrl && !imgFailed ? (
          <img src={event.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImgFailed(true)} />
        ) : (
          <span className={`art-wash art-${slug(event.category)}`} aria-hidden="true" />
        )}
        <span className="category-pill">{event.category}</span>
        {event.isDemo && <span className="demo-pill">DEMO</span>}
        {isExternal && <span className="source-pill">REAL EVENT</span>}
        {hasSeatMap && <span className="seatmap-pill"><Grid3X3 size={10} /> SEAT MAP</span>}
        <span className="art-location"><MapPin size={13} /> {event.city}</span>
      </button>
      <div className="event-card-body">
        <div className="event-card-date"><CalendarDays size={14} /> {formatDate(startsAt, event.timezone)}</div>
        <Link className="event-card-title" to={`/events/${encodeURIComponent(event.code)}`}>
          {event.name}<ArrowUpRight size={16} aria-hidden="true" />
        </Link>
        <p className="event-card-venue"><MapPin size={14} /> {event.venueName} · {event.city}</p>
        <div className="event-card-footer">
          <span className="event-price">
            {event.priceKnown === false
              ? "Check source"
              : Number(event.ticketPrice) === 0
                ? "Free"
                : `₹${formatPrice(event.ticketPrice)}`}{" "}
            <small>{event.priceKnown === false ? "for price" : Number(event.ticketPrice) === 0 ? "entry" : "/ ticket"}</small>
          </span>
          {isExternal && event.externalUrl ? (
            <a
              className="button button-compact button-quiet"
              href={event.externalUrl}
              target="_blank"
              rel="noreferrer noopener"
              aria-label={`Open official source for ${event.name}`}
            >
              <ExternalLink size={14} /> Source
            </a>
          ) : (
            <button
              type="button"
              className="button button-compact button-primary"
              disabled={soldOut || hasStarted}
              onClick={() => onBook(event)}
              aria-label={soldOut ? "Sold out" : hasStarted ? "Event started" : `Book ${event.name}`}
            >
              <Ticket size={14} /> {soldOut ? "Sold out" : hasStarted ? "Started" : hasSeatMap ? "Seats" : "Book"}
            </button>
          )}
        </div>
        {!isExternal && !soldOut && event.availableSeats <= 10 && (
          <p className="seats-note">Only {event.availableSeats} tickets left</p>
        )}
      </div>
    </article>
  );
}

function formatDate(date: Date, timezone: string) {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timezone,
  }).format(date);
}

function formatPrice(price: string) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(price));
}

function slug(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
