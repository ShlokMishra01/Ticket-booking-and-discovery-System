import { useEffect, useRef } from "react";
import { AttributionControl, Map as MapLibreMap, NavigationControl, type GeoJSONSource, type MapLayerMouseEvent } from "maplibre-gl";
import type { EventSummary } from "../../types/event.js";

type Bounds = { west: number; south: number; east: number; north: number };
type MapViewProps = {
  events: EventSummary[];
  selectedCode?: string;
  focus?: { latitude: number; longitude: number } | null;
  onSelect: (event: EventSummary) => void;
  onBoundsChange: (bounds: Bounds) => void;
};

const sourceId = "tickora-events";

export function MapView({ events, selectedCode, focus, onSelect, onBoundsChange }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const eventsRef = useRef(events);
  const selectRef = useRef(onSelect);
  const boundsRef = useRef(onBoundsChange);
  eventsRef.current = events;
  selectRef.current = onSelect;
  boundsRef.current = onBoundsChange;

  useEffect(() => {
    if (!containerRef.current) return;
    const map = new MapLibreMap({
      container: containerRef.current,
      center: [78.963, 22.594],
      zoom: 3.5,
      minZoom: 1,
      style: {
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
      },
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(new NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(new AttributionControl({ compact: true }), "bottom-left");

    map.once("load", () => {
      map.addSource(sourceId, {
        type: "geojson",
        data: featureCollection(eventsRef.current),
        cluster: true,
        clusterMaxZoom: 13,
        clusterRadius: 42,
      });
      map.addLayer({
        id: "event-clusters",
        type: "circle",
        source: sourceId,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": "#df8846",
          "circle-radius": ["step", ["get", "point_count"], 17, 10, 21, 30, 25],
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
        paint: { "text-color": "#18283b" },
      });
      map.addLayer({
        id: "event-points",
        type: "circle",
        source: sourceId,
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
          "circle-radius": ["case", ["==", ["get", "code"], selectedCode ?? ""], 11, 7.5],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#fff8ef",
        },
      });
      map.on("click", "event-clusters", (event: MapLayerMouseEvent) => {
        const feature = event.features?.[0];
        if (!feature) return;
        map.easeTo({ center: (feature.geometry as GeoJSON.Point).coordinates as [number, number], zoom: Math.min(map.getZoom() + 2, 15) });
      });
      map.on("click", "event-points", (event: MapLayerMouseEvent) => {
        const code = event.features?.[0]?.properties?.code;
        const selected = eventsRef.current.find((item) => item.code === code);
        if (selected) selectRef.current(selected);
      });
      map.on("mouseenter", "event-points", () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", "event-points", () => { map.getCanvas().style.cursor = ""; });
      map.on("moveend", () => {
        boundsRef.current(normalizedBounds(map));
      });
      boundsRef.current(normalizedBounds(map));
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const source = mapRef.current?.getSource(sourceId) as GeoJSONSource | undefined;
    source?.setData(featureCollection(events));
  }, [events]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    map.flyTo({ center: [focus.longitude, focus.latitude], zoom: 11, essential: true });
  }, [focus]);

  useEffect(() => {
    const map = mapRef.current;
    const event = events.find((candidate) => candidate.code === selectedCode);
    if (!map || !event || event.hasVerifiedCoordinates === false) return;
    map.flyTo({ center: [event.longitude, event.latitude], zoom: Math.max(map.getZoom(), 7), duration: 500 });
  }, [events, selectedCode]);

  useEffect(() => {
    if (!mapRef.current?.getLayer("event-points")) return;
    mapRef.current.setPaintProperty("event-points", "circle-radius", ["case", ["==", ["get", "code"], selectedCode ?? ""], 10, 7]);
  }, [selectedCode]);

  return <div ref={containerRef} className="map-canvas" role="application" aria-label="Map showing event locations" />;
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
        properties: { code: event.code, name: event.name, category: event.category },
      })),
  };
}

function round(value: number) {
  return Math.round(value * 1000) / 1000;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function normalizedBounds(map: MapLibreMap): Bounds {
  const raw = map.getBounds();
  const span = raw.getEast() - raw.getWest();
  return {
    west: span >= 360 ? -180 : wrapLongitude(round(raw.getWest())),
    east: span >= 360 ? 180 : wrapLongitude(round(raw.getEast())),
    south: clamp(round(raw.getSouth()), -90, 90),
    north: clamp(round(raw.getNorth()), -90, 90),
  };
}

function wrapLongitude(value: number) {
  return ((value + 180) % 360 + 360) % 360 - 180;
}
