import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Send } from "lucide-react";
import { apiFetch, jsonBody } from "../../lib/api.js";

export function SubmitEventPage() {
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    name: "",
    description: "",
    category: "cultural",
    venueName: "",
    city: "Bengaluru",
    startsAt: "",
    endsAt: "",
    ticketPrice: "0",
    externalUrl: "",
    organizerName: "",
    submitterEmail: "",
  });

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch("/events/submit", {
        method: "POST",
        body: jsonBody({
          ...form,
          ticketPrice: Number(form.ticketPrice || 0),
          startsAt: new Date(form.startsAt).toISOString(),
          endsAt: new Date(form.endsAt).toISOString(),
        }),
      }),
    onSuccess: () => {
      setError("");
      setDone(true);
    },
    onError: (err: Error) => setError(err.message),
  });

  if (done) {
    return (
      <div className="empty-state">
        <span className="empty-icon"><CheckCircle2 size={24} /></span>
        <h2>Event submitted for moderation</h2>
        <p>An administrator will review your submission in Admin Studio before publishing it to TICKORA.</p>
      </div>
    );
  }

  return (
    <section className="panel" style={{ maxWidth: 680, margin: "0 auto" }}>
      <span className="eyebrow">Community submissions</span>
      <h1>Submit an event</h1>
      <p className="muted">Share an upcoming public Indian event. All submissions go through moderation before appearing live.</p>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <div className="form-grid two">
          <label className="form-field">Event title<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="form-field">Category
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              <option value="concert">Concert</option>
              <option value="theatre">Theatre</option>
              <option value="comedy">Comedy</option>
              <option value="conference">Conference</option>
              <option value="cultural">Cultural</option>
              <option value="exhibition">Exhibition</option>
              <option value="sports">Sports</option>
            </select>
          </label>
        </div>
        <label className="form-field">Description<textarea required rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
        <div className="form-grid two">
          <label className="form-field">Venue name<input required value={form.venueName} onChange={(e) => setForm({ ...form, venueName: e.target.value })} /></label>
          <label className="form-field">City<input required value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></label>
        </div>
        <div className="form-grid two">
          <label className="form-field">Starts at<input required type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></label>
          <label className="form-field">Ends at<input required type="datetime-local" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} /></label>
        </div>
        <div className="form-grid three">
          <label className="form-field">Ticket price (₹)<input type="number" min="0" value={form.ticketPrice} onChange={(e) => setForm({ ...form, ticketPrice: e.target.value })} /></label>
          <label className="form-field">Organizer<input required value={form.organizerName} onChange={(e) => setForm({ ...form, organizerName: e.target.value })} /></label>
          <label className="form-field">Your email<input required type="email" value={form.submitterEmail} onChange={(e) => setForm({ ...form, submitterEmail: e.target.value })} /></label>
        </div>
        <label className="form-field">Official event / ticket URL (optional)<input type="url" value={form.externalUrl} onChange={(e) => setForm({ ...form, externalUrl: e.target.value })} /></label>
        {error && <p className="form-alert" role="alert">{error}</p>}
        <button type="submit" className="button button-amber" disabled={mutation.isPending}>
          <Send size={15} /> {mutation.isPending ? "Submitting…" : "Submit for review"}
        </button>
      </form>
    </section>
  );
}
