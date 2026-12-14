import { AnimatePresence, motion } from "framer-motion";
import { CalendarDays, ExternalLink, Globe, MapPin, Send, Sparkles, Ticket, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiFetch } from "../../lib/api.js";
import type { GuideCard } from "./TickoraGuideWidget.js";

type ProviderChoice = "auto" | "groq" | "gemini";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  provider?: string | null;
  cards?: GuideCard[];
};

type SourcePreviewData = {
  url: string | null;
  title: string;
  siteName: string;
  description: string;
  image?: string | null;
  paragraphs: string[];
  iframeAllowed: boolean;
  fetchedLive: boolean;
};

const SUGGESTED_PROMPTS = [
  "Best tech or AI meetups in Bengaluru",
  "Plan a weekend itinerary in Bengaluru",
  "Music concerts and cultural events in Mumbai",
  "Free or budget-friendly events this week",
  "Demo events where I can book QR tickets",
];

export function FindFunPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Ask me anything about live events across India. Choose Groq for instant search & chat, Gemini for weekend itineraries, or Auto to let TICKORA route between them. Click any event card to inspect its details and source right here inside the site.",
      provider: "auto",
    },
  ]);
  const [input, setInput] = useState("");
  const [cityHint, setCityHint] = useState("");
  const [provider, setProvider] = useState<ProviderChoice>("auto");
  const [loading, setLoading] = useState(false);
  const [stepLabel, setStepLabel] = useState("");
  const [selectedEvent, setSelectedEvent] = useState<GuideCard | null>(null);
  const [inspectorTab, setInspectorTab] = useState<"details" | "source">("details");
  const [sourcePreview, setSourcePreview] = useState<SourcePreviewData | null>(null);
  const [loadingSource, setLoadingSource] = useState(false);
  const sessionIdRef = useRef(`fun-${Math.random().toString(36).slice(2, 10)}`);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  async function sendMessage(text: string) {
    const clean = text.trim();
    if (!clean || loading) return;
    setInput("");
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: clean }]);
    setLoading(true);
    setStepLabel(provider === "gemini" ? "Routing to Gemini…" : provider === "groq" ? "Routing to Groq…" : "Searching catalog & routing AI…");

    try {
      const res = await fetch("/api/guide/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: sessionIdRef.current,
          message: clean,
          cityHint: cityHint || undefined,
          preferredProvider: provider,
          stream: true,
        }),
      });

      const reader = res.body?.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let answerText = "";
      let answerProvider: string | null = null;
      let cards: GuideCard[] = [];

      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";
          for (const part of parts) {
            const line = part.split("\n").find((l) => l.startsWith("data: "));
            if (!line) continue;
            try {
              const evt = JSON.parse(line.slice(6));
              if (evt.type === "step") setStepLabel(evt.label);
              if (evt.type === "answer") {
                answerText = evt.text;
                answerProvider = evt.provider ?? null;
              }
              if (evt.type === "cards") {
                cards = [...(evt.cards ?? []), ...(evt.alternatives ?? [])];
                const firstCard = cards[0];
                if (!selectedEvent && firstCard) {
                  openInSite(firstCard, "details");
                }
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: answerText || "Here is what I found in the TICKORA catalog.",
          provider: answerProvider,
          cards,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: `e-${Date.now()}`, role: "assistant", text: "Could not reach the AI concierge right now. Please try again." },
      ]);
    } finally {
      setLoading(false);
      setStepLabel("");
    }
  }

  async function openInSite(card: GuideCard, tab: "details" | "source") {
    setSelectedEvent(card);
    setInspectorTab(tab);
    setSourcePreview(null);
    if (!card.code) return;
    setLoadingSource(true);
    try {
      const res = await apiFetch<{ data: SourcePreviewData }>(`/events/${encodeURIComponent(card.code)}/source-preview`);
      setSourcePreview(res.data);
    } catch {
      setSourcePreview(null);
    } finally {
      setLoadingSource(false);
    }
  }

  return (
    <motion.div
      className="find-fun-page"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
    >
      <div className="find-fun-header">
        <div>
          <span className="eyebrow"><Sparkles size={13} /> Powered by Groq &amp; Gemini</span>
          <h1>Find Your Next Fun</h1>
          <p className="muted">Chat naturally to discover real Indian events, plan itineraries, and inspect official sources right inside TICKORA.</p>
        </div>
        <div className="find-fun-controls">
          <div className="ai-provider-pills" role="group" aria-label="AI Engine">
            <button type="button" className={provider === "auto" ? "active" : ""} onClick={() => setProvider("auto")}>Auto (Groq + Gemini)</button>
            <button type="button" className={provider === "groq" ? "active" : ""} onClick={() => setProvider("groq")}>Groq · Fast</button>
            <button type="button" className={provider === "gemini" ? "active" : ""} onClick={() => setProvider("gemini")}>Gemini · Plan</button>
          </div>
          <select className="fun-city-select" value={cityHint} onChange={(e) => setCityHint(e.target.value)} aria-label="City preference">
            <option value="">All India</option>
            <option value="Bengaluru">Bengaluru</option>
            <option value="Mumbai">Mumbai</option>
            <option value="Delhi">Delhi NCR</option>
            <option value="Hyderabad">Hyderabad</option>
            <option value="Pune">Pune</option>
            <option value="Chennai">Chennai</option>
            <option value="Kolkata">Kolkata</option>
          </select>
        </div>
      </div>

      <div className={`find-fun-workspace ${selectedEvent ? "with-inspector" : ""}`}>
        <section className="find-fun-chat-panel" aria-label="AI Event Concierge">
          <div className="fun-prompt-chips">
            {SUGGESTED_PROMPTS.map((q) => (
              <button key={q} type="button" className="fun-prompt-chip" onClick={() => sendMessage(q)} disabled={loading}>
                {q}
              </button>
            ))}
          </div>

          <div className="fun-messages" ref={scrollRef}>
            <AnimatePresence initial={false}>
              {messages.map((m) => (
                <motion.div
                  key={m.id}
                  className={`fun-msg ${m.role}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                >
                  <div className="fun-msg-bubble">
                    {m.role === "assistant" && m.provider && (
                      <span className="fun-provider-tag">AI · {m.provider.toUpperCase()}</span>
                    )}
                    <p className="fun-msg-text">{m.text}</p>
                  </div>
                  {m.cards && m.cards.length > 0 && (
                    <div className="fun-cards-grid">
                      {m.cards.map((c) => (
                        <motion.article
                          key={c.id}
                          className={`fun-event-card ${selectedEvent?.id === c.id ? "selected" : ""}`}
                          whileHover={{ y: -2 }}
                          transition={{ duration: 0.15 }}
                        >
                          <img
                            src={`/api/media/poster/${c.id}?w=400`}
                            alt={c.name}
                            onError={(e) => { if (c.posterUrl) (e.currentTarget as HTMLImageElement).src = c.posterUrl; }}
                          />
                          <div className="fun-event-card-body">
                            <span className={`source-badge ${c.isDemo ? "demo" : "real"}`}>
                              {c.isDemo ? "DEMO" : "REAL"} · {c.category}
                            </span>
                            <h3>{c.name}</h3>
                            <p className="muted"><MapPin size={12} /> {c.venueName}, {c.city}</p>
                            <p className="muted"><CalendarDays size={12} /> {new Date(c.startsAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p>
                            <div className="fun-card-actions">
                              <button type="button" className="button button-primary button-compact" onClick={() => openInSite(c, "details")}>
                                View Details
                              </button>
                              <button type="button" className="button button-quiet button-compact" onClick={() => openInSite(c, "source")}>
                                <Globe size={12} /> Open Source In-Site
                              </button>
                            </div>
                          </div>
                        </motion.article>
                      ))}
                    </div>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>
            {loading && (
              <div className="fun-loading-chip">
                <Sparkles size={14} className="spin-slow" /> {stepLabel || "Thinking…"}
              </div>
            )}
          </div>

          <form
            className="fun-input-bar"
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
          >
            <input
              type="text"
              placeholder="Ask Groq & Gemini: e.g. 'Tech events in Bengaluru this Saturday' or 'Plan a Sunday evening in Mumbai'"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
            />
            <button type="submit" className="button button-amber" disabled={loading || !input.trim()}>
              <Send size={15} /> Ask AI
            </button>
          </form>
        </section>

        <AnimatePresence>
          {selectedEvent && (
            <motion.aside
              className="fun-inspector-panel"
              initial={{ opacity: 0, x: 24 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 24 }}
              transition={{ duration: 0.22 }}
              aria-label="In-site Event and Source Viewer"
            >
              <div className="fun-inspector-top">
                <div className="fun-inspector-tabs">
                  <button
                    type="button"
                    className={inspectorTab === "details" ? "active" : ""}
                    onClick={() => setInspectorTab("details")}
                  >
                    Event Details
                  </button>
                  <button
                    type="button"
                    className={inspectorTab === "source" ? "active" : ""}
                    onClick={() => setInspectorTab("source")}
                  >
                    <Globe size={13} /> Source Inside Site
                  </button>
                </div>
                <button type="button" className="icon-button" aria-label="Close panel" onClick={() => setSelectedEvent(null)}>
                  <X size={16} />
                </button>
              </div>

              {inspectorTab === "details" ? (
                <div className="fun-inspector-body">
                  <img
                    className="fun-inspector-poster"
                    src={`/api/media/poster/${selectedEvent.id}?w=800`}
                    alt={selectedEvent.name}
                    onError={(e) => { if (selectedEvent.posterUrl) (e.currentTarget as HTMLImageElement).src = selectedEvent.posterUrl; }}
                  />
                  <span className={`source-badge ${selectedEvent.isDemo ? "demo" : "real"}`}>
                    {selectedEvent.isDemo ? "TICKORA DEMO" : "VERIFIED EXTERNAL"} · {selectedEvent.category}
                  </span>
                  <h2>{selectedEvent.name}</h2>
                  <p className="muted"><MapPin size={13} /> {selectedEvent.venueName}, {selectedEvent.city}</p>
                  <p className="muted"><CalendarDays size={13} /> {new Date(selectedEvent.startsAt).toLocaleString("en-IN", { dateStyle: "full", timeStyle: "short" })}</p>
                  <p className="fun-price-line">
                    <Ticket size={14} />{" "}
                    {selectedEvent.priceKnown
                      ? (Number(selectedEvent.ticketPrice) === 0 ? "Free entry" : `₹${selectedEvent.ticketPrice}`)
                      : "Check official provider for pricing"}
                  </p>
                  {sourcePreview?.description && <p className="fun-inspector-desc">{sourcePreview.description}</p>}
                  <div className="fun-inspector-actions">
                    <Link className="button button-primary" to={`/events/${selectedEvent.code}`}>
                      {selectedEvent.isDemo ? "Select Seats & Book Demo" : "Open Full Event & Seat Preview"}
                    </Link>
                    {(selectedEvent.ticketUrl || selectedEvent.externalUrl) && (
                      <button type="button" className="button button-amber" onClick={() => setInspectorTab("source")}>
                        <Globe size={14} /> Read Source Inside Site
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="fun-inspector-body">
                  {loadingSource ? (
                    <div className="empty-state">Loading source inside TICKORA…</div>
                  ) : sourcePreview ? (
                    <div className="fun-source-reader">
                      <div className="fun-source-bar">
                        <span className="muted">{sourcePreview.siteName}</span>
                        {sourcePreview.url && (
                          <a href={sourcePreview.url} target="_blank" rel="noopener noreferrer" className="button button-quiet button-compact">
                            Open Original Tab <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                      {sourcePreview.iframeAllowed && sourcePreview.url ? (
                        <iframe
                          title={sourcePreview.title}
                          src={sourcePreview.url}
                          className="fun-source-iframe"
                          sandbox="allow-scripts allow-same-origin allow-popups"
                        />
                      ) : (
                        <div className="fun-source-article">
                          <h3>{sourcePreview.title}</h3>
                          {sourcePreview.image && <img src={sourcePreview.image} alt={sourcePreview.title} className="fun-source-img" />}
                          {sourcePreview.paragraphs.map((p, idx) => (
                            <p key={idx}>{p}</p>
                          ))}
                          {sourcePreview.url && (
                            <p className="fun-source-note">
                              Displayed inside TICKORA’s clean source reader.{" "}
                              <a href={sourcePreview.url} target="_blank" rel="noopener noreferrer">Visit official page <ExternalLink size={12} /></a>
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="empty-state">No external source preview available for this event.</div>
                  )}
                </div>
              )}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
