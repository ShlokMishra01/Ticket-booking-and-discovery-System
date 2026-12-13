import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { CalendarDays, Clock3, MapPin, Ticket, Users } from "lucide-react";
import { apiFetch } from "../../lib/api.js";
import type { EventSummary } from "../../types/event.js";
import { BookingDialog } from "./BookingDialog.js";
import { useNow } from "../../hooks/useNow.js";

export function EventDetailsPage() {
  const { code = "" } = useParams();
  const [bookingOpen, setBookingOpen] = useState(false);
  const now = useNow();
  const query = useQuery({ queryKey: ["event", code], queryFn: () => apiFetch<{ data: EventSummary }>(`/events/${encodeURIComponent(code)}`) });

  if (query.isLoading) return <div className="empty-state"><span>Loading event…</span></div>;
  if (query.isError || !query.data) return <div className="empty-state"><h2>Event unavailable</h2><p>This event could not be loaded. It may have been removed.</p><Link className="button button-primary" to="/">Back to discover</Link></div>;

  const event = query.data.data;
  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  const started = start.getTime() <= now;
  const soldOut = event.availableSeats < 1;

  return (
    <div className="detail-page">
      <div className="breadcrumb"><Link to="/">Discover</Link><span>/</span><span>{event.name}</span></div>
      <section className="detail-hero" aria-label={`${event.name} event image`}>
        {event.imageUrl && <img src={event.imageUrl} alt="" />}
        <div className="detail-hero-copy">{event.isDemo && <span className="demo-pill detail-demo-pill">FICTIONAL DEMO EVENT</span>}<span className="eyebrow">{event.category} · {event.city}, {event.country}</span><h1>{event.name}</h1><p><MapPin size={15} /> {event.venueName}</p></div>
      </section>
      <div className="detail-grid">
        <section className="detail-copy">
          <div className="detail-facts">
            <div className="detail-fact"><CalendarDays size={18} /><div><strong>{formatDate(start, event.timezone)}</strong><span>Event date</span></div></div>
            <div className="detail-fact"><Clock3 size={18} /><div><strong>{formatTime(start, event.timezone)} – {formatTime(end, event.timezone)}</strong><span>Local venue time</span></div></div>
            <div className="detail-fact"><MapPin size={18} /><div><strong>{event.venueName}</strong><span>{event.venueAddress}, {event.city}</span></div></div>
            <div className="detail-fact"><Users size={18} /><div><strong>{event.availableSeats} seats available</strong><span>Current availability</span></div></div>
          </div>
          <h2>About this event</h2>
          <p>{event.description}</p>
          <h2>Hosted by</h2><p>{event.organizerName}{event.isDemo && " · Demonstration only"}</p>
          {event.ticketTiers && event.ticketTiers.length > 0 && <><h2>Ticket options</h2><div className="detail-tier-list">{event.ticketTiers.map((tier) => <div className="detail-tier-row" key={tier.id}><div><strong>{tier.name}</strong><span>{tier.availableSeats} available</span></div><strong>{Number(tier.price) === 0 ? "Free" : `₹${formatPrice(tier.price)}`}</strong></div>)}</div></>}
          <h2>Cancellation policy</h2><p>{event.cancellationPolicy}</p>
          <p className="muted">Event code: {event.code}</p>
        </section>
        <aside className="booking-panel">
          <div className="booking-panel-price">{Number(event.ticketPrice) === 0 ? "Free" : `₹${formatPrice(event.ticketPrice)}`} <small>{Number(event.ticketPrice) === 0 ? "entry" : "/ ticket"}</small></div>
          <p className="availability-line">{soldOut ? "This event is sold out." : `${event.availableSeats} tickets currently available.`}</p>
          <button className="button button-amber button-full" type="button" disabled={soldOut || started} onClick={() => setBookingOpen(true)}><Ticket size={16} /> {soldOut ? "Sold out" : started ? "Event started" : "Book tickets"}</button>
          <p className="availability-line" style={{ marginTop: 13, marginBottom: 0 }}>Secure booking · Final total shown before you confirm</p>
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
