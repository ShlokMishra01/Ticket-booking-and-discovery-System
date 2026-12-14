import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, Plus, RefreshCw, Trash2 } from "lucide-react";
import { apiFetch, jsonBody } from "../../lib/api.js";
import type { EventSourceItem } from "../../types/event.js";

export function EventSourcesPanel({ onNotify }: { onNotify: (message: string) => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [kind, setKind] = useState<EventSourceItem["kind"]>("HTML_JSONLD");
  const [url, setUrl] = useState("");
  const [defaultCity, setDefaultCity] = useState("Bengaluru");

  const sourcesQuery = useQuery({
    queryKey: ["admin", "sources"],
    queryFn: () => apiFetch<{ data: EventSourceItem[] }>("/admin/sources"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch("/admin/sources", {
        method: "POST",
        body: jsonBody({ name, slug, kind, url, defaultCity: defaultCity || undefined }),
      }),
    onSuccess: async () => {
      setName("");
      setSlug("");
      setUrl("");
      onNotify("Event discovery source registered.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "sources"] });
    },
    onError: (err: Error) => onNotify(err.message),
  });

  const syncMutation = useMutation({
    mutationFn: (id: string) => apiFetch<{ data: { imported: number; totalParsed: number } }>(`/admin/sources/${id}/sync`, { method: "POST" }),
    onSuccess: async (res) => {
      onNotify(`Synced ${res.data.imported} upcoming events (${res.data.totalParsed} parsed).`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "sources"] }),
        queryClient.invalidateQueries({ queryKey: ["events"] }),
        queryClient.invalidateQueries({ queryKey: ["admin", "analytics"] }),
      ]);
    },
    onError: (err: Error) => onNotify(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/admin/sources/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      onNotify("Event source removed.");
      await queryClient.invalidateQueries({ queryKey: ["admin", "sources"] });
    },
    onError: (err: Error) => onNotify(err.message),
  });

  return (
    <section className="panel" style={{ marginTop: 24 }}>
      <div className="panel-title-row">
        <div>
          <h2>External event discovery sources</h2>
          <p>Register public ICS, RSS, HTML JSON-LD, or JSON event feeds and sync real upcoming listings.</p>
        </div>
        <Globe size={19} color="#aa6b38" />
      </div>

      <form
        className="form-stack"
        style={{ marginBottom: 18 }}
        onSubmit={(e) => {
          e.preventDefault();
          createMutation.mutate();
        }}
      >
        <div className="form-grid three">
          <label className="form-field">
            Source name
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. City Arts Calendar" />
          </label>
          <label className="form-field">
            Slug
            <input required value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} placeholder="e.g. city-arts-ics" />
          </label>
          <label className="form-field">
            Feed format
            <select className="payment-select" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="HTML_JSONLD">HTML (Schema.org JSON-LD)</option>
              <option value="ICS">iCalendar (.ics)</option>
              <option value="RSS">RSS / Atom feed</option>
              <option value="API_JSON">JSON API</option>
              <option value="TICKETMASTER">Ticketmaster Discovery (env key)</option>
              <option value="WIKIDATA">Wikidata Festivals (SPARQL)</option>
            </select>
          </label>
        </div>
        <div className="form-grid two">
          <label className="form-field">
            Public URL
            <input required type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.org/events.ics" />
          </label>
          <label className="form-field">
            Default city
            <input value={defaultCity} onChange={(e) => setDefaultCity(e.target.value)} placeholder="Bengaluru" />
          </label>
        </div>
        <div>
          <button className="button button-primary" type="submit" disabled={createMutation.isPending}>
            <Plus size={15} /> {createMutation.isPending ? "Registering…" : "Register source"}
          </button>
        </div>
      </form>

      {sourcesQuery.isLoading && <p className="muted">Loading sources…</p>}
      {sourcesQuery.data?.data.length === 0 && <p className="muted">No external discovery sources registered yet.</p>}
      {sourcesQuery.data?.data.map((source) => (
        <article className="admin-event-row" key={source.id}>
          <div className="admin-event-copy">
            <h3>{source.name}</h3>
            <p>{source.kind} · {source.url}</p>
            <small>
              {source.lastSyncStatus ?? "Never synced"} · {source._count?.events ?? 0} indexed ·{" "}
              {source.consecutiveFailures ? `${source.consecutiveFailures} failures` : "Healthy"} ·{" "}
              {source.lastSyncedAt ? `Next run ~${new Date(new Date(source.lastSyncedAt).getTime() + 30 * 60_000).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}` : "Pending boot sync"}
            </small>
          </div>
          <div className="admin-row-actions">
            <button
              type="button"
              className="button button-quiet button-compact"
              disabled={syncMutation.isPending}
              onClick={() => syncMutation.mutate(source.id)}
            >
              <RefreshCw size={13} /> Sync now
            </button>
            <button
              type="button"
              className="icon-button danger-icon"
              aria-label={`Delete ${source.name}`}
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(source.id)}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
