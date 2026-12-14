import { useMemo, useRef, useState } from "react";
import { Bot, CalendarDays, MapPin, Mic, Send, Sparkles, X } from "lucide-react";
import { Link } from "react-router-dom";

export type GuideCard = {
  id: string;
  code: string;
  name: string;
  category: string;
  city: string;
  venueName: string;
  startsAt: string;
  timezone: string;
  ticketPrice: string;
  priceKnown: boolean;
  isDemo: boolean;
  posterUrl?: string | null;
  externalUrl?: string | null;
  ticketUrl?: string | null;
  matchReasons?: string[];
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  provider?: string | null;
  cards?: GuideCard[];
};

export function TickoraGuideWidget({
  currentCity,
  onSelectEventCode,
}: {
  currentCity?: string;
  onSelectEventCode?: (code: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [stepLabel, setStepLabel] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Hi! I’m Tickora Guide. Ask me about upcoming events across India, weekend plans, budgets, or venues.",
    },
  ]);
  const sessionIdRef = useRef(`guide-${crypto.randomUUID()}`);

  const suggestedPrompts = useMemo(() => {
    const cityLabel = currentCity || "Bengaluru";
    return [
      `Tech meetups in ${cityLabel} this week`,
      "Free cultural events this weekend",
      "Demo theatre or comedy under ₹1000",
    ];
  }, [currentCity]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setInput("");
    setBusy(true);
    setStepLabel("Connecting to Tickora Guide…");

    const userMsg: ChatMessage = { id: crypto.randomUUID(), role: "user", text: trimmed };
    setMessages((prev) => [...prev, userMsg]);

    try {
      const res = await fetch("/api/guide/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: sessionIdRef.current,
          message: trimmed,
          cityHint: currentCity || undefined,
          stream: true,
        }),
      });

      if (!res.ok || !res.body) throw new Error("Guide unavailable");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let assistantText = "";
      let assistantProvider: string | null = null;
      let cards: GuideCard[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const chunk of parts) {
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          const payload = JSON.parse(line.slice(6)) as {
            type: string;
            label?: string;
            text?: string;
            provider?: string | null;
            cards?: GuideCard[];
          };
          if (payload.type === "step" && payload.label) setStepLabel(payload.label);
          if (payload.type === "answer" && payload.text) {
            assistantText = payload.text;
            assistantProvider = payload.provider ?? null;
          }
          if (payload.type === "cards" && Array.isArray(payload.cards)) {
            cards = payload.cards;
          }
        }
      }

      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: assistantText || "Here is what I found in TICKORA.",
          provider: assistantProvider,
          cards,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: "I couldn’t reach the discovery service right now. Please try again in a moment.",
        },
      ]);
    } finally {
      setBusy(false);
      setStepLabel("");
    }
  }

  function startVoice() {
    const SpeechRec = (window as unknown as { SpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void }; webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).SpeechRecognition
      ?? (window as unknown as { webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; start: () => void } }).webkitSpeechRecognition;
    if (!SpeechRec) return;
    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript;
      if (transcript) setInput(transcript);
    };
    rec.start();
  }

  const hasSpeech = typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

  return (
    <>
      <button
        type="button"
        className="guide-launcher"
        aria-label="Open Tickora Guide assistant"
        onClick={() => setOpen((v) => !v)}
      >
        <Sparkles size={18} /> <span>Tickora Guide</span>
      </button>

      {open && (
        <aside className="guide-drawer" aria-label="Tickora Guide chat assistant">
          <header className="guide-header">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="guide-avatar"><Bot size={16} /></span>
              <div>
                <strong>Tickora Guide</strong>
                <small>RAG Discovery · Grounded in PostgreSQL</small>
              </div>
            </div>
            <button type="button" className="icon-button" aria-label="Close Tickora Guide" onClick={() => setOpen(false)}>
              <X size={16} />
            </button>
          </header>

          <div className="guide-messages">
            {messages.map((m) => (
              <div key={m.id} className={`guide-msg guide-msg-${m.role}`}>
                <p>{m.text}</p>
                {m.provider && <small className="guide-provider">Composed via {m.provider}</small>}
                {m.cards && m.cards.length > 0 && (
                  <div className="guide-cards">
                    {m.cards.slice(0, 4).map((card) => (
                      <div key={card.id} className="guide-card">
                        <img src={`/api/media/poster/${card.id}?w=400`} alt="" loading="lazy" />
                        <div className="guide-card-copy">
                          <span className="eyebrow">{card.isDemo ? "DEMO" : "REAL"} · {card.category}</span>
                          <Link to={`/events/${encodeURIComponent(card.code)}`} onClick={() => setOpen(false)}>
                            {card.name}
                          </Link>
                          <small><MapPin size={11} /> {card.venueName} · {card.city}</small>
                          <small><CalendarDays size={11} /> {new Date(card.startsAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {card.priceKnown ? (Number(card.ticketPrice) === 0 ? "Free" : `₹${card.ticketPrice}`) : "Check provider"}</small>
                          {onSelectEventCode && (
                            <button
                              type="button"
                              className="button button-quiet button-compact"
                              onClick={() => onSelectEventCode(card.code)}
                            >
                              Show on map
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && stepLabel && <div className="guide-step-chip">{stepLabel}</div>}
          </div>

          <div className="guide-suggestions">
            {suggestedPrompts.map((p) => (
              <button key={p} type="button" className="chip" onClick={() => void sendMessage(p)}>
                {p}
              </button>
            ))}
          </div>

          <form
            className="guide-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about events, cities, budgets…"
              maxLength={400}
            />
            {hasSpeech && (
              <button type="button" className="icon-button" aria-label="Voice search" onClick={startVoice}>
                <Mic size={15} />
              </button>
            )}
            <button type="submit" className="button button-primary button-compact" disabled={busy || !input.trim()}>
              <Send size={14} />
            </button>
          </form>
        </aside>
      )}
    </>
  );
}
