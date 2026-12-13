import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { ExternalLink, Lock, Minus, Plus, Ticket, X } from "lucide-react";
import type { EventSummary, SeatItem, SeatMapResponse } from "../../types/event.js";
import { useAuth } from "../../state/auth-context.js";
import { apiFetch, jsonBody } from "../../lib/api.js";
import { useNow } from "../../hooks/useNow.js";
import { SeatMapSelector } from "../seatmap/SeatMapSelector.js";

export function BookingDialog({ event, onClose }: { event: EventSummary; onClose: () => void }) {
  const [tickets, setTickets] = useState(1);
  const [errorMessage, setErrorMessage] = useState("");
  const [paymentMessage, setPaymentMessage] = useState("");
  const [ticketTierId, setTicketTierId] = useState(event.ticketTiers?.[0]?.id ?? "");
  const [method, setMethod] = useState<"UPI" | "CARD">("UPI");
  const [outcome, setOutcome] = useState<"SUCCESS" | "FAILED" | "CANCELLED">("SUCCESS");
  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([]);
  const [holdExpiresAt, setHoldExpiresAt] = useState<string | null>(null);

  const now = useNow();
  const hasStarted = new Date(event.startsAt).getTime() <= now;
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const isExternal = event.sourceType === "EXTERNAL";
  const hasSeatMap = !isExternal && Boolean(event.venueLayoutType && event.venueLayoutType !== "GENERAL_ADMISSION");

  const seatMapQuery = useQuery({
    queryKey: ["seat-map", event.id],
    queryFn: () => apiFetch<{ data: SeatMapResponse }>(`/events/${event.id}/seat-map`),
    enabled: hasSeatMap && Boolean(session),
  });

  const seats = seatMapQuery.data?.data.seats ?? [];

  useEffect(() => {
    const holds = seatMapQuery.data?.data.myHolds;
    if (holds && holds.length > 0 && selectedSeatIds.length === 0) {
      setSelectedSeatIds(holds.map((h) => h.seatId));
      setHoldExpiresAt(holds[0]?.expiresAt ?? null);
    }
  }, [seatMapQuery.data, selectedSeatIds.length]);

  const selectedSeats = useMemo(() => {
    const map = new Map(seats.map((s) => [s.id, s]));
    return selectedSeatIds.map((id) => map.get(id)).filter((s): s is SeatItem => Boolean(s));
  }, [seats, selectedSeatIds]);

  const holdMutation = useMutation({
    mutationFn: (seatIds: string[]) =>
      apiFetch<{ data: { expiresAt: string; holds: Array<{ id: string; seatId: string }> } }>(`/events/${event.id}/holds`, {
        method: "POST",
        body: jsonBody({ seatIds }),
      }),
    onSuccess: async (res) => {
      setHoldExpiresAt(res.data.expiresAt);
      setErrorMessage("");
      await seatMapQuery.refetch();
    },
    onError: (error: Error) => setErrorMessage(error.message),
  });

  const releaseMutation = useMutation({
    mutationFn: () => apiFetch(`/events/${event.id}/holds`, { method: "DELETE" }),
    onSuccess: async () => {
      setSelectedSeatIds([]);
      setHoldExpiresAt(null);
      await seatMapQuery.refetch();
    },
  });

  const mutation = useMutation({
    mutationFn: async () => {
      const count = hasSeatMap ? selectedSeatIds.length : tickets;
      if (hasSeatMap && count < 1) {
        throw new Error("Select at least one seat on the venue map.");
      }
      if (hasSeatMap && !holdExpiresAt) {
        await holdMutation.mutateAsync(selectedSeatIds);
      }
      if (event.isDemo) {
        return apiFetch<{ data: { bookingId: string; bookingStatus: string; paymentStatus: string } }>("/bookings/demo-payments", {
          method: "POST",
          body: jsonBody({
            eventId: event.id,
            ticketTierId: !hasSeatMap ? (ticketTierId || undefined) : undefined,
            seatIds: hasSeatMap ? selectedSeatIds : undefined,
            tickets: count,
            method,
            outcome,
            idempotencyKey: crypto.randomUUID(),
          }),
        });
      }
      const result = await apiFetch<{ data: { id: string } }>(`/events/${event.id}/book`, {
        method: "POST",
        body: jsonBody({ tickets: count }),
      });
      return { data: { bookingId: result.data.id, bookingStatus: "CONFIRMED", paymentStatus: "CONFIRMED" } };
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["bookings"] });
      await queryClient.invalidateQueries({ queryKey: ["events"] });
      await queryClient.invalidateQueries({ queryKey: ["seat-map", event.id] });
      if (event.isDemo && result.data.bookingStatus !== "CONFIRMED") {
        setHoldExpiresAt(null);
        setSelectedSeatIds([]);
        setPaymentMessage(
          result.data.bookingStatus === "FAILED"
            ? "Demo payment failed. No tickets were reserved and any seat holds were released."
            : "Demo payment cancelled. No tickets were reserved and any seat holds were released.",
        );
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
  const total = hasSeatMap
    ? selectedSeats.reduce((sum, s) => sum + Number(s.price), 0)
    : unitPrice * tickets;

  function toggleSeat(seat: SeatItem) {
    setErrorMessage("");
    setPaymentMessage("");
    setSelectedSeatIds((current) => {
      if (current.includes(seat.id)) return current.filter((id) => id !== seat.id);
      if (current.length >= 10) {
        setErrorMessage("You can select up to 10 seats per booking.");
        return current;
      }
      return [...current, seat.id];
    });
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(eventClick) => { if (eventClick.target === eventClick.currentTarget) onClose(); }}>
      <section className={`modal-card ${hasSeatMap ? "modal-card-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby="booking-title">
        <div className="modal-header">
          <div>
            <span className="eyebrow">{isExternal ? "External source" : hasSeatMap ? `${event.venueLayoutType} seat selection` : "Reserve tickets"}</span>
            <h2 id="booking-title">{event.name}</h2>
            <p className="muted">{event.venueName} · {event.city}</p>
          </div>
          <button className="icon-button" type="button" aria-label="Close booking" onClick={onClose}><X size={17} /></button>
        </div>

        {isExternal ? (
          <div className="form-stack">
            <p className="muted">
              This event is indexed from an external public source ({event.organizerName}). TICKORA does not hold unauthorized seat inventory for external events.
            </p>
            {event.externalUrl ? (
              <a className="button button-amber button-full" href={event.externalUrl} target="_blank" rel="noreferrer noopener">
                <ExternalLink size={16} /> Continue to official source
              </a>
            ) : (
              <p className="form-alert">No external booking URL was provided by the source.</p>
            )}
          </div>
        ) : !session ? (
          <div className="form-stack">
            <p className="muted">Sign in to select seats, book tickets and keep them together in My Tickets.</p>
            <Link className="button button-primary button-full" to={`/login?next=${encodeURIComponent(`/events/${event.code}`)}`}>Sign in to continue</Link>
          </div>
        ) : (
          <form className="form-stack" onSubmit={(submitEvent) => { submitEvent.preventDefault(); mutation.mutate(); }}>
            {hasSeatMap ? (
              <>
                {seatMapQuery.isLoading && <p className="muted">Loading interactive seat map…</p>}
                {seatMapQuery.isError && <p className="form-alert">Could not load seat map.</p>}
                {seats.length > 0 && (
                  <SeatMapSelector
                    layoutType={event.venueLayoutType!}
                    seats={seats}
                    selectedSeatIds={selectedSeatIds}
                    onToggleSeat={toggleSeat}
                    holdExpiresAt={holdExpiresAt}
                  />
                )}
                <div className="seat-hold-actions">
                  <span className="muted">
                    {selectedSeats.length > 0
                      ? `Selected: ${selectedSeats.map((s) => s.label).join(", ")}`
                      : "Select 1–10 available seats on the map"}
                  </span>
                  <div className="seat-hold-buttons">
                    {selectedSeatIds.length > 0 && (
                      <button
                        type="button"
                        className="button button-quiet button-compact"
                        disabled={holdMutation.isPending}
                        onClick={() => holdMutation.mutate(selectedSeatIds)}
                      >
                        <Lock size={13} /> {holdExpiresAt ? "Refresh 10m hold" : "Hold seats (10m)"}
                      </button>
                    )}
                    {holdExpiresAt && (
                      <button
                        type="button"
                        className="button button-quiet button-compact"
                        disabled={releaseMutation.isPending}
                        onClick={() => releaseMutation.mutate()}
                      >
                        Release holds
                      </button>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <>
                {event.ticketTiers && event.ticketTiers.length > 0 && (
                  <div className="form-field">
                    <label htmlFor="ticket-tier">Ticket type</label>
                    <select
                      id="ticket-tier"
                      value={ticketTierId}
                      onChange={(change) => { setTicketTierId(change.target.value); setTickets(1); setPaymentMessage(""); }}
                      className="payment-select"
                    >
                      {event.ticketTiers.map((tier) => (
                        <option key={tier.id} value={tier.id} disabled={tier.availableSeats < 1}>
                          {tier.name} · {Number(tier.price) === 0 ? "Free" : `₹${formatPrice(Number(tier.price))}`} · {tier.availableSeats} left
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div className="form-field">
                  <label htmlFor="ticket-count">Number of tickets</label>
                  <div className="quantity-control">
                    <button type="button" aria-label="Remove one ticket" disabled={tickets <= 1} onClick={() => setTickets((count) => count - 1)}><Minus size={14} /></button>
                    <output id="ticket-count" aria-live="polite">{tickets}</output>
                    <button type="button" aria-label="Add one ticket" disabled={tickets >= available} onClick={() => setTickets((count) => count + 1)}><Plus size={14} /></button>
                  </div>
                  <small className="muted">{available} tickets currently available</small>
                </div>
              </>
            )}

            <div className="modal-total">
              <span>
                {hasSeatMap
                  ? `Selected · ${selectedSeats.length} ${selectedSeats.length === 1 ? "seat" : "seats"}`
                  : `Subtotal · ₹${formatPrice(unitPrice)} each`}
              </span>
              <strong>₹{formatPrice(total)}</strong>
            </div>

            {event.isDemo && (
              <div className="demo-payment-box">
                <strong>DEMO PAYMENT — NO REAL MONEY IS TRANSFERRED.</strong>
                <div className="form-grid two">
                  <label className="form-field">
                    Payment method
                    <select className="payment-select" value={method} onChange={(change) => setMethod(change.target.value as "UPI" | "CARD")}>
                      <option value="UPI">Demo UPI</option>
                      <option value="CARD">Demo card</option>
                    </select>
                  </label>
                  <label className="form-field">
                    Simulation
                    <select
                      className="payment-select"
                      value={outcome}
                      onChange={(change) => { setOutcome(change.target.value as "SUCCESS" | "FAILED" | "CANCELLED"); setPaymentMessage(""); }}
                    >
                      <option value="SUCCESS">Demo success</option>
                      <option value="FAILED">Demo failure</option>
                      <option value="CANCELLED">Cancel payment</option>
                    </select>
                  </label>
                </div>
                <small>No card number, CVV, UPI PIN or banking credentials are collected.</small>
              </div>
            )}

            {errorMessage && <p className="form-alert" role="alert">{errorMessage}</p>}
            {paymentMessage && <p className="form-alert" role="status">{paymentMessage}</p>}

            <button
              className="button button-amber button-full"
              type="submit"
              disabled={mutation.isPending || hasStarted || (hasSeatMap ? selectedSeatIds.length < 1 : available < 1 || tickets > available)}
            >
              <Ticket size={16} />{" "}
              {mutation.isPending
                ? "Processing…"
                : hasStarted
                  ? "Event started"
                  : event.isDemo
                    ? "Pay in demo mode"
                    : "Confirm booking"}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}

function formatPrice(value: number) { return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(value); }
