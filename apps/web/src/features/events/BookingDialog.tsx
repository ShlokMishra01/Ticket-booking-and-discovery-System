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
  const now = useNow();
  const hasStarted = new Date(event.startsAt).getTime() <= now;
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const mutation = useMutation({
    mutationFn: () => apiFetch<{ data: { id: string } }>(`/events/${event.id}/book`, {
      method: "POST", body: jsonBody({ tickets }),
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["bookings"] });
      onClose();
      navigate("/my-tickets?booked=1");
    },
    onError: (error: Error) => setErrorMessage(error.message),
  });
  const total = Number(event.ticketPrice) * tickets;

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
            <div className="form-field"><label htmlFor="ticket-count">Number of tickets</label><div className="quantity-control"><button type="button" aria-label="Remove one ticket" disabled={tickets <= 1} onClick={() => setTickets((count) => count - 1)}><Minus size={14} /></button><output id="ticket-count" aria-live="polite">{tickets}</output><button type="button" aria-label="Add one ticket" disabled={tickets >= event.availableSeats} onClick={() => setTickets((count) => count + 1)}><Plus size={14} /></button></div><small className="muted">{event.availableSeats} seats currently available</small></div>
            <div className="modal-total"><span>Total · ₹{new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(event.ticketPrice))} each</span><strong>₹{new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(total)}</strong></div>
            {errorMessage && <p className="form-alert" role="alert">{errorMessage}</p>}
            <button className="button button-amber button-full" type="submit" disabled={mutation.isPending || event.availableSeats < 1 || tickets > event.availableSeats || hasStarted}><Ticket size={16} /> {mutation.isPending ? "Reserving…" : hasStarted ? "Event started" : "Confirm booking"}</button>
          </form>
        )}
      </section>
    </div>
  );
}
