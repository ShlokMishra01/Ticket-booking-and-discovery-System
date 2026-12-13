import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  ArrowUpRight,
  CalendarDays,
  Compass,
  ExternalLink,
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
import { apiFetch } from "../../lib/api.js";
import type { EventPage, EventSummary } from "../../types/event.js";
import { EventCard } from "./EventCard.js";
import { BookingDialog } from "./BookingDialog.js";
import { useNow } from "../../hooks/useNow.js";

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
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const isWeekend = searchParams.get("weekend") === "1";
  const [query, setQuery] = useState("");
  const [venue, setVenue] = useState("");
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  const [sourceType, setSourceType] = useState<"" | "DEMO" | "EXTERNAL" | "INTERNAL">("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [bounds, setBounds] = useState<Bounds | null>(null);
  const [selected, setSelected] = useState<EventSummary | null>(null);
  const [bookingEvent, setBookingEvent] = useState<EventSummary | null>(null);
  const [focus, setFocus] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationMessage, setLocationMessage] = useState("");
  const [finderOpen, setFinderOpen] = useState(false);
  const [finderPrompt, setFinderPrompt] = useState("");
  const [finderMessage, setFinderMessage] = useState("");
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [view, setView] = useState<ViewMode>(location.pathname === "/map" ? "map" : "both");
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

  const events = eventsQuery.data?.pages.flatMap((page) => page.data) ?? [];
  const resultTotal = eventsQuery.data?.pages[0]?.pagination.total ?? 0;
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
    setSearchParams({});
    setFocus({ latitude: 22.594, longitude: 78.963 });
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

  function findEvents(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const prompt = finderPrompt.trim();
    if (!prompt) return;
    const lower = prompt.toLowerCase();
    const cities = [
      "mumbai", "pune", "nagpur", "delhi", "bengaluru", "bangalore", "hyderabad",
      "chennai", "kolkata", "ahmedabad", "jaipur", "goa", "lucknow", "indore", "chandigarh", "kochi", "varanasi",
    ];
    const foundCity = cities.find((name) => lower.includes(name));
    const categories = [
      "comedy", "concert", "music", "spiritual", "religious", "theatre", "cultural",
      "festival", "exhibition", "technology", "conference", "workshop", "education", "sports", "food", "dining", "nightlife", "family", "film",
    ];
    const foundCategory = categories.find((name) => lower.includes(name));
    const categoryAliases: Record<string, string> = {
      comedy: "comedy", music: "concert", religious: "spiritual", cultural: "cultural",
      exhibition: "exhibition", technology: "conference", education: "workshop", dining: "food",
    };
    const budget = lower.match(/(?:under|below|budget(?: of)?|₹|rs\.?\s*)(\d[\d,]*)/);
    if (foundCity) {
      const cityName = foundCity === "bangalore" ? "Bengaluru" : foundCity.charAt(0).toUpperCase() + foundCity.slice(1);
      selectCity(cityName);
    }
    if (foundCategory) setCategory(categoryAliases[foundCategory] ?? foundCategory);
    if (budget?.[1]) setMaxPrice(budget[1].replaceAll(",", ""));
    if (/today/.test(lower)) {
      applyTodayFilter();
    } else if (/weekend|saturday|sunday/.test(lower)) {
      setFrom("");
      setTo("");
      setSearchParams({ weekend: "1" });
    } else if (/next 7 days|this week/.test(lower)) {
      const today = new Date();
      const end = new Date(today);
      end.setDate(end.getDate() + 7);
      setFrom(localDate(today));
      setTo(localDate(end));
      setSearchParams({});
    }
    const understood = [
      foundCity && `in ${foundCity === "bangalore" ? "Bengaluru" : foundCity}`,
      foundCategory && `for ${foundCategory}`,
      budget && `under ₹${budget[1]}`,
      /today/.test(lower) && "today",
      /weekend|saturday|sunday/.test(lower) && "this weekend",
      /next 7 days|this week/.test(lower) && "the next seven days",
    ].filter(Boolean);
    setFinderMessage(
      understood.length
        ? `Searching published events ${understood.join(" · ")}. Results below come from TICKORA listings.`
        : "Tell me a city, event style, budget, or date. I’ll filter published TICKORA events for you.",
    );
    setFinderPrompt("");
  }

  return (
    <>
      <section className="discovery-hero" aria-label="TICKORA event discovery">
        <div className="discovery-hero-copy">
          <div className="hero-badge-row">
            <span className="eyebrow">Live across India</span>
            <span className="hero-stat-pill">
              <Compass size={12} />{" "}
              {eventsQuery.isSuccess ? `${resultTotal} upcoming ${resultTotal === 1 ? "event" : "events"}` : "Upcoming events"}
            </span>
          </div>
          <h1>{isWeekend ? "Your weekend, mapped." : "Find your next story."}</h1>
          <p>
            Discover real upcoming talks, concerts, theatre, and tech meetups across 13 Indian cities—or test interactive
            seat selection and QR ticketing on labeled demo venues.
          </p>
          <div className="hero-quick-tabs" role="group" aria-label="Quick discovery views">
            <button type="button" className={`hero-tab ${!sourceType && !isWeekend && !from ? "active" : ""}`} onClick={clearAllFilters}>
              All upcoming
            </button>
            <button type="button" className={`hero-tab ${from && from === to ? "active" : ""}`} onClick={applyTodayFilter}>
              Today
            </button>
            <button type="button" className={`hero-tab ${isWeekend ? "active" : ""}`} onClick={() => { setFrom(""); setTo(""); setSearchParams({ weekend: "1" }); }}>
              This weekend
            </button>
            <button type="button" className={`hero-tab ${sourceType === "EXTERNAL" ? "active" : ""}`} onClick={() => setSourceType(sourceType === "EXTERNAL" ? "" : "EXTERNAL")}>
              Real external feeds
            </button>
            <button type="button" className={`hero-tab ${sourceType === "DEMO" ? "active" : ""}`} onClick={() => setSourceType(sourceType === "DEMO" ? "" : "DEMO")}>
              Demo seat-mapped
            </button>
          </div>
        </div>
        <div className="discovery-hero-actions">
          <Link className="button button-amber" to="/map"><MapIcon size={16} /> Explore full map</Link>
          <button className="button button-light" type="button" aria-expanded={finderOpen} onClick={() => setFinderOpen(!finderOpen)}>
            <Sparkles size={16} /> Ask event finder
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
            <button className="button button-primary" type="submit"><Send size={15} /> Find events</button>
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
                  {item.imageUrl && !failedImages[item.id] ? (
                    <img
                      src={item.imageUrl}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() => setFailedImages((prev) => ({ ...prev, [item.id]: true }))}
                    />
                  ) : (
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
                    {item.externalUrl && (
                      <a href={item.externalUrl} target="_blank" rel="noreferrer noopener" className="button button-quiet button-compact">
                        <ExternalLink size={12} /> Source
                      </a>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <form className="filter-bar" onSubmit={(event) => event.preventDefault()} aria-label="Search event filters">
        <label className="filter-field"><Search size={16} /><span className="sr-only">Search by event name</span><input placeholder="Event, artist or experience" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <label className="filter-field"><MapIcon size={15} /><span className="sr-only">Search by venue</span><input placeholder="Venue" value={venue} onChange={(event) => setVenue(event.target.value)} /></label>
        <label className="filter-field"><LocateFixed size={15} /><span className="sr-only">Select city</span><input placeholder="City" value={city} onChange={(event) => { const value = event.target.value; setCity(value); const point = cityCoordinates[value.trim().toLowerCase()]; if (point) setFocus(point); }} /></label>
        <label className="filter-field"><SlidersHorizontal size={15} /><span className="sr-only">Filter by category</span><input aria-label="Category" list="event-categories" placeholder="Category" value={category} onChange={(event) => setCategory(event.target.value)} /><datalist id="event-categories"><option value="concert" /><option value="conference" /><option value="cultural" /><option value="exhibition" /><option value="sports" /><option value="theatre" /><option value="comedy" /><option value="film" /><option value="festival" /></datalist></label>
        <label className="filter-field"><Ticket size={15} /><span className="sr-only">Maximum price</span><input inputMode="decimal" type="number" min="0" placeholder="Max ₹" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} /></label>
        <button className="button button-primary" type="button" onClick={chooseLocation}><LocateFixed size={15} /> My location</button>
      </form>
      <div className="filter-bar secondary-filters">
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
        <button className="button button-quiet button-compact" type="button" onClick={clearAllFilters}><X size={14} /> Clear filters</button>
      </div>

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
                    onSelect={setSelected}
                    onBook={setBookingEvent}
                  />
                ))}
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
                </div>
              )
            )}
          </div>
        )}
        {view !== "list" && (
          <div className="map-panel">
            <Suspense fallback={<div className="map-loading" role="status">Loading map…</div>}>
              <MapView events={events} selectedCode={selected?.code} focus={focus} onSelect={setSelected} onBoundsChange={onBoundsChange} />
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
                    Event details
                  </Link>
                  {selected.sourceType === "EXTERNAL" && selected.externalUrl ? (
                    <a className="button button-primary button-compact" href={selected.externalUrl} target="_blank" rel="noreferrer noopener">
                      Official source
                    </a>
                  ) : (
                    <button
                      className="button button-primary button-compact"
                      type="button"
                      onClick={() => setBookingEvent(selected)}
                      disabled={selected.availableSeats < 1 || new Date(selected.startsAt).getTime() <= now}
                    >
                      {selected.availableSeats < 1 ? "Sold out" : new Date(selected.startsAt).getTime() <= now ? "Started" : "Book tickets"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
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
