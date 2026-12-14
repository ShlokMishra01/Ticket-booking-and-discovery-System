import { useEffect, useRef, useState } from "react";
import { AttributionControl, Map as MapLibreMap, Marker, NavigationControl, type GeoJSONSource, type MapLayerMouseEvent, type StyleSpecification } from "maplibre-gl";
import { Moon, Search, Sun } from "lucide-react";
import type { EventSummary } from "../../types/event.js";

type Bounds = { west: number; south: number; east: number; north: number };
type MapViewProps = {
  events: EventSummary[];
  selectedCode?: string;
  hoveredCode?: string;
  activeCity?: string;
  focus?: { latitude: number; longitude: number } | null;
  onSelect: (event: EventSummary) => void;
  onHover?: (code: string | undefined) => void;
  onBoundsChange: (bounds: Bounds) => void;
};

const sourceId = "tickora-events";
const OPENFREEMAP_LIGHT = "https://tiles.openfreemap.org/styles/liberty";
const OPENFREEMAP_DARK = "https://tiles.openfreemap.org/styles/dark";

const OSM_FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  glyphs: "https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf",
  sources: {
    openstreetmap: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "© OpenStreetMap contributors",
    },
  },
  layers: [{ id: "openstreetmap", type: "raster", source: "openstreetmap" }],
};

export function MapView({
  events,
  selectedCode,
  hoveredCode,
  activeCity,
  focus,
  onSelect,
  onHover,
  onBoundsChange,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const eventsRef = useRef(events);
  const selectRef = useRef(onSelect);
  const hoverRef = useRef(onHover);
  const boundsRef = useRef(onBoundsChange);
  eventsRef.current = events;
  selectRef.current = onSelect;
  hoverRef.current = onHover;
  boundsRef.current = onBoundsChange;

  const [mapTheme, setMapTheme] = useState<"light" | "dark">("light");
  const [showSearchArea, setShowSearchArea] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(3.5);
  const fallbackUsedRef = useRef(false);

  const reducedMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  function attachEventLayers(map: MapLibreMap) {
    if (map.getSource(sourceId)) return;
    map.addSource(sourceId, {
      type: "geojson",
      data: featureCollection(eventsRef.current),
      cluster: true,
      clusterMaxZoom: 12,
      clusterRadius: 42,
    });
    map.addLayer({
      id: "event-clusters",
      type: "circle",
      source: sourceId,
      filter: ["has", "point_count"],
      paint: {
        "circle-color": ["step", ["get", "point_count"], "#eca666", 10, "#df8846", 25, "#c05621"],
        "circle-radius": ["step", ["get", "point_count"], 18, 10, 23, 25, 28],
        "circle-stroke-width": 2,
        "circle-stroke-color": "#fff8ef",
      },
    });
    map.addLayer({
      id: "event-cluster-count",
      type: "symbol",
      source: sourceId,
      filter: ["has", "point_count"],
      layout: { "text-field": ["get", "point_count_abbreviated"], "text-size": 11 },
      paint: { "text-color": "#101b2b" },
    });
    map.addLayer({
      id: "event-points",
      type: "circle",
      source: sourceId,
      maxzoom: 13,
      filter: ["!", ["has", "point_count"]],
      paint: {
        "circle-color": [
          "match",
          ["get", "category"],
          "concert", "#d95d39",
          "conference", "#1d6fa5",
          "theatre", "#7a3b69",
          "comedy", "#d98a2b",
          "sports", "#237a57",
          "#18283b",
        ],
        "circle-radius": [
          "case",
          ["any", ["==", ["get", "code"], selectedCode ?? ""], ["==", ["get", "code"], hoveredCode ?? ""]],
          12,
          7.5,
        ],
        "circle-opacity": 0.92,
        "circle-stroke-width": 2,
        "circle-stroke-color": "#fff8ef",
      },
    });
  }

  useEffect(() => {
    if (!containerRef.current) return;
    const map = new MapLibreMap({
      container: containerRef.current,
      center: [78.963, 22.594],
      zoom: 3.5,
      minZoom: 1,
      style: OPENFREEMAP_LIGHT,
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new AttributionControl({ compact: true }), "bottom-left");

    map.on("error", () => {
      if (!fallbackUsedRef.current) {
        fallbackUsedRef.current = true;
        map.setStyle(OSM_FALLBACK_STYLE);
      }
    });

    map.on("style.load", () => {
      attachEventLayers(map);
    });

    map.once("load", () => {
      attachEventLayers(map);
      map.on("click", "event-clusters", (event: MapLayerMouseEvent) => {
        const feature = event.features?.[0];
        if (!feature) return;
        map.easeTo({
          center: (feature.geometry as GeoJSON.Point).coordinates as [number, number],
          zoom: Math.min(map.getZoom() + 2.5, 14),
          duration: reducedMotion ? 0 : 450,
        });
      });
      map.on("click", "event-points", (event: MapLayerMouseEvent) => {
        const code = event.features?.[0]?.properties?.code;
        const sel = eventsRef.current.find((item) => item.code === code);
        if (sel) selectRef.current(sel);
      });
      map.on("mouseenter", "event-points", (event: MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = "pointer";
        const code = event.features?.[0]?.properties?.code as string | undefined;
        if (code) hoverRef.current?.(code);
      });
      map.on("mouseleave", "event-points", () => {
        map.getCanvas().style.cursor = "";
        hoverRef.current?.(undefined);
      });
      map.on("moveend", () => {
        setZoomLevel(map.getZoom());
        setShowSearchArea(true);
      });
      boundsRef.current(normalizedBounds(map));
    });

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const source = map.getSource(sourceId) as GeoJSONSource | undefined;
    source?.setData(featureCollection(events));
  }, [events]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    map.flyTo({
      center: [focus.longitude, focus.latitude],
      zoom: focus.latitude === 22.594 ? 3.5 : 11,
      pitch: focus.latitude === 22.594 ? 0 : 28,
      essential: true,
      duration: reducedMotion ? 0 : 900,
    });
    setShowSearchArea(false);
  }, [focus, reducedMotion]);

  useEffect(() => {
    const map = mapRef.current;
    const event = events.find((candidate) => candidate.code === selectedCode);
    if (!map || !event || event.hasVerifiedCoordinates === false) return;
    map.flyTo({
      center: [event.longitude, event.latitude],
      zoom: Math.max(map.getZoom(), 9),
      duration: reducedMotion ? 0 : 500,
    });
  }, [events, selectedCode, reducedMotion]);

  // Update highlight & city dimming on circle layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer("event-points")) return;
    map.setPaintProperty("event-points", "circle-radius", [
      "case",
      ["any", ["==", ["get", "code"], selectedCode ?? ""], ["==", ["get", "code"], hoveredCode ?? ""]],
      12,
      7.5,
    ]);
    if (activeCity) {
      map.setPaintProperty("event-points", "circle-opacity", [
        "case",
        ["==", ["downcase", ["get", "city"]], activeCity.toLowerCase()],
        1,
        0.25,
      ]);
    } else {
      map.setPaintProperty("event-points", "circle-opacity", 0.92);
    }
  }, [selectedCode, hoveredCode, activeCity]);

  // Street-level poster-thumbnail markers when zoom >= 13
  useEffect(() => {
    const map = mapRef.current;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    if (!map || zoomLevel < 13) return;

    const pinned = events.filter((e) => e.hasVerifiedCoordinates !== false).slice(0, 20);
    for (const ev of pinned) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "map-poster-marker";
      const priceLabel = ev.priceKnown === false ? "Check source" : Number(ev.ticketPrice) === 0 ? "Free" : `₹${ev.ticketPrice}`;
      el.innerHTML = `<img src="/api/media/poster/${encodeURIComponent(ev.id)}?w=400" alt="" /><span>${escapeHtml(ev.name.slice(0, 18))} · ${priceLabel}</span>`;
      el.onclick = () => selectRef.current(ev);
      el.onmouseenter = () => hoverRef.current?.(ev.code);
      el.onmouseleave = () => hoverRef.current?.(undefined);
      const marker = new Marker({ element: el }).setLngLat([ev.longitude, ev.latitude]).addTo(map);
      markersRef.current.push(marker);
    }
  }, [events, zoomLevel]);

  function toggleMapTheme() {
    const map = mapRef.current;
    if (!map) return;
    const next = mapTheme === "light" ? "dark" : "light";
    setMapTheme(next);
    if (!fallbackUsedRef.current) {
      map.setStyle(next === "dark" ? OPENFREEMAP_DARK : OPENFREEMAP_LIGHT);
    }
  }

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div ref={containerRef} className="map-canvas" role="application" aria-label="Map showing event locations" />
      <button
        type="button"
        className="map-theme-toggle"
        aria-label={mapTheme === "light" ? "Switch map to dark style" : "Switch map to light style"}
        onClick={toggleMapTheme}
      >
        {mapTheme === "light" ? <Moon size={15} /> : <Sun size={15} />}
      </button>
      {showSearchArea && (
        <button
          type="button"
          className="map-search-area"
          onClick={() => {
            if (mapRef.current) boundsRef.current(normalizedBounds(mapRef.current));
            setShowSearchArea(false);
          }}
        >
          <Search size={13} /> Search this area
        </button>
      )}
    </div>
  );
}

function featureCollection(events: EventSummary[]): GeoJSON.FeatureCollection<GeoJSON.Point, Record<string, string | number>> {
  return {
    type: "FeatureCollection",
    features: events
      .filter((event) => event.hasVerifiedCoordinates !== false)
      .map((event) => ({
        type: "Feature",
        id: event.id,
        geometry: { type: "Point", coordinates: [event.longitude, event.latitude] },
        properties: { code: event.code, name: event.name, category: event.category, city: event.city },
      })),
  };
}

function normalizedBounds(map: MapLibreMap): Bounds {
  const b = map.getBounds();
  return {
    west: Math.max(-180, Math.min(180, b.getWest())),
    south: Math.max(-90, Math.min(90, b.getSouth())),
    east: Math.max(-180, Math.min(180, b.getEast())),
    north: Math.max(-90, Math.min(90, b.getNorth())),
  };
}

function escapeHtml(input: string): string {
  return input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
