import { AnimatePresence, motion } from "framer-motion";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowUpRight,
  Bookmark,
  CalendarDays,
  Compass,
  GitCompare,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Ticket,
  X,
} from "lucide-react";
import { apiFetch, jsonBody } from "../../lib/api.js";
import type { EventPage, EventSummary } from "../../types/event.js";
import { EventCard } from "./EventCard.js";
import { BookingDialog } from "./BookingDialog.js";
import { useNow } from "../../hooks/useNow.js";
import { useAuth } from "../../state/auth-context.js";

const MapView = lazy(() => import("../map/MapView.js").then((module) => ({ default: module.MapView })));

type Bounds = { west: number; south: number; east: number; north: number };
type ViewMode = "both" | "map" | "list";

const FEATURED_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
  "Kolkata",
  "Jaipur",
  "Ahmedabad",
  "Kochi",
  "Chandigarh",
  "Lucknow",
  "Indore",
];

const QUICK_CATEGORIES = [
  { label: "All", value: "" },
  { label: "Concert", value: "concert" },
  { label: "Theatre", value: "theatre" },
  { label: "Comedy", value: "comedy" },
  { label: "Conference", value: "conference" },
  { label: "Cultural", value: "cultural" },
  { label: "Exhibition", value: "exhibition" },
  { label: "Film", value: "film" },
  { label: "Sports", value: "sports" },
  { label: "Festival", value: "festival" },
];

export function DiscoverPage() {
  const now = useNow();
  const queryClient = useQueryClient();
  const { cityName: routeCity, categoryName: routeCategory } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const isWeekend = searchParams.get("weekend") === "1";
  const [query, setQuery] = useState("");
  const [venue, setVenue] = useState("");
  const [city, setCity] = useState(routeCity ?? "");
  const [category, setCategory] = useState(routeCategory ?? "");
  const [liveToast, setLiveToast] = useState("");
  const [sourceType, setSourceType] = useState<"" | "DEMO" | "EXTERNAL" | "INTERNAL">("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [selected, setSelected] = useState<EventSummary | null>(null);
  const [hoveredCode, setHoveredCode] = useState<string | undefined>(undefined);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [lang, setLang] = useState<"en" | "hi">("en");
  const [bookingEvent, setBookingEvent] = useState<EventSummary | null>(null);
  const [focus, setFocus] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationMessage, setLocationMessage] = useState("");
  const [finderOpen, setFinderOpen] = useState(false);
  const [finderPrompt, setFinderPrompt] = useState("");
  const [finderMessage, setFinderMessage] = useState("");
  const [smartContext, setSmartContext] = useState<Record<string, unknown> | undefined>(undefined);
  const [smartResults, setSmartResults] = useState<EventSummary[] | null>(null);
  const [smartAlternatives, setSmartAlternatives] = useState<EventSummary[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("tickora-saved") || "[]") as string[];
    } catch {
      return [];
    }
  });
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  const [compareList, setCompareList] = useState<EventSummary[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [view, setView] = useState<ViewMode>(location.pathname === "/map" ? "map" : "both");
  const { session } = useAuth();
  const debounced = useDebounced({ query, venue, city, category, sourceType, minPrice, maxPrice, from, to }, 250);
  const weekend = useMemo(() => (isWeekend && !from && !to ? nextWeekendRange() : null), [isWeekend, from, to]);

  const requestParams = useMemo(() => {
    const params = new URLSearchParams({ limit: "60" });
    if (debounced.query.trim()) params.set("q", debounced.query.trim());
    if (debounced.venue.trim()) params.set("venue", debounced.venue.trim());
    if (debounced.city.trim()) params.set("city", debounced.city.trim());
    if (debounced.category) params.set("category", debounced.category);
    if (debounced.sourceType) params.set("sourceType", debounced.sourceType);
    if (debounced.minPrice) params.set("minPrice", debounced.minPrice);
    if (debounced.maxPrice) params.set("maxPrice", debounced.maxPrice);
    if (debounced.from) params.set("from", new Date(`${debounced.from}T00:00:00`).toISOString());
    if (debounced.to) params.set("to", new Date(`${debounced.to}T23:59:59`).toISOString());
    if (weekend) {
      params.set("from", weekend.from);
      params.set("to", weekend.to);
    }
    if (bounds && view !== "list") {
      params.set("west", String(bounds.west));
      params.set("south", String(bounds.south));
      params.set("east", String(bounds.east));
      params.set("north", String(bounds.north));
    }
    return params;
  }, [debounced, bounds, weekend, view]);

  const eventsQuery = useInfiniteQuery({
    queryKey: ["events", requestParams.toString()],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams(requestParams);
      params.set("page", String(pageParam));
      return apiFetch<EventPage>(`/events?${params.toString()}`);
    },
    getNextPageParam: (lastPage) =>
      lastPage.pagination.page * lastPage.pagination.limit < lastPage.pagination.total
        ? lastPage.pagination.page + 1
        : undefined,
  });

  const featuredExternalQuery = useQuery({
    queryKey: ["events", "featured-external"],
    queryFn: () => apiFetch<EventPage>("/events?sourceType=EXTERNAL&limit=8"),
    staleTime: 60_000,
  });

  const statsQuery = useQuery({
    queryKey: ["events", "stats"],
    queryFn: () => apiFetch<{ data: { totalUpcoming: number; externalUpcoming: number; demoUpcoming: number; cities: Array<{ city: string; count: number }> } }>("/events/stats"),
    staleTime: 60_000,
  });

  useEffect(() => {
    if (routeCity) setCity(routeCity);
  }, [routeCity]);

  useEffect(() => {
    if (routeCategory) setCategory(routeCategory);
  }, [routeCategory]);

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource("/api/events/stream");
    es.addEventListener("new_events", (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { count: number };
        setLiveToast(`${data.count} new upcoming events just added`);
        void queryClient.invalidateQueries({ queryKey: ["events"] });
      } catch {}
    });
    return () => es.close();
  }, [queryClient]);

  const baseEvents = eventsQuery.data?.pages.flatMap((page) => page.data) ?? [];
  const events = useMemo(() => {
    const list = smartResults ?? baseEvents;
    return showSavedOnly ? list.filter((e) => savedIds.includes(e.id)) : list;
  }, [smartResults, baseEvents, showSavedOnly, savedIds]);
  const resultTotal = smartResults
    ? smartResults.length
    : (eventsQuery.data?.pages[0]?.pagination.total ?? statsQuery.data?.data.totalUpcoming ?? 0);
  const featuredExternal = useMemo(() => {
    const items = featuredExternalQuery.data?.data ?? [];
    // Prioritize events with images for the hero spotlight strip
    return [...items].sort((a, b) => Number(Boolean(b.imageUrl)) - Number(Boolean(a.imageUrl))).slice(0, 4);
  }, [featuredExternalQuery.data]);

  useEffect(() => {
    setView(location.pathname === "/map" ? "map" : "both");
  }, [location.pathname]);

  useEffect(() => {
    setSelected(null);
  }, [requestParams]);

  function onBoundsChange(next: Bounds) {
    setBounds((current) => (sameBounds(current, next) ? current : next));
  }

  function selectCity(nextCity: string) {
    setCity(nextCity);
    if (!nextCity) {
      setFocus({ latitude: 22.594, longitude: 78.963 });
      return;
    }
    const point = cityCoordinates[nextCity.toLowerCase()];
    if (point) setFocus(point);
  }

  function applyTodayFilter() {
    const today = localDate(new Date());
    setFrom(today);
    setTo(today);
    setSearchParams({});
  }

  function clearAllFilters() {
    setQuery("");
    setVenue("");
    setCity("");
    setCategory("");
    setSourceType("");
    setMinPrice("");
    setMaxPrice("");
    setFrom("");
    setTo("");
    setSmartResults(null);
    setSmartAlternatives([]);
    setSmartContext(undefined);
    setFinderMessage("");
    setShowSavedOnly(false);
    setSearchParams({});
    setFocus({ latitude: 22.594, longitude: 78.963 });
  }

  function toggleSave(ev: EventSummary) {
    setSavedIds((prev) => {
      const exists = prev.includes(ev.id);
      const next = exists ? prev.filter((id) => id !== ev.id) : [...prev, ev.id];
      try { localStorage.setItem("tickora-saved", JSON.stringify(next)); } catch {}
      if (session) {
        void apiFetch(`/events/${ev.id}/save`, { method: exists ? "DELETE" : "POST" }).catch(() => {});
      }
      return next;
    });
  }

  function toggleCompare(ev: EventSummary) {
    setCompareList((prev) => {
      if (prev.some((item) => item.id === ev.id)) return prev.filter((item) => item.id !== ev.id);
      if (prev.length >= 3) return [...prev.slice(1), ev];
      return [...prev, ev];
    });
  }

  function chooseLocation() {
    if (!navigator.geolocation) {
      setLocationMessage("This browser does not support location sharing. Search for a city instead.");
      return;
    }
    setLocationMessage("Your browser will ask before sharing your location.");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        setFocus(point);
        setLocationMessage("Map moved to your selected location.");
      },
      (error) =>
        setLocationMessage(
          error.code === error.PERMISSION_DENIED
            ? "Location access was declined. You can still search by city."
            : "Location could not be found. Search by city instead.",
        ),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  }

  const smartMutation = useMutation({
    mutationFn: (promptText: string) =>
      apiFetch<{
        data: {
          interpretedContext: Record<string, unknown>;
          totalMatches: number;
          results: EventSummary[];
          alternatives: EventSummary[];
        };
      }>("/events/discover", {
        method: "POST",
        body: jsonBody({ query: promptText, previousContext: smartContext, limit: 18 }),
      }),
    onSuccess: (res) => {
      const ctx = res.data.interpretedContext;
      setSmartContext(ctx);
      setSmartResults(res.data.results);
      setSmartAlternatives(res.data.alternatives);
      if (typeof ctx.city === "string") {
        setCity(ctx.city);
        const point = cityCoordinates[ctx.city.toLowerCase()];
        if (point) setFocus(point);
      }
      const parts = [
        typeof ctx.city === "string" ? `in ${ctx.city}` : null,
        Array.isArray(ctx.categories) && ctx.categories.length ? `for ${(ctx.categories as string[]).join(", ")}` : null,
        typeof ctx.dateLabel === "string" ? ctx.dateLabel : null,
        typeof ctx.maxPrice === "number" ? (ctx.maxPrice === 0 ? "free entry" : `under ₹${ctx.maxPrice}`) : null,
        typeof ctx.groupSize === "number" ? `for ${ctx.groupSize} people` : null,
      ].filter(Boolean);
      setFinderMessage(
        parts.length > 0
          ? `Found ${res.data.totalMatches} ranked events ${parts.join(" · ")}. Refine with another follow-up or reset.`
          : `Found ${res.data.totalMatches} ranked events matching your query. Try adding a city, date, or budget to narrow it down.`,
      );
      setFinderPrompt("");
    },
    onError: (err: Error) => setFinderMessage(err.message),
  });

  function findEvents(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = finderPrompt.trim();
    if (!prompt) return;
    smartMutation.mutate(prompt);
  }

  return (
    <>
      {liveToast && (
        <div className="live-toast" role="status">
          <span>{liveToast}</span>
          <button type="button" className="icon-button" aria-label="Dismiss notification" onClick={() => setLiveToast("")}><X size={13} /></button>
        </div>
      )}

      <section className="discovery-hero" aria-label="TICKORA event discovery">
        {featuredExternal.length > 0 && (
          <div className="hero-poster-collage" aria-hidden="true">
            {featuredExternal.slice(0, 4).map((ev) => (
              <img key={ev.id} src={`/api/media/poster/${encodeURIComponent(ev.id)}?w=400`} alt="" loading="lazy" />
            ))}
          </div>
        )}
        <div className="discovery-hero-copy">
          <div className="hero-badge-row">
            <span className="eyebrow">{lang === "hi" ? "भारत भर में लाइव" : "Live across India"}</span>
            <span className="hero-stat-pill">
              <Compass size={12} />{" "}
              {eventsQuery.isSuccess ? `${resultTotal} upcoming ${resultTotal === 1 ? "event" : "events"}` : "Upcoming events"}
            </span>
            <button
              type="button"
              className="hero-stat-pill"
              aria-label="Toggle English or Hindi labels"
              onClick={() => setLang((l) => (l === "en" ? "hi" : "en"))}
            >
              {lang === "en" ? "EN / हिं" : "हिं / EN"}
            </button>
          </div>
          <h1>{isWeekend ? (lang === "hi" ? "आपका सप्ताहांत, मैप पर।" : "Your weekend, mapped.") : (lang === "hi" ? "अपनी अगली कहानी खोजें।" : "Find your next story.")}</h1>
          <p>
            Discover real upcoming talks, concerts, theatre, and tech meetups across 13 Indian cities—or test interactive
            seat selection and QR ticketing on labeled demo venues.
          </p>
          <div className="hero-quick-tabs" role="group" aria-label="Quick discovery views">
            <button type="button" className={`hero-tab ${!sourceType && !isWeekend && !from ? "active" : ""}`} onClick={clearAllFilters}>
              {lang === "hi" ? "सभी आगामी" : "All upcoming"}
            </button>
            <button type="button" className={`hero-tab ${from && from === to ? "active" : ""}`} onClick={applyTodayFilter}>
              {lang === "hi" ? "आज" : "Today"}
            </button>
            <button type="button" className={`hero-tab ${isWeekend ? "active" : ""}`} onClick={() => { setFrom(""); setTo(""); setSearchParams({ weekend: "1" }); }}>
              {lang === "hi" ? "इस सप्ताहांत" : "This weekend"}
            </button>
            <button type="button" className={`hero-tab ${sourceType === "EXTERNAL" ? "active" : ""}`} onClick={() => setSourceType(sourceType === "EXTERNAL" ? "" : "EXTERNAL")}>
              Real external feeds
            </button>
            <button type="button" className={`hero-tab ${sourceType === "DEMO" ? "active" : ""}`} onClick={() => setSourceType(sourceType === "DEMO" ? "" : "DEMO")}>
              Demo seat-mapped
            </button>
            <button type="button" className={`hero-tab ${showSavedOnly ? "active" : ""}`} onClick={() => setShowSavedOnly(!showSavedOnly)}>
              <Bookmark size={12} style={{ verticalAlign: "-1px" }} /> Saved ({savedIds.length})
            </button>
          </div>
        </div>
        <div className="discovery-hero-actions">
          <Link className="button find-fun-hero-btn" to="/find-fun"><Sparkles size={16} /> Find Your Next Fun</Link>
          <Link className="button button-amber" to="/map"><MapIcon size={16} /> Explore full map</Link>
          <button className="button button-light" type="button" aria-expanded={finderOpen} onClick={() => setFinderOpen(!finderOpen)}>
            <Sparkles size={16} /> Quick Finder
          </button>
        </div>
      </section>

      {locationMessage && (
        <p className="finder-response" role="status" style={{ marginBottom: 12 }}>
          {locationMessage}
        </p>
      )}

      {finderOpen && (
        <section className="finder-panel" aria-label="Event finder">
          <div className="finder-heading">
            <span className="finder-icon"><Sparkles size={17} /></span>
            <div>
              <strong>Let’s find your kind of outing</strong>
              <p>Try “Bengaluru conference this weekend” or “Pune comedy under ₹1500”.</p>
            </div>
          </div>
          <form className="finder-form" onSubmit={findEvents}>
            <label className="sr-only" htmlFor="finder-prompt">Describe the event you want</label>
            <input
              id="finder-prompt"
              value={finderPrompt}
              onChange={(event) => setFinderPrompt(event.target.value)}
              placeholder="City, vibe, date, budget…"
            />
            <button className="button button-primary" type="submit" disabled={smartMutation.isPending}>
              <Send size={15} /> {smartMutation.isPending ? "Searching…" : "Find events"}
            </button>
            {smartResults && (
              <button
                type="button"
                className="button button-quiet"
                onClick={() => { setSmartResults(null); setSmartAlternatives([]); setSmartContext(undefined); setFinderMessage(""); }}
              >
                Reset
              </button>
            )}
          </form>
          {finderMessage && (
            <p className="finder-response" role="status">
              {finderMessage} {events.length > 0 && <strong>{events.length} shown in the current results.</strong>}
            </p>
          )}
        </section>
      )}

      <section className="city-strip" aria-label="Browse by Indian city">
        <button type="button" className={`city-pill ${city === "" ? "active" : ""}`} onClick={() => selectCity("")}>
          All India
        </button>
        {FEATURED_CITIES.map((cityName) => (
          <button
            key={cityName}
            type="button"
            className={`city-pill ${city.toLowerCase() === cityName.toLowerCase() ? "active" : ""}`}
            onClick={() => selectCity(city.toLowerCase() === cityName.toLowerCase() ? "" : cityName)}
          >
            <MapPin size={12} /> {cityName}
          </button>
        ))}
      </section>

      <section className="category-strip" aria-label="Browse by category">
        {QUICK_CATEGORIES.map((cat) => (
          <button
            key={cat.label}
            type="button"
            className={`cat-pill ${category.toLowerCase() === cat.value ? "active" : ""}`}
            onClick={() => setCategory(cat.value)}
          >
            {cat.label}
          </button>
        ))}
      </section>

      {view !== "map" && featuredExternal.length > 0 && !query && !city && !category && !sourceType && (
        <section className="featured-section" aria-label="Featured real upcoming events">
          <div className="section-header-row">
            <div>
              <span className="eyebrow">Newly discovered across India</span>
              <h2>Featured real upcoming events</h2>
            </div>
            <button type="button" className="button button-quiet button-compact" onClick={() => setSourceType("EXTERNAL")}>
              View all real events <ArrowUpRight size={14} />
            </button>
          </div>
          <div className="featured-grid">
            {featuredExternal.map((item) => (
              <article className="featured-card" key={item.id}>
                <Link className="featured-media" to={`/events/${encodeURIComponent(item.code)}`}>
                  <img
                    src={`/api/media/poster/${encodeURIComponent(item.id)}?w=400`}
                    alt=""
                    loading="lazy"
                    onError={() => setFailedImages((prev) => ({ ...prev, [item.id]: true }))}
                    style={failedImages[item.id] ? { display: "none" } : undefined}
                  />
                  {failedImages[item.id] && (
                    <span className={`art-wash art-${item.category.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`} />
                  )}
                  <span className="source-pill">REAL EVENT</span>
                  <span className="art-location"><MapPin size={12} /> {item.city}</span>
                </Link>
                <div className="featured-body">
                  <span className="event-card-date"><CalendarDays size={13} /> {formatDate(item.startsAt, item.timezone)}</span>
                  <Link className="featured-title" to={`/events/${encodeURIComponent(item.code)}`}>{item.name}</Link>
                  <p className="event-card-venue"><MapPin size={13} /> {item.venueName}</p>
                  <div className="featured-footer">
                    <span className="muted" style={{ fontSize: 11 }}>{item.organizerName}</span>
                    <button type="button" className="button button-primary button-compact" onClick={() => setBookingEvent(item)}>
                      <Ticket size={12} /> Preview &amp; Book
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <form className="filter-bar" onSubmit={(event) => event.preventDefault()} aria-label="Search event filters">
        <label className="filter-field"><Search size={16} /><span className="sr-only">Search by event name</span><input placeholder="Event, artist or experience" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <label className="filter-field"><LocateFixed size={15} /><span className="sr-only">Select city</span><input placeholder="City" value={city} onChange={(event) => { const value = event.target.value; setCity(value); const point = cityCoordinates[value.trim().toLowerCase()]; if (point) setFocus(point); }} /></label>
        <label className="filter-field"><SlidersHorizontal size={15} /><span className="sr-only">Filter by category</span><input aria-label="Category" list="event-categories" placeholder="Category" value={category} onChange={(event) => setCategory(event.target.value)} /><datalist id="event-categories"><option value="concert" /><option value="conference" /><option value="cultural" /><option value="exhibition" /><option value="sports" /><option value="theatre" /><option value="comedy" /><option value="film" /><option value="festival" /></datalist></label>
        <label className="filter-field"><Ticket size={15} /><span className="sr-only">Maximum price</span><input inputMode="decimal" type="number" min="0" placeholder="Max ₹" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} /></label>
        <button className="button button-quiet button-compact" type="button" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen((v) => !v)}>
          <SlidersHorizontal size={14} /> Advanced
        </button>
        <div style={{ display: "flex", gap: 6 }}>
          <button className="button button-primary" type="button" onClick={chooseLocation}><LocateFixed size={15} /> My location</button>
          <button className="button button-quiet button-compact" type="button" onClick={clearAllFilters}><X size={14} /> Clear filters</button>
        </div>
      </form>
      {advancedOpen && (
        <div className="filter-bar secondary-filters" role="region" aria-label="Advanced filters">
          <label className="filter-field"><MapIcon size={15} /><span className="sr-only">Search by venue</span><input placeholder="Venue" value={venue} onChange={(event) => setVenue(event.target.value)} /></label>
          <label className="filter-field"><CalendarDays size={15} /><span className="sr-only">From date</span><input type="date" aria-label="From date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="filter-field"><CalendarDays size={15} /><span className="sr-only">To date</span><input type="date" aria-label="To date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
          <label className="filter-field"><Ticket size={15} /><span className="sr-only">Minimum price</span><input inputMode="decimal" type="number" min="0" placeholder="Min ₹" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} /></label>
          <label className="filter-field">
            <span className="sr-only">Event source</span>
            <select aria-label="Event source" value={sourceType} onChange={(event) => setSourceType(event.target.value as "" | "DEMO" | "EXTERNAL" | "INTERNAL")}>
              <option value="">All sources</option>
              <option value="EXTERNAL">Real external feeds</option>
              <option value="DEMO">Demo bookable</option>
              <option value="INTERNAL">TICKORA internal</option>
            </select>
          </label>
        </div>
      )}
      <AnimatePresence>
        {(query || city || category || sourceType || maxPrice || minPrice || from || venue) && (
          <motion.div
            className="active-filter-chips"
            aria-label="Active filters"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
          >
            {city && <motion.button layout type="button" className="chip" onClick={() => selectCity("")}>City: {city} <X size={11} /></motion.button>}
            {category && <motion.button layout type="button" className="chip" onClick={() => setCategory("")}>Category: {category} <X size={11} /></motion.button>}
            {maxPrice && <motion.button layout type="button" className="chip" onClick={() => setMaxPrice("")}>Max ₹{maxPrice} <X size={11} /></motion.button>}
            {sourceType && <motion.button layout type="button" className="chip" onClick={() => setSourceType("")}>Source: {sourceType} <X size={11} /></motion.button>}
            {query && <motion.button layout type="button" className="chip" onClick={() => setQuery("")}>“{query}” <X size={11} /></motion.button>}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="discover-controls">
        <div className="view-toggle" role="group" aria-label="Choose event view">
          <button type="button" className={view === "both" ? "selected" : ""} onClick={() => setView("both")}><MapIcon size={14} /> Map + list</button>
          <button type="button" className={view === "map" ? "selected" : ""} onClick={() => setView("map")}><MapIcon size={14} /> Map</button>
          <button type="button" className={view === "list" ? "selected" : ""} onClick={() => setView("list")}><Ticket size={14} /> List</button>
        </div>
        <span className="map-hint">Move the map to search pinned venues · City search includes unpinned listings</span>
      </div>

      {eventsQuery.isError && (
        <div className="load-error" role="alert">
          <span>Events couldn’t be loaded from the API. Check your connection or backend server and try again.</span>
          <button className="button button-quiet button-compact" onClick={() => void eventsQuery.refetch()}>Retry</button>
        </div>
      )}

      <section className={`explore-layout ${view === "map" ? "map-only" : view === "list" ? "list-only" : ""}`} aria-label="Event discovery results">
        {view !== "map" && (
          <div className="event-results" aria-live="polite">
            {eventsQuery.isLoading ? (
              Array.from({ length: 4 }, (_, index) => (
                <div className="skeleton-card" key={index} aria-hidden="true">
                  <div className="skeleton-art" />
                  <div className="skeleton-line" />
                  <div className="skeleton-line" />
                </div>
              ))
            ) : events.length ? (
              <>
                {events.map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    selected={selected?.code === event.code}
                    hovered={hoveredCode === event.code}
                    saved={savedIds.includes(event.id)}
                    compared={compareList.some((c) => c.id === event.id)}
                    onHover={setHoveredCode}
                    onToggleSave={toggleSave}
                    onToggleCompare={toggleCompare}
                    onSelect={setSelected}
                    onBook={setBookingEvent}
                  />
                ))}
                {smartAlternatives.length > 0 && (
                  <div className="alternatives-banner" style={{ gridColumn: "1 / -1" }}>
                    <strong>Suggested alternatives nearby</strong>
                    <div className="alternatives-grid">
                      {smartAlternatives.map((alt) => (
                        <EventCard key={alt.id} event={alt} onSelect={setSelected} onBook={setBookingEvent} />
                      ))}
                    </div>
                  </div>
                )}
                {eventsQuery.hasNextPage && (
                  <button
                    className="button button-quiet load-more"
                    type="button"
                    onClick={() => void eventsQuery.fetchNextPage()}
                    disabled={eventsQuery.isFetchingNextPage}
                  >
                    {eventsQuery.isFetchingNextPage ? "Loading more…" : "Load more events"}
                  </button>
                )}
              </>
            ) : (
              !eventsQuery.isError && (
                <div className="empty-state">
                  <span className="empty-icon"><CalendarDays size={24} /></span>
                  <h2>No events here yet</h2>
                  <p>Try another city or widen your date and price filters. New events will appear here when they’re published.</p>
                  {statsQuery.data?.data.cities && statsQuery.data.data.cities.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center", marginTop: 12 }}>
                      {statsQuery.data.data.cities.slice(0, 5).map((c) => (
                        <button key={c.city} type="button" className="city-pill" onClick={() => selectCity(c.city)}>
                          {c.city} ({c.count})
                        </button>
                      ))}
                    </div>
                  )}
                  <button type="button" className="button button-primary button-compact" style={{ marginTop: 14 }} onClick={clearAllFilters}>
                    Reset all filters
                  </button>
                </div>
              )
            )}
          </div>
        )}
        {view !== "list" && (
          <div className="map-panel">
            <Suspense fallback={<div className="map-loading" role="status">Loading map…</div>}>
              <MapView
                events={events}
                selectedCode={selected?.code}
                hoveredCode={hoveredCode}
                activeCity={city}
                focus={focus}
                onSelect={setSelected}
                onHover={setHoveredCode}
                onBoundsChange={onBoundsChange}
              />
            </Suspense>
            <div className="map-overlay-top">
              <span className="map-label"><MapIcon size={14} /> Explore events</span>
              <span className="map-label">{eventsQuery.isSuccess ? `${resultTotal} found` : "Map view"}</span>
            </div>
            <button
              className="map-geolocate"
              type="button"
              title="Use my location (your browser will ask permission)"
              aria-label="Use my location"
              onClick={chooseLocation}
            >
              <LocateFixed size={17} />
            </button>
            {selected && (
              <div className="map-popup-card">
                <div className="eyebrow">{selected.category} · {selected.city}</div>
                <h3>{selected.name}</h3>
                <p>{selected.venueName} · {formatDate(selected.startsAt, selected.timezone)}</p>
                <div className="map-popup-actions">
                  <Link className="button button-quiet button-compact" to={`/events/${encodeURIComponent(selected.code)}`}>
                    Details
                  </Link>
                  {selected.hasVerifiedCoordinates !== false && (
                    <a
                      className="button button-quiet button-compact"
                      href={`https://www.openstreetmap.org/directions?to=${selected.latitude},${selected.longitude}`}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      Directions
                    </a>
                  )}
                  <button type="button" className="button button-quiet button-compact" onClick={() => toggleSave(selected)}>
                    {savedIds.includes(selected.id) ? "Saved" : "Save"}
                  </button>
                  <button
                    className="button button-primary button-compact"
                    type="button"
                    onClick={() => setBookingEvent(selected)}
                    disabled={(selected.sourceType !== "EXTERNAL" && selected.availableSeats < 1) || new Date(selected.startsAt).getTime() <= now}
                  >
                    {new Date(selected.startsAt).getTime() <= now
                      ? "Started"
                      : selected.sourceType === "EXTERNAL"
                        ? "Preview & Book"
                        : selected.availableSeats < 1
                          ? "Sold out"
                          : "Book"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
      {compareList.length > 0 && (
        <div className="compare-tray" role="region" aria-label="Event comparison tray">
          <span><GitCompare size={15} /> Comparing {compareList.length}/3 events</span>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="button button-amber button-compact" onClick={() => setCompareOpen(true)}>Compare side-by-side</button>
            <button type="button" className="button button-quiet button-compact" onClick={() => setCompareList([])}>Clear</button>
          </div>
        </div>
      )}
      {compareOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setCompareOpen(false); }}>
          <section className="modal-card modal-card-wide" role="dialog" aria-modal="true" aria-label="Compare events">
            <div className="modal-header">
              <div><span className="eyebrow">Side-by-side comparison</span><h2>Compare selected events</h2></div>
              <button className="icon-button" type="button" aria-label="Close comparison" onClick={() => setCompareOpen(false)}><X size={17} /></button>
            </div>
            <div className="compare-grid">
              {compareList.map((item) => (
                <div className="compare-col" key={item.id}>
                  <strong>{item.name}</strong>
                  <span>{formatDate(item.startsAt, item.timezone)}</span>
                  <span>{item.venueName} · {item.city}</span>
                  <span>{item.priceKnown === false ? "Check source for price" : Number(item.ticketPrice) === 0 ? "Free" : `₹${item.ticketPrice}`}</span>
                  <span>{item.sourceType === "EXTERNAL" ? `Real · ${item.organizerName}` : "TICKORA Demo"}</span>
                  <button type="button" className="button button-primary button-compact" onClick={() => { setCompareOpen(false); setBookingEvent(item); }}>Preview &amp; Book</button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
      {bookingEvent && <BookingDialog event={bookingEvent} onClose={() => setBookingEvent(null)} />}
    </>
  );
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timeout);
  }, [value, delay]);
  return debounced;
}

function sameBounds(a: Bounds | null, b: Bounds) {
  return !!a && a.west === b.west && a.south === b.south && a.east === b.east && a.north === b.north;
}

const cityCoordinates: Record<string, { latitude: number; longitude: number }> = {
  mumbai: { latitude: 19.076, longitude: 72.878 },
  pune: { latitude: 18.52, longitude: 73.856 },
  nagpur: { latitude: 21.146, longitude: 79.088 },
  delhi: { latitude: 28.614, longitude: 77.209 },
  bengaluru: { latitude: 12.972, longitude: 77.595 },
  hyderabad: { latitude: 17.385, longitude: 78.487 },
  chennai: { latitude: 13.083, longitude: 80.27 },
  kolkata: { latitude: 22.573, longitude: 88.364 },
  ahmedabad: { latitude: 23.022, longitude: 72.571 },
  jaipur: { latitude: 26.913, longitude: 75.787 },
  goa: { latitude: 15.49, longitude: 73.827 },
  lucknow: { latitude: 26.847, longitude: 80.947 },
  indore: { latitude: 22.719, longitude: 75.858 },
  chandigarh: { latitude: 30.734, longitude: 76.779 },
  kochi: { latitude: 9.932, longitude: 76.267 },
  varanasi: { latitude: 25.318, longitude: 83.01 },
};

function localDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function nextWeekendRange() {
  const start = new Date();
  const daysUntilSaturday = (6 - start.getDay() + 7) % 7;
  start.setDate(start.getDate() + daysUntilSaturday);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  end.setHours(23, 59, 59, 999);
  return { from: start.toISOString(), to: end.toISOString() };
}

function formatDate(value: string, timezone: string) {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: timezone,
  }).format(new Date(value));
}
