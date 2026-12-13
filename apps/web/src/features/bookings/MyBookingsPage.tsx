import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays, Check, Clock3, MapPin, Ticket, X } from "lucide-react";
import QRCode from "qrcode";
import { apiFetch } from "../../lib/api.js";
import { useNow } from "../../hooks/useNow.js";

type Booking = {
  id: string;
  eventId: string;
  tickets: number;
  unitPriceSnapshot: string;
  totalPrice: string;
  bookedAt: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "FAILED";
  ticketTier: { name: string } | null;
  demoPayment: { status: "PENDING" | "SUCCESS" | "FAILED" | "CANCELLED" | "REFUNDED"; method: "UPI" | "CARD"; amount: string } | null;
  issuedTickets: Array<{ id: string; token: string; status: "ACTIVE" | "CHECKED_IN" | "CANCELLED" | "REFUNDED"; seatLabel?: string | null }>;
  event: { code: string; name: string; venueName: string; city: string; startsAt: string; timezone: string; imageUrl: string | null; organizerName: string; isDemo: boolean };
};

export function MyBookingsPage() {
  const now = useNow();
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [message, setMessage] = useState("");
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["bookings"], queryFn: () => apiFetch<{ data: Booking[] }>("/bookings/me") });
  const cancelMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/bookings/${id}/cancel`, { method: "POST" }),
    onSuccess: async () => {
      setCancelTarget(null);
      setMessage("Your booking was cancelled and the tickets were returned to availability.");
      await Promise.all([queryClient.invalidateQueries({ queryKey: ["bookings"] }), queryClient.invalidateQueries({ queryKey: ["events"] })]);
    },
    onError: (error: Error) => setMessage(error.message),
  });

  return (
    <>
      <section className="page-title"><span className="eyebrow">Your plans</span><h1>My tickets</h1><p>Every booking in one place, with the event details close at hand.</p></section>
      {searchParams.get("booked") === "1" && <p className="success-note" role="status"><Check size={16} /> Booking confirmed. Your ticket is ready below.</p>}
      {message && <p className="success-note" role="status">{message}<button type="button" aria-label="Dismiss message" onClick={() => setMessage("")}><X size={14} /></button></p>}
      {query.isLoading && <div className="empty-state"><span>Loading your tickets…</span></div>}
      {query.isError && <div className="load-error" role="alert">Bookings couldn’t be loaded. <button className="button button-quiet button-compact" onClick={() => void query.refetch()}>Retry</button></div>}
      {query.data?.data.length === 0 && <div className="empty-state"><span className="empty-icon"><Ticket size={24} /></span><h2>Your next night out is waiting</h2><p>When you book an event, the ticket details will be saved here.</p><Link className="button button-primary" to="/">Explore events</Link></div>}
      {query.data && query.data.data.length > 0 && <div className="ticket-list">
        {query.data.data.map((booking) => {
          const startsAt = new Date(booking.event.startsAt);
          const canCancel = booking.status === "CONFIRMED" && startsAt.getTime() > now;
          return <article className="ticket-card" key={booking.id}>
            <div>
              <span className={`status-pill ${booking.status !== "CONFIRMED" ? "cancelled" : ""}`}>{booking.status.toLowerCase()}</span>
              <h2><Link to={`/events/${encodeURIComponent(booking.event.code)}`}>{booking.event.name}</Link></h2>
              <div className="ticket-meta"><span><CalendarDays size={13} /> {formatDate(startsAt, booking.event.timezone)}</span><span><MapPin size={13} /> {booking.event.venueName} · {booking.event.city}</span><span><Ticket size={13} /> {booking.ticketTier?.name ?? "General admission"} · {booking.tickets} {booking.tickets === 1 ? "ticket" : "tickets"}</span><span><Clock3 size={13} /> Booked {formatDate(new Date(booking.bookedAt))}</span>{booking.demoPayment && <span>{booking.event.isDemo ? "Demo " : ""}payment: {booking.demoPayment.status.toLowerCase()}</span>}</div>
              {booking.event.isDemo && <span className="demo-pill-inline">DEMO EVENT</span>}
              {booking.issuedTickets.length > 0 && <div className="issued-tickets">{booking.issuedTickets.map((ticket, index) => <div className="issued-ticket" key={ticket.id}><QRCodeImage token={ticket.token} label={`${booking.event.name}, ticket ${index + 1}`} /><div><strong>Ticket {index + 1} · {ticket.seatLabel ?? booking.ticketTier?.name ?? "General admission"}</strong><span>Reference {booking.id.slice(0, 8).toUpperCase()} · {ticket.status.replaceAll("_", " ")}</span><button className="button button-quiet button-compact" type="button" onClick={() => window.print()}>Print tickets</button></div></div>)}</div>}
            </div>
            <div className="ticket-actions"><span className="ticket-total">₹{formatPrice(booking.totalPrice)}</span>{canCancel && <button className="button button-outline button-compact" type="button" onClick={() => setCancelTarget(booking)}>Cancel booking</button>}</div>
          </article>;
        })}
      </div>}
      {cancelTarget && <div className="modal-backdrop" role="presentation"><section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="cancel-heading"><div className="modal-header"><div><span className="eyebrow">Cancel booking</span><h2 id="cancel-heading">Return these tickets?</h2><p className="muted">{cancelTarget.event.name} · {cancelTarget.tickets} tickets</p></div><button className="icon-button" type="button" aria-label="Close cancellation" onClick={() => setCancelTarget(null)}><X size={17} /></button></div><p className="muted">This action cannot be undone. The tickets will return to event availability.</p><div className="modal-actions"><button className="button button-quiet" type="button" onClick={() => setCancelTarget(null)}>Keep booking</button><button className="button button-primary" type="button" disabled={cancelMutation.isPending} onClick={() => cancelMutation.mutate(cancelTarget.id)}>{cancelMutation.isPending ? "Cancelling…" : "Confirm cancellation"}</button></div></section></div>}
    </>
  );
}

function QRCodeImage({ token, label }: { token: string; label: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => { let active = true; void QRCode.toDataURL(token, { width: 144, margin: 1, errorCorrectionLevel: "M" }).then((value) => { if (active) setSrc(value); }); return () => { active = false; }; }, [token]);
  return src ? <img className="ticket-qr" src={src} alt={`Verification QR for ${label}`} /> : <span className="ticket-qr-loading" role="status">Preparing QR…</span>;
}

function formatDate(date: Date, timezone?: string) {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", ...(timezone ? { timeZone: timezone } : {}) }).format(date);
}
function formatPrice(price: string) {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(price));
}
