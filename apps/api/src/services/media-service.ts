import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Request, Response } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { assertSafeSourceUrl } from "./event-ingestion-service.js";
import { asyncHandler } from "../shared/async-handler.js";

const CACHE_DIR = path.resolve(process.cwd(), ".cache", "posters");
const ALLOWED_WIDTHS = new Set([400, 800, 1200]);
const idSchema = z.string().uuid();

export const getEventPoster = asyncHandler(async (request: Request, response: Response) => {
  const eventId = idSchema.parse(request.params.eventId);
  const reqW = Number(request.query.w ?? 800);
  const width = ALLOWED_WIDTHS.has(reqW) ? reqW : 800;

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, name: true, category: true, startsAt: true, city: true, posterUrl: true, imageUrl: true },
  });

  if (!event) {
    response.status(404).json({ error: { code: "NOT_FOUND", message: "Event not found." } });
    return;
  }

  const remoteUrl = event.posterUrl ?? event.imageUrl;
  if (remoteUrl) {
    try {
      assertSafeSourceUrl(remoteUrl);
      await mkdir(CACHE_DIR, { recursive: true });
      const key = createHash("sha256").update(`${remoteUrl}:${width}`).digest("hex");
      const cacheFile = path.join(CACHE_DIR, `${key}.webp`);
      const etag = `"${key}"`;

      if (request.headers["if-none-match"] === etag) {
        response.status(304).end();
        return;
      }

      try {
        const info = await stat(cacheFile);
        if (info.size > 0) {
          const cachedBuf = await readFile(cacheFile);
          response.setHeader("Content-Type", "image/webp");
          response.setHeader("ETag", etag);
          response.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
          response.send(cachedBuf);
          return;
        }
      } catch {
        // Cache miss
      }

      const imgRes = await fetch(remoteUrl, {
        headers: { "User-Agent": "TICKORA-MediaProxy/1.1" },
        signal: AbortSignal.timeout(8_000),
      });
      const contentType = imgRes.headers.get("content-type") ?? "";
      const contentLength = Number(imgRes.headers.get("content-length") ?? 0);
      if (imgRes.ok && contentType.startsWith("image/") && contentLength <= 5 * 1024 * 1024) {
        const rawBuf = Buffer.from(await imgRes.arrayBuffer());
        if (rawBuf.length > 0 && rawBuf.length <= 5 * 1024 * 1024) {
          const webpBuf = await sharp(rawBuf)
            .resize({ width, withoutEnlargement: true })
            .webp({ quality: 82 })
            .toBuffer();
          await writeFile(cacheFile, webpBuf);
          response.setHeader("Content-Type", "image/webp");
          response.setHeader("ETag", etag);
          response.setHeader("Cache-Control", "public, max-age=86400, stale-while-revalidate=604800");
          response.send(webpBuf);
          return;
        }
      }
    } catch {
      // Fallback to generated SVG poster
    }
  }

  const svg = generateSvgPoster(event.name, event.category, event.city, event.startsAt);
  response.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
  response.setHeader("Cache-Control", "public, max-age=3600");
  response.send(svg);
});

export function generateSvgPoster(title: string, category: string, city: string, startsAt: Date): string {
  const safeTitle = escapeXml(title.slice(0, 64));
  const safeCat = escapeXml(category.toUpperCase());
  const safeCity = escapeXml(city);
  const dateStr = escapeXml(
    new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(startsAt),
  );
  const palette = categoryPalette(category);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" role="img" aria-label="${safeTitle}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${palette.from}" />
      <stop offset="100%" stop-color="${palette.to}" />
    </linearGradient>
    <radialGradient id="glow" cx="85%" cy="18%" r="55%">
      <stop offset="0%" stop-color="#eca666" stop-opacity="0.45" />
      <stop offset="100%" stop-color="#eca666" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="800" height="450" fill="url(#bg)" />
  <rect width="800" height="450" fill="url(#glow)" />
  <rect x="44" y="44" width="160" height="32" rx="16" fill="rgba(255,255,255,0.16)" />
  <text x="124" y="65" text-anchor="middle" fill="#f7d3aa" font-family="system-ui, sans-serif" font-size="13" font-weight="800" letter-spacing="1.5">${safeCat}</text>
  <text x="44" y="250" fill="#ffffff" font-family="system-ui, sans-serif" font-size="34" font-weight="800">${safeTitle.slice(0, 32)}</text>
  ${safeTitle.length > 32 ? `<text x="44" y="294" fill="#ffffff" font-family="system-ui, sans-serif" font-size="34" font-weight="800">${safeTitle.slice(32)}</text>` : ""}
  <text x="44" y="378" fill="#d8e2ea" font-family="system-ui, sans-serif" font-size="18" font-weight="600">${dateStr} · ${safeCity}</text>
  <text x="756" y="408" text-anchor="end" fill="rgba(255,255,255,0.45)" font-family="system-ui, sans-serif" font-size="13" font-weight="700" letter-spacing="2">TICKORA</text>
</svg>`;
}

function categoryPalette(cat: string): { from: string; to: string } {
  const lower = cat.toLowerCase();
  if (lower.includes("concert") || lower.includes("music")) return { from: "#151f33", to: "#5c3650" };
  if (lower.includes("comedy")) return { from: "#1d293d", to: "#7c4728" };
  if (lower.includes("theatre")) return { from: "#261a2e", to: "#5c2e43" };
  if (lower.includes("sports")) return { from: "#13292d", to: "#2a6054" };
  if (lower.includes("conference")) return { from: "#132237", to: "#2f5169" };
  return { from: "#132237", to: "#3a4f5e" };
}

function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
