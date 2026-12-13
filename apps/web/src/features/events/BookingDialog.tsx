import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { Minus, Plus, Ticket, X } from "lucide-react";
import type { EventSummary } from "../../types/event.js";
import { useAuth } from "../../state/auth-context.js";
import { apiFetch, jsonBody } from "../../lib/api.js";
import { useNow } from "../../hooks/useNow.js";

export function BookingDialog({ event, onClose }: { event: EventSummary; onClose: () => void }) {
  const [tickets, setTickets] = useState(1);
  const [errorMessage, setErrorMessage] = useState("");
  const [paymentMessage, setPaymentMessage] = useState("");
  const [ticketTierId, setTicketTierId] = useState(event.ticketTiers?.[0]?.id ?? "");
  const [method, setMethod] = useState<"UPI" | "CARD">("UPI");
  const [outcome, setOutcome] = useState<"SUCCESS" | "FAILED" | "CANCELLED">("SUCCESS");
  const now = useNow();
  const hasStarted = new Date(event.startsAt).getTime() <= now;
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const mutation = useMutation({
    mutationFn: async () => {
      if (event.isDemo) return apiFetch<{ data: { bookingId: string; bookingStatus: string; paymentStatus: string } }>("/bookings/demo-payments", {
        method: "POST", body: jsonBody({ eventId: event.id, ticketTierId: ticketTierId || undefined, tickets, method, outcome, idempotencyKey: crypto.randomUUID() }),
      });
      const result = await apiFetch<{ data: { id: string } }>(`/events/${event.id}/book`, { method: "POST", body: jsonBody({ tickets }) });
      return { data: { bookingId: result.data.id, bookingStatus: "CONFIRMED", paymentStatus: "CONFIRMED" } };
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["bookings"] });
      await queryClient.invalidateQueries({ queryKey: ["events"] });
      if (event.isDemo && result.data.bookingStatus !== "CONFIRMED") {
        setPaymentMessage(result.data.bookingStatus === "FAILED" ? "Demo payment failed. No tickets were reserved." : "Demo payment cancelled. No tickets were reserved.");
        return;
      }
      onClose();
      navigate("/my-tickets?booked=1");
    },
    onError: (error: Error) => setErrorMessage(error.message),
  });
  const ticketTier = event.ticketTiers?.find((tier) => tier.id === ticketTierId);
  const unitPrice = ticketTier ? Number(ticketTier.price) : Number(event.ticketPrice);
  const available = ticketTier?.availableSeats ?? event.availableSeats;
  const total = unitPrice * tickets;

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(eventClick) => { if (eventClick.target === eventClick.currentTarget) onClose(); }}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="booking-title">
        <div className="modal-header">
          <div><span className="eyebrow">Reserve tickets</span><h2 id="booking-title">{event.name}</h2><p className="muted">{event.venueName} · {event.city}</p></div>
          <button className="icon-button" type="button" aria-label="Close booking" onClick={onClose}><X size={17} /></button>
        </div>
        {!session ? (
          <div className="form-stack"><p className="muted">Sign in to book tickets and keep them together in My Tickets.</p><Link className="button button-primary button-full" to={`/login?next=${encodeURIComponent(`/events/${event.code}`)}`}>Sign in to continue</Link></div>
        ) : (
          <form className="form-stack" onSubmit={(submitEvent) => { submitEvent.preventDefault(); mutation.mutate(); }}>
            {event.ticketTiers && event.ticketTiers.length > 0 && <div className="form-field"><label htmlFor="ticket-tier">Ticket type</label><select id="ticket-tier" value={ticketTierId} onChange={(change) => { setTicketTierId(change.target.value); setTickets(1); setPaymentMessage(""); }} className="payment-select">{event.ticketTiers.map((tier) => <option key={tier.id} value={tier.id} disabled={tier.availableSeats < 1}>{tier.name} · {Number(tier.price) === 0 ? "Free" : `₹${formatPrice(Number(tier.price))}`} · {tier.availableSeats} left</option>)}</select></div>}
            <div className="form-field"><label htmlFor="ticket-count">Number of tickets</label><div className="quantity-control"><button type="button" aria-label="Remove one ticket" disabled={tickets <= 1} onClick={() => setTickets((count) => count - 1)}><Minus size={14} /></button><output id="ticket-count" aria-live="polite">{tickets}</output><button type="button" aria-label="Add one ticket" disabled={tickets >= available} onClick={() => setTickets((count) => count + 1)}><Plus size={14} /></button></div><small className="muted">{available} tickets currently available</small></div>
            <div className="modal-total"><span>Subtotal · ₹{new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(unitPrice)} each</span><strong>₹{new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(total)}</strong></div>
            {event.isDemo && <div className="demo-payment-box"><strong>DEMO PAYMENT — NO REAL MONEY IS TRANSFERRED.</strong><div className="form-grid two"><label className="form-field">Payment method<select className="payment-select" value={method} onChange={(change) => setMethod(change.target.value as "UPI" | "CARD")}><option value="UPI">Demo UPI</option><option value="CARD">Demo card</option></select></label><label className="form-field">Simulation<select className="payment-select" value={outcome} onChange={(change) => { setOutcome(change.target.value as "SUCCESS" | "FAILED" | "CANCELLED"); setPaymentMessage(""); }}><option value="SUCCESS">Demo success</option><option value="FAILED">Demo failure</option><option value="CANCELLED">Cancel payment</option></select></label></div><small>No card number, CVV, UPI PIN or banking credentials are collected.</small></div>}
            {errorMessage && <p className="form-alert" role="alert">{errorMessage}</p>}
            {paymentMessage && <p className="form-alert" role="status">{paymentMessage}</p>}
            <button className="button button-amber button-full" type="submit" disabled={mutation.isPending || available < 1 || tickets > available || hasStarted}><Ticket size={16} /> {mutation.isPending ? "Processing demo payment…" : hasStarted ? "Event started" : event.isDemo ? "Pay in demo mode" : "Confirm booking"}</button>
          </form>
        )}
      </section>
    </div>
  );
}

function formatPrice(value: number) { return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value); }
