import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { CalendarDays, CalendarPlus, Clock3, CloudSun, ExternalLink, MapPin, Share2, Ticket, Users } from "lucide-react";
import { apiFetch, jsonBody } from "../../lib/api.js";
import type { EventSummary } from "../../types/event.js";
import { BookingDialog } from "./BookingDialog.js";
import { useNow } from "../../hooks/useNow.js";
import { useAuth } from "../../state/auth-context.js";

type WaitlistStatusResponse = {
  inWaitlist: boolean;
  position: number | null;
  entry: { status: "WAITING" | "OFFERED" | "ACCEPTED" | "EXPIRED" | "CANCELLED"; offerExpiresAt: string | null } | null;
};

export function EventDetailsPage() {
  const { code = "" } = useParams();
  const [bookingOpen, setBookingOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const now = useNow();
  const { session } = useAuth();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["event", code],
    queryFn: () => apiFetch<{ data: EventSummary }>(`/events/${encodeURIComponent(code)}`),
  });

  const event = query.data?.data;

  const weatherQuery = useQuery({
    queryKey: ["event-weather", event?.id],
    queryFn: () => apiFetch<{ data: { available: boolean; maxTempC?: number; minTempC?: number; rainChancePercent?: number; summary?: string } }>(`/events/${event!.id}/weather`),
    enabled: Boolean(event?.id),
  });

  const relatedQuery = useQuery({
    queryKey: ["event-related", event?.id],
    queryFn: () => apiFetch<{ data: EventSummary[] }>(`/events/${event!.id}/related`),
    enabled: Boolean(event?.id),
  });
  const isExternal = event?.sourceType === "EXTERNAL";
  const soldOut = Boolean(event && !isExternal && event.availableSeats < 1);

  const waitlistQuery = useQuery({
    queryKey: ["waitlist", event?.id],
    queryFn: () => apiFetch<{ data: WaitlistStatusResponse }>(`/events/${event!.id}/waitlist/me`),
    enabled: Boolean(event?.id && session && soldOut),
  });

  const joinWaitlistMutation = useMutation({
    mutationFn: () => apiFetch(`/events/${event!.id}/waitlist`, { method: "POST", body: jsonBody({ requestedSeats: 1 }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["waitlist", event?.id] }),
  });

  const leaveWaitlistMutation = useMutation({
    mutationFn: () => apiFetch(`/events/${event!.id}/waitlist`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["waitlist", event?.id] }),
  });

  if (query.isLoading) return <div className="empty-state"><span>Loading event…</span></div>;
  if (query.isError || !event) {
    return (
      <div className="empty-state">
        <h2>Event unavailable</h2>
        <p>This event could not be loaded. It may have been removed.</p>
        <Link className="button button-primary" to="/">Back to discover</Link>
      </div>
    );
  }

  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  const started = start.getTime() <= now;
  const waitlist = waitlistQuery.data?.data;

  return (
    <div className="detail-page">
      <div className="breadcrumb"><Link to="/">Discover</Link><span>/</span><span>{event.name}</span></div>
      <section className="detail-hero" aria-label={`${event.name} event image`}>
        {!imgFailed && (
          <img src={`/api/media/poster/${encodeURIComponent(event.id)}?w=1200`} alt="" onError={() => setImgFailed(true)} />
        )}
        <div className="detail-hero-copy">
          {event.isDemo && <span className="demo-pill detail-demo-pill">FICTIONAL DEMO EVENT</span>}
          {isExternal && (
            <span className="demo-pill detail-demo-pill">
              EXTERNAL SOURCE · {event.verificationStatus ?? "UNVERIFIED"}
            </span>
          )}
          <span className="eyebrow">{event.category} · {event.city}, {event.country}</span>
          <h1>{event.name}</h1>
          <p><MapPin size={15} /> {event.venueName}</p>
        </div>
      </section>
      <div className="detail-grid">
        <section className="detail-copy">
          <div className="detail-facts">
            <div className="detail-fact"><CalendarDays size={18} /><div><strong>{formatDate(start, event.timezone)}</strong><span>Event date</span></div></div>
            <div className="detail-fact"><Clock3 size={18} /><div><strong>{formatTime(start, event.timezone)} – {formatTime(end, event.timezone)}</strong><span>Local venue time</span></div></div>
            <div className="detail-fact"><MapPin size={18} /><div><strong>{event.venueName}</strong><span>{event.venueAddress}, {event.city}</span></div></div>
            <div className="detail-fact">
              <Users size={18} />
              <div>
                <strong>{isExternal ? "External ticketing" : `${event.availableSeats} seats available`}</strong>
                <span>{event.venueLayoutType ? `${event.venueLayoutType.replaceAll("_", " ")} layout` : "Current availability"}</span>
              </div>
            </div>
          </div>
          <h2>About this event</h2>
          <p>{event.description}</p>
          <h2>Hosted by</h2>
          <p>{event.organizerName}{event.isDemo && " · Demonstration only"}</p>
          {isExternal && (
            <p className="muted">
              Source: {event.source?.name ?? event.organizerName}
              {event.lastVerifiedAt && ` · Last verified ${formatDate(new Date(event.lastVerifiedAt), event.timezone)}`}
              {event.hasVerifiedCoordinates === false && " · Exact venue coordinates not provided by source"}
            </p>
          )}
          {event.ticketTiers && event.ticketTiers.length > 0 && (
            <>
              <h2>Ticket options</h2>
              <div className="detail-tier-list">
                {event.ticketTiers.map((tier) => (
                  <div className="detail-tier-row" key={tier.id}>
                    <div><strong>{tier.name}</strong><span>{tier.availableSeats} available</span></div>
                    <strong>{Number(tier.price) === 0 ? "Free" : `₹${formatPrice(tier.price)}`}</strong>
                  </div>
                ))}
              </div>
            </>
          )}
          <h2>Cancellation policy</h2>
          <p>{event.cancellationPolicy}</p>
          {weatherQuery.data?.data.available && (
            <div className="weather-strip" role="note">
              <CloudSun size={18} />
              <div>
                <strong>Expected weather: {weatherQuery.data.data.summary}</strong>
                <span>
                  {weatherQuery.data.data.minTempC}°C – {weatherQuery.data.data.maxTempC}°C · {weatherQuery.data.data.rainChancePercent}% rain chance (via Open-Meteo)
                </span>
              </div>
            </div>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
            <a className="button button-quiet button-compact" href={`/api/events/${encodeURIComponent(event.id)}/ics`}>
              <CalendarPlus size={14} /> Add to calendar (.ics)
            </a>
            <button
              type="button"
              className="button button-quiet button-compact"
              onClick={() => {
                if (navigator.share) void navigator.share({ title: event.name, url: window.location.href });
                else void navigator.clipboard?.writeText(window.location.href);
              }}
            >
              <Share2 size={14} /> Share event
            </button>
          </div>
          {relatedQuery.data?.data && relatedQuery.data.data.length > 0 && (
            <div style={{ marginTop: 26 }}>
              <h2>Similar upcoming events</h2>
              <div className="alternatives-grid">
                {relatedQuery.data.data.map((rel) => (
                  <Link key={rel.id} to={`/events/${encodeURIComponent(rel.code)}`} className="compare-col">
                    <strong>{rel.name}</strong>
                    <span>{rel.venueName} · {rel.city}</span>
                    <span>{formatDate(new Date(rel.startsAt), rel.timezone)}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
          <p className="muted" style={{ marginTop: 16 }}>Event code: {event.code}</p>
        </section>

        <aside className="booking-panel">
          <div className="booking-panel-price">
            {event.priceKnown === false
              ? "Price on source"
              : Number(event.ticketPrice) === 0
                ? "Free"
                : `₹${formatPrice(event.ticketPrice)}`}{" "}
            <small>{event.priceKnown === false ? "" : Number(event.ticketPrice) === 0 ? "entry" : "/ ticket"}</small>
          </div>

          {isExternal ? (
            <>
              <p className="availability-line">
                Preview seating &amp; ticket details inside TICKORA, then complete purchase on {event.organizerName ?? "the official provider"}.
              </p>
              <button
                className="button button-amber button-full"
                type="button"
                disabled={started}
                onClick={() => setBookingOpen(true)}
              >
                <Ticket size={16} /> {started ? "Event started" : "Preview tickets & seats"}
              </button>
              {event.externalUrl && (
                <a
                  className="button button-quiet button-full"
                  style={{ marginTop: 8 }}
                  href={event.ticketUrl ?? event.externalUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <ExternalLink size={15} /> Official provider page
                </a>
              )}
            </>
          ) : (
            <>
              <p className="availability-line">
                {soldOut ? "This event is currently sold out." : `${event.availableSeats} tickets currently available.`}
              </p>
              <button
                className="button button-amber button-full"
                type="button"
                disabled={soldOut || started}
                onClick={() => setBookingOpen(true)}
              >
                <Ticket size={16} />{" "}
                {soldOut
                  ? "Sold out"
                  : started
                    ? "Event started"
                    : event.venueLayoutType && event.venueLayoutType !== "GENERAL_ADMISSION"
                      ? "Select seats"
                      : "Book tickets"}
              </button>

              {soldOut && !started && (
                <div className="waitlist-box">
                  {!session ? (
                    <Link className="button button-quiet button-full" to={`/login?next=${encodeURIComponent(`/events/${event.code}`)}`}>
                      Sign in to join waitlist
                    </Link>
                  ) : waitlist?.inWaitlist ? (
                    <>
                      <p className="muted">
                        {waitlist.entry?.status === "OFFERED"
                          ? "A waitlist offer is open for you!"
                          : `You are #${waitlist.position ?? 1} on the waitlist.`}
                      </p>
                      <button
                        type="button"
                        className="button button-quiet button-full"
                        disabled={leaveWaitlistMutation.isPending}
                        onClick={() => leaveWaitlistMutation.mutate()}
                      >
                        Leave waitlist
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="button button-quiet button-full"
                      disabled={joinWaitlistMutation.isPending}
                      onClick={() => joinWaitlistMutation.mutate()}
                    >
                      Join FIFO waitlist
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          <p className="availability-line" style={{ marginTop: 13, marginBottom: 0 }}>
            Secure booking · Final total shown before you confirm
          </p>
        </aside>
      </div>
      {bookingOpen && <BookingDialog event={event} onClose={() => setBookingOpen(false)} />}
    </div>
  );
}

function formatDate(date: Date, timezone: string) {
  return new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: timezone }).format(date);
}
function formatTime(date: Date, timezone: string) {
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: timezone }).format(date);
}
function formatPrice(price: string) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(price));
}
