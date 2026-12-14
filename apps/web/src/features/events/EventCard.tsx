import { useState } from "react";
import { ArrowUpRight, Bookmark, CalendarDays, GitCompare, Grid3X3, MapPin, Ticket } from "lucide-react";
import { Link } from "react-router-dom";
import { useNow } from "../../hooks/useNow.js";
import type { EventSummary } from "../../types/event.js";

type EventCardProps = {
  event: EventSummary;
  selected?: boolean;
  hovered?: boolean;
  saved?: boolean;
  compared?: boolean;
  onHover?: (code: string | undefined) => void;
  onToggleSave?: (event: EventSummary) => void;
  onToggleCompare?: (event: EventSummary) => void;
  onSelect: (event: EventSummary) => void;
  onBook: (event: EventSummary) => void;
};

export function EventCard({
  event,
  selected = false,
  hovered = false,
  saved = false,
  compared = false,
  onHover,
  onToggleSave,
  onToggleCompare,
  onSelect,
  onBook,
}: EventCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const now = useNow();
  const startsAt = new Date(event.startsAt);
  const hasStarted = startsAt.getTime() <= now;
  const isExternal = event.sourceType === "EXTERNAL";
  const soldOut = !isExternal && event.availableSeats <= 0;
  const hasSeatMap = !isExternal && Boolean(event.venueLayoutType && event.venueLayoutType !== "GENERAL_ADMISSION");
  const hasPreviewMap = isExternal && Boolean(event.seatingPreviewLayout && event.seatingPreviewLayout !== "GENERAL_ADMISSION");

  return (
    <article
      className={`event-card group ${selected || hovered ? "is-selected" : ""}`}
      onMouseEnter={() => onHover?.(event.code)}
      onMouseLeave={() => onHover?.(undefined)}
    >
      <button
        className="event-art"
        type="button"
        onClick={() => onSelect(event)}
        aria-label={`Show ${event.name} on map`}
      >
        <img
          src={`/api/media/poster/${encodeURIComponent(event.id)}?w=400`}
          alt=""
          loading="lazy"
          onError={() => setImgFailed(true)}
          style={imgFailed ? { display: "none" } : undefined}
        />
        {imgFailed && <span className={`art-wash art-${slug(event.category)}`} aria-hidden="true" />}
        <span className="category-pill">{event.category}</span>
        {event.isDemo && <span className="demo-pill">DEMO</span>}
        {isExternal && <span className="source-pill">REAL EVENT</span>}
        {(hasSeatMap || hasPreviewMap) && (
          <span className="seatmap-pill"><Grid3X3 size={10} /> {hasPreviewMap ? "SEAT PREVIEW" : "SEAT MAP"}</span>
        )}
        <span className="art-location"><MapPin size={13} /> {event.city}</span>
      </button>
      <div className="event-card-body">
        <div className="event-card-date"><CalendarDays size={14} /> {formatDate(startsAt, event.timezone)}</div>
        <Link className="event-card-title" to={`/events/${encodeURIComponent(event.code)}`}>
          {event.name}<ArrowUpRight size={16} aria-hidden="true" />
        </Link>
        <p className="event-card-venue">
          <MapPin size={14} /> {event.venueName} · {event.locality ?? event.city}
          {event.hasVerifiedCoordinates === false && <span className="approx-badge">Location approx.</span>}
        </p>
        {event.matchReasons && event.matchReasons.length > 0 && (
          <div className="match-reasons-row">
            {event.matchReasons.map((reason) => (
              <span key={reason} className="match-reason-chip">{reason}</span>
            ))}
          </div>
        )}
        <div className="event-card-footer">
          <span className="event-price">
            {event.priceKnown === false
              ? "Check source"
              : Number(event.ticketPrice) === 0
                ? "Free"
                : `₹${formatPrice(event.ticketPrice)}`}{" "}
            <small>{event.priceKnown === false ? "for price" : Number(event.ticketPrice) === 0 ? "entry" : "/ ticket"}</small>
          </span>
          <div className="card-action-group">
            {onToggleSave && (
              <button
                type="button"
                className={`icon-button ${saved ? "active-save" : ""}`}
                aria-label={saved ? `Unsave ${event.name}` : `Save ${event.name}`}
                aria-pressed={saved}
                onClick={() => onToggleSave(event)}
              >
                <Bookmark size={14} />
              </button>
            )}
            {onToggleCompare && (
              <button
                type="button"
                className={`icon-button ${compared ? "active-compare" : ""}`}
                aria-label={compared ? `Remove ${event.name} from compare` : `Compare ${event.name}`}
                aria-pressed={compared}
                onClick={() => onToggleCompare(event)}
              >
                <GitCompare size={14} />
              </button>
            )}
            <button
              type="button"
              className="button button-compact button-primary"
              disabled={(!isExternal && soldOut) || hasStarted}
              onClick={() => onBook(event)}
              aria-label={
                hasStarted
                  ? "Event started"
                  : isExternal
                    ? `Preview tickets for ${event.name}`
                    : soldOut
                      ? "Sold out"
                      : `Book ${event.name}`
              }
            >
              <Ticket size={14} /> {hasStarted ? "Started" : isExternal ? "Preview & Book" : soldOut ? "Sold out" : hasSeatMap ? "Seats" : "Book"}
            </button>
          </div>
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
