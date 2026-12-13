import { weatherCache } from "../lib/cache.js";

export async function getWeatherForEvent(latitude: number, longitude: number, startsAt: Date) {
  const dateStr = startsAt.toISOString().slice(0, 10);
  const key = `${latitude.toFixed(2)}:${longitude.toFixed(2)}:${dateStr}`;
  const cached = weatherCache.get(key);
  if (cached) return cached;

  const daysAhead = Math.ceil((startsAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  if (daysAhead < -1 || daysAhead > 15) {
    return { available: false, reason: "Forecast available within 15 days of event date." };
  }

  try {
    const res = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weathercode&timezone=Asia%2FKolkata&start_date=${dateStr}&end_date=${dateStr}`,
      { signal: AbortSignal.timeout(5_000) },
    );
    if (!res.ok) return { available: false };
    const json = (await res.json()) as {
      daily?: {
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: number[];
        weathercode?: number[];
      };
    };
    const maxTemp = json.daily?.temperature_2m_max?.[0];
    const minTemp = json.daily?.temperature_2m_min?.[0];
    const rainProb = json.daily?.precipitation_probability_max?.[0];
    const code = json.daily?.weathercode?.[0] ?? 0;
    if (maxTemp === undefined) return { available: false };

    const result = {
      available: true,
      date: dateStr,
      maxTempC: maxTemp,
      minTempC: minTemp,
      rainChancePercent: rainProb ?? 0,
      summary: describeWmoCode(code),
    };
    weatherCache.set(key, result);
    return result;
  } catch {
    return { available: false };
  }
}

function describeWmoCode(code: number): string {
  if (code === 0) return "Clear sky";
  if (code <= 3) return "Partly cloudy";
  if (code <= 48) return "Foggy / hazy";
  if (code <= 67) return "Rain expected";
  if (code <= 82) return "Showers";
  return "Thunderstorms";
}
