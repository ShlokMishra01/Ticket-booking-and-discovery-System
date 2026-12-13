import { prisma } from "../db/prisma.js";

let lastGeocodeCallAt = 0;

export async function geocodeLocation(query: string): Promise<{
  latitude: number;
  longitude: number;
  provider: string;
  displayName: string;
} | null> {
  const key = query.trim().toLowerCase().slice(0, 290);
  if (!key) return null;

  const cached = await prisma.geocodeCache.findUnique({ where: { queryKey: key } });
  if (cached) {
    if (cached.latitude !== null && cached.longitude !== null) {
      return {
        latitude: cached.latitude,
        longitude: cached.longitude,
        provider: cached.provider,
        displayName: cached.displayName ?? query,
      };
    }
    return null;
  }

  // Enforce 1 req/s Nominatim usage policy
  const waitMs = Math.max(0, 1050 - (Date.now() - lastGeocodeCallAt));
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
  lastGeocodeCallAt = Date.now();

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(query)}`,
      {
        headers: { "User-Agent": "TICKORA-EventDiscovery/1.1 (+https://tickora.local)" },
        signal: AbortSignal.timeout(5_000),
      },
    );
    if (res.ok) {
      const rows = (await res.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
      const first = rows[0];
      if (first?.lat && first?.lon) {
        const lat = Number(first.lat);
        const lon = Number(first.lon);
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          await prisma.geocodeCache.create({
            data: { queryKey: key, latitude: lat, longitude: lon, provider: "nominatim", displayName: first.display_name?.slice(0, 290) },
          });
          return { latitude: lat, longitude: lon, provider: "nominatim", displayName: first.display_name ?? query };
        }
      }
    }
  } catch {
    // Fallback to Photon
  }

  try {
    const res = await fetch(
      `https://photon.komoot.io/api/?limit=1&q=${encodeURIComponent(query)}`,
      { signal: AbortSignal.timeout(5_000) },
    );
    if (res.ok) {
      const json = (await res.json()) as { features?: Array<{ geometry?: { coordinates?: [number, number] }; properties?: { name?: string } }> };
      const feat = json.features?.[0];
      const coords = feat?.geometry?.coordinates;
      if (coords && coords.length === 2) {
        const [lon, lat] = coords;
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          await prisma.geocodeCache.create({
            data: { queryKey: key, latitude: lat, longitude: lon, provider: "photon", displayName: feat.properties?.name?.slice(0, 290) },
          });
          return { latitude: lat, longitude: lon, provider: "photon", displayName: feat.properties?.name ?? query };
        }
      }
    }
  } catch {
    // Ignore geocoding errors
  }

  await prisma.geocodeCache.create({
    data: { queryKey: key, latitude: null, longitude: null, provider: "none", displayName: null },
  }).catch(() => {});
  return null;
}
