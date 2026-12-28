// OpenStreetMap connector (Market Discovery) -- Nominatim for geocoding an
// area, Overpass for querying tagged points of interest within it. Both are
// donated, free, fair-use public infrastructure, not a paid API: Nominatim's
// usage policy (operations.osmfoundation.org/policies/nominatim) caps the
// public instance at 1 request/second, and Overpass's fair-use guidance
// (wiki.openstreetmap.org/wiki/Overpass_API) asks callers to throttle,
// avoid parallel requests, and back off on 429s. This module enforces that
// itself -- callers never get to bypass it by calling fetch() directly.
//
// deliberately not using a paid business-data API here (Google Places, Yelp,
// etc.) -- see the Market Discovery free-sources assessment this connector
// implements.

const NOMINATIM_BASE = "https://nominatim.openstreetmap.org";
const OVERPASS_BASE = "https://overpass-api.de/api/interpreter";

function contactEmail(): string {
  const email = process.env.MARKET_DISCOVERY_CONTACT_EMAIL;
  if (!email) {
    throw new Error("MARKET_DISCOVERY_CONTACT_EMAIL is not configured in apps/web/.env.local");
  }
  return email;
}

function userAgent(): string {
  return `GrowthPilotAI-MarketDiscovery/0.1 (contact: ${contactEmail()})`;
}

// Every outbound Nominatim/Overpass call is funneled through this one queue
// so this single Node process never issues two requests to either shared
// public instance in parallel (required by both their usage policies).
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const result = queue.then(fn, fn);
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

let lastNominatimCallAt = 0;
async function throttleNominatim(): Promise<void> {
  const minIntervalMs = 1100; // policy: max 1 req/s -- padded slightly
  const elapsed = Date.now() - lastNominatimCallAt;
  if (elapsed < minIntervalMs) {
    await new Promise((resolve) => setTimeout(resolve, minIntervalMs - elapsed));
  }
  lastNominatimCallAt = Date.now();
}

export interface GeoBoundingBox {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}

export interface GeocodeResult {
  boundingBox: GeoBoundingBox;
  displayName: string;
}

export async function geocodeArea(areaLabel: string): Promise<GeocodeResult> {
  return enqueue(async () => {
    await throttleNominatim();

    const url = new URL(`${NOMINATIM_BASE}/search`);
    url.searchParams.set("q", areaLabel);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("limit", "1");

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    let response: Response;
    try {
      response = await fetch(url, { headers: { "User-Agent": userAgent() }, signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) {
      throw new Error(`Nominatim geocoding failed (HTTP ${response.status}) for "${areaLabel}"`);
    }
    const results = (await response.json()) as Array<{
      boundingbox: [string, string, string, string];
      display_name: string;
    }>;
    if (results.length === 0) {
      throw new Error(`No location found for "${areaLabel}"`);
    }
    const [minLatStr, maxLatStr, minLonStr, maxLonStr] = results[0].boundingbox;
    return {
      boundingBox: {
        minLat: Number(minLatStr),
        maxLat: Number(maxLatStr),
        minLon: Number(minLonStr),
        maxLon: Number(maxLonStr),
      },
      displayName: results[0].display_name,
    };
  });
}

export interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface OverpassQueryResult {
  elements: OverpassElement[];
  requestCount: number;
}

/**
 * Queries Overpass for nodes/ways matching any of `tags` (each "key=value")
 * within `bbox`. Retries on 429/504 with exponential backoff, capped at 4
 * attempts -- callers should cache the result (see Market Discovery's
 * OverpassCache) rather than re-calling this for the same area/niche.
 */
export async function queryOverpassPois(bbox: GeoBoundingBox, tags: string[]): Promise<OverpassQueryResult> {
  return enqueue(async () => {
    const bboxStr = `${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon}`;
    const tagClauses = tags
      .map((tag) => {
        const [key, value] = tag.split("=");
        const clause = `["${key}"="${value}"](${bboxStr})`;
        return `  node${clause};\n  way${clause};`;
      })
      .join("\n");
    const query = `[out:json][timeout:60];\n(\n${tagClauses}\n);\nout center tags;`;

    let attempt = 0;
    let delayMs = 2000;
    // eslint-disable-next-line no-constant-condition
    while (true) {
      attempt += 1;
      // The shared public Overpass instance can be slow/overloaded; fetch()
      // has no default timeout, so without this an overloaded instance
      // would hang the caller indefinitely instead of failing fast.
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 70000);
      let response: Response;
      try {
        response = await fetch(OVERPASS_BASE, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": userAgent() },
          body: `data=${encodeURIComponent(query)}`,
          signal: controller.signal,
        });
      } catch (err) {
        if (attempt >= 4) {
          throw new Error(`Overpass API unreachable after ${attempt} attempts: ${(err as Error).message}`);
        }
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        delayMs *= 2;
        continue;
      } finally {
        clearTimeout(timeout);
      }

      if (response.status === 429 || response.status === 504) {
        if (attempt >= 4) {
          throw new Error(`Overpass API unavailable after ${attempt} attempts (last status ${response.status})`);
        }
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        delayMs *= 2;
        continue;
      }
      if (!response.ok) {
        throw new Error(`Overpass API query failed (HTTP ${response.status})`);
      }
      const data = (await response.json()) as { elements: OverpassElement[] };
      return { elements: data.elements, requestCount: attempt };
    }
  });
}
