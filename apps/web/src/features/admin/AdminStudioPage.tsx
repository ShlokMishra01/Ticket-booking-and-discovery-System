import { useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, type FieldPath, type FieldValues, type UseFormReturn } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, MapPin, Plus, Save, Trash2, X } from "lucide-react";
import { apiFetch, jsonBody } from "../../lib/api.js";
import type { AdminAnalytics, EventPage, EventSummary } from "../../types/event.js";
import { TicketCheckInPanel } from "./TicketCheckInPanel.js";
import { EventSourcesPanel } from "./EventSourcesPanel.js";

const createBaseSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(40).regex(/^[A-Z0-9][A-Z0-9_-]*$/),
  name: z.string().trim().min(1).max(180),
  description: z.string().trim().min(1).max(10000),
  category: z.string().trim().min(1).max(60),
  venueName: z.string().trim().min(1).max(180),
  venueAddress: z.string().trim().min(1).max(300),
  city: z.string().trim().min(1).max(100),
  country: z.string().trim().min(1).max(100),
  timezone: z.string().min(1).max(80),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  startsAt: z.string().min(1),
  endsAt: z.string().min(1),
  ticketPrice: z.coerce.number().min(0).multipleOf(0.01),
  totalSeats: z.coerce.number().int().min(0),
  venueLayoutType: z.enum(["GENERAL_ADMISSION", "CINEMA", "STADIUM", "CONCERT", "THEATRE", "AUDITORIUM"]).default("GENERAL_ADMISSION"),
  imageUrl: z.union([z.string().url(), z.literal("")]).optional(),
});
const createSchema = createBaseSchema.refine((event) => new Date(event.endsAt) > new Date(event.startsAt), { path: ["endsAt"], message: "End time must be after start time." });
type CreateValues = z.infer<typeof createSchema>;
type CreateFormValues = z.input<typeof createSchema>;
type EditValues = Pick<CreateValues, "code" | "name" | "description" | "category" | "venueName" | "venueAddress" | "city" | "country" | "timezone" | "latitude" | "longitude" | "startsAt" | "endsAt" | "ticketPrice" | "imageUrl">;
const editSchema = createBaseSchema.omit({ totalSeats: true }).refine((event) => new Date(event.endsAt) > new Date(event.startsAt), { path: ["endsAt"], message: "End time must be after start time." });
type EditFormValues = z.input<typeof editSchema>;

export function AdminStudioPage() {
  const queryClient = useQueryClient();
  const [editEvent, setEditEvent] = useState<EventSummary | null>(null);
  const [message, setMessage] = useState("");
  const createForm = useForm<CreateFormValues, unknown, CreateValues>({ resolver: zodResolver(createSchema), defaultValues: { category: "concert", timezone: "Asia/Kolkata", country: "India", totalSeats: 0, ticketPrice: 0, latitude: 0, longitude: 0, venueLayoutType: "GENERAL_ADMISSION" } });
  const eventsQuery = useQuery({ queryKey: ["events", "admin"], queryFn: () => apiFetch<EventPage>("/admin/events?limit=100") });
  const analyticsQuery = useQuery({ queryKey: ["admin", "analytics"], queryFn: () => apiFetch<{ data: AdminAnalytics }>("/admin/analytics") });
  const refresh = async () => Promise.all([queryClient.invalidateQueries({ queryKey: ["events"] }), eventsQuery.refetch()]);
  const createMutation = useMutation({
    mutationFn: (values: CreateValues) => apiFetch("/events", {
      method: "POST",
      body: jsonBody({ ...values, startsAt: new Date(values.startsAt).toISOString(), endsAt: new Date(values.endsAt).toISOString(), imageUrl: values.imageUrl || undefined }),
    }),
    onSuccess: async () => { createForm.reset(); setMessage("Event published."); await refresh(); },
    onError: (error: Error) => setMessage(error.message),
  });
  const addSeatsMutation = useMutation({
    mutationFn: ({ id, seats }: { id: string; seats: number }) => apiFetch(`/events/${id}/add-seats`, { method: "POST", body: jsonBody({ seats }) }),
    onSuccess: async () => { setMessage("Seats added."); await refresh(); },
    onError: (error: Error) => setMessage(error.message),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/events/${id}`, { method: "DELETE" }),
    onSuccess: async () => { setMessage("Event deleted."); await refresh(); },
    onError: (error: Error) => setMessage(error.message),
  });
  const updateMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: EditValues }) => apiFetch(`/events/${id}`, {
      method: "PUT", body: jsonBody({ ...values, startsAt: new Date(values.startsAt).toISOString(), endsAt: new Date(values.endsAt).toISOString(), imageUrl: values.imageUrl || undefined }),
    }),
    onSuccess: async () => { setEditEvent(null); setMessage("Event details updated."); await refresh(); },
    onError: (error: Error) => setMessage(error.message),
  });

  function onCreate(values: CreateValues) { setMessage(""); createMutation.mutate(values); }

  return (
    <>
      <section className="page-title"><span className="eyebrow">For event organizers</span><h1>Admin Studio</h1><p>Publish events, sync external discovery feeds, and manage seat availability &amp; check-ins.</p></section>
      {analyticsQuery.data?.data && (
        <section className="analytics-strip" aria-label="Organizer analytics">
          <div className="analytics-card"><span>Total events</span><strong>{analyticsQuery.data.data.events.total}</strong><small>{analyticsQuery.data.data.events.demo} demo · {analyticsQuery.data.data.events.external} external</small></div>
          <div className="analytics-card"><span>Confirmed bookings</span><strong>{analyticsQuery.data.data.bookings.confirmed}</strong><small>₹{Number(analyticsQuery.data.data.bookings.revenue).toLocaleString("en-IN")} demo volume</small></div>
          <div className="analytics-card"><span>Issued QR tickets</span><strong>{analyticsQuery.data.data.tickets.active + analyticsQuery.data.data.tickets.checkedIn}</strong><small>{analyticsQuery.data.data.tickets.checkedIn} checked in</small></div>
          <div className="analytics-card"><span>Live seat holds</span><strong>{analyticsQuery.data.data.inventory.activeHolds}</strong><small>{analyticsQuery.data.data.inventory.waitlistCount} on waitlist</small></div>
        </section>
      )}
      {message && <p className="success-note" role="status">{message}<button type="button" aria-label="Dismiss message" onClick={() => setMessage("")}><X size={14} /></button></p>}
      <div className="admin-layout">
        <section className="panel">
          <h2>Publish an event</h2><p>Events appear in discovery after they’re saved.</p>
          <form className="form-stack" onSubmit={createForm.handleSubmit(onCreate)} noValidate>
            <div className="form-grid two"><Field form={createForm} name="name" label="Event name" /><Field form={createForm} name="code" label="Unique event code" /></div>
            <div className="form-grid two"><Field form={createForm} name="category" label="Category" /><Field form={createForm} name="venueName" label="Venue name" /></div>
            <Field form={createForm} name="description" label="Description" multiline />
            <Field form={createForm} name="venueAddress" label="Venue address" />
            <div className="form-grid two"><Field form={createForm} name="city" label="City" /><Field form={createForm} name="country" label="Country" /></div>
            <div className="form-grid two"><Field form={createForm} name="startsAt" label="Starts at" type="datetime-local" /><Field form={createForm} name="endsAt" label="Ends at" type="datetime-local" /></div>
            <div className="form-grid three"><Field form={createForm} name="ticketPrice" label="Ticket price (₹)" type="number" /><Field form={createForm} name="totalSeats" label="Initial seats" type="number" /><Field form={createForm} name="timezone" label="IANA timezone" /></div>
            <div className="form-grid two"><Field form={createForm} name="latitude" label="Latitude" type="number" /><Field form={createForm} name="longitude" label="Longitude" type="number" /></div>
            <div className="form-grid two">
              <div className="form-field">
                <label htmlFor="field-venueLayoutType">Venue seating layout</label>
                <select id="field-venueLayoutType" className="payment-select" {...createForm.register("venueLayoutType")}>
                  <option value="GENERAL_ADMISSION">General admission</option>
                  <option value="CINEMA">Cinema</option>
                  <option value="STADIUM">Stadium</option>
                  <option value="CONCERT">Concert venue</option>
                  <option value="THEATRE">Theatre</option>
                  <option value="AUDITORIUM">Auditorium</option>
                </select>
              </div>
              <Field form={createForm} name="imageUrl" label="Event image URL (optional)" type="url" />
            </div>
            <button className="button button-amber" type="submit" disabled={createMutation.isPending}><Plus size={16} /> {createMutation.isPending ? "Publishing…" : "Publish event"}</button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-title-row"><div><h2>Published events</h2><p>Update details, add seats or remove an event.</p></div><CalendarDays size={19} color="#aa6b38" /></div>
          {eventsQuery.isLoading && <p className="muted">Loading events…</p>}
          {eventsQuery.isError && <p className="form-alert">Events couldn’t be loaded. {eventsQuery.error.message}</p>}
          {eventsQuery.data?.data.length === 0 && <p className="muted">There are no upcoming events to manage.</p>}
          {eventsQuery.data?.data.map((event) => <AdminEventRow key={event.id} event={event} onEdit={() => setEditEvent(event)} onAddSeats={(seats) => addSeatsMutation.mutate({ id: event.id, seats })} onDelete={() => { if (window.confirm(`Delete “${event.name}”? Events with bookings cannot be deleted.`)) deleteMutation.mutate(event.id); }} busy={addSeatsMutation.isPending || deleteMutation.isPending} />)}
        </section>
      </div>
      <TicketCheckInPanel />
      <EventSourcesPanel onNotify={setMessage} />
      {editEvent && <EditEventDialog event={editEvent} onClose={() => setEditEvent(null)} onSave={(values) => updateMutation.mutate({ id: editEvent.id, values })} saving={updateMutation.isPending} />}
    </>
  );
}

function AdminEventRow({ event, onEdit, onAddSeats, onDelete, busy }: { event: EventSummary; onEdit: () => void; onAddSeats: (seats: number) => void; onDelete: () => void; busy: boolean }) {
  const [seats, setSeats] = useState("");
  return <article className="admin-event-row">
    <div className="admin-event-copy"><h3>{event.name}</h3><p><MapPin size={12} /> {event.venueName} · {event.city} · {event.availableSeats}/{event.totalSeats} seats</p><small>{event.code}</small></div>
    <div className="admin-row-actions"><input className="seat-input" type="number" min="1" placeholder="Seats" aria-label={`Seats to add to ${event.name}`} value={seats} onChange={(e) => setSeats(e.target.value)} /><button type="button" className="button button-quiet button-compact" disabled={busy || !seats || Number(seats) < 1} onClick={() => { onAddSeats(Number(seats)); setSeats(""); }}>Add</button><button type="button" className="icon-button" aria-label={`Edit ${event.name}`} onClick={onEdit}><Save size={14} /></button><button type="button" className="icon-button danger-icon" aria-label={`Delete ${event.name}`} disabled={busy} onClick={onDelete}><Trash2 size={14} /></button></div>
  </article>;
}

function EditEventDialog({ event, onClose, onSave, saving }: { event: EventSummary; onClose: () => void; onSave: (values: EditValues) => void; saving: boolean }) {
  const form = useForm<EditFormValues, unknown, EditValues>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      code: event.code, name: event.name, description: event.description, category: event.category,
      venueName: event.venueName, venueAddress: event.venueAddress, city: event.city,
      country: event.country, timezone: event.timezone, latitude: event.latitude,
      longitude: event.longitude, startsAt: toLocalInput(event.startsAt), endsAt: toLocalInput(event.endsAt),
      ticketPrice: Number(event.ticketPrice), imageUrl: event.imageUrl ?? "",
    },
  });
  return <div className="modal-backdrop" role="presentation"><section className="modal-card edit-event-modal" role="dialog" aria-modal="true" aria-labelledby="edit-event-heading"><div className="modal-header"><div><span className="eyebrow">Event details</span><h2 id="edit-event-heading">Edit {event.name}</h2></div><button className="icon-button" type="button" aria-label="Close editor" onClick={onClose}><X size={17} /></button></div><form className="form-stack edit-event-form" onSubmit={form.handleSubmit(onSave)}>
    <div className="form-grid two"><Field form={form} name="code" label="Unique event code" /><Field form={form} name="name" label="Event name" /></div>
    <Field form={form} name="category" label="Category" />
    <Field form={form} name="description" label="Description" multiline />
    <div className="form-grid two"><Field form={form} name="venueName" label="Venue name" /><Field form={form} name="venueAddress" label="Venue address" /></div>
    <div className="form-grid two"><Field form={form} name="city" label="City" /><Field form={form} name="country" label="Country" /></div>
    <div className="form-grid two"><Field form={form} name="startsAt" label="Starts at" type="datetime-local" /><Field form={form} name="endsAt" label="Ends at" type="datetime-local" /></div>
    <div className="form-grid three"><Field form={form} name="ticketPrice" label="Ticket price" type="number" /><Field form={form} name="latitude" label="Latitude" type="number" /><Field form={form} name="longitude" label="Longitude" type="number" /></div>
    <div className="form-grid two"><Field form={form} name="timezone" label="IANA timezone" /><Field form={form} name="imageUrl" label="Image URL" type="url" /></div>
    <div className="modal-actions"><button className="button button-quiet" type="button" onClick={onClose}>Close</button><button className="button button-primary" type="submit" disabled={saving}><Save size={15} /> {saving ? "Saving…" : "Save changes"}</button></div>
  </form></section></div>;
}

function Field<T extends FieldValues, TContext, TOutput extends FieldValues | undefined>({ form, name, label, type = "text", multiline = false }: { form: UseFormReturn<T, TContext, TOutput>; name: FieldPath<T>; label: string; type?: string; multiline?: boolean }) {
  const error = form.getFieldState(name).error?.message;
  const registration = form.register(name, type === "number" ? { valueAsNumber: true } : undefined);
  return <div className="form-field"><label htmlFor={`field-${name}`}>{label}</label>{multiline ? <textarea id={`field-${name}`} rows={3} {...registration} /> : <input id={`field-${name}`} type={type} step={type === "number" ? "any" : undefined} {...registration} />}{error && <p className="field-error">{error}</p>}</div>;
}

function toLocalInput(value: string) {
  const date = new Date(value);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}T${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
