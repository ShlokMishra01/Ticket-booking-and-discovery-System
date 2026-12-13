import { LRUCache } from "lru-cache";

export const apiCache = new LRUCache<string, object>({
  max: 500,
  ttl: 60_000,
});

export const weatherCache = new LRUCache<string, object>({
  max: 250,
  ttl: 15 * 60_000,
});
