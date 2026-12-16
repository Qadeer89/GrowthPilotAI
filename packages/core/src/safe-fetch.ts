import * as http from "node:http";
import * as https from "node:https";
import * as dns from "node:dns";
import { isIPv4, isIPv6 } from "node:net";
import { ValidationError } from "./errors";

/**
 * Fetches an arbitrary, user-submitted URL (Prospect Intelligence's website
 * scanner) without letting the server be used to reach internal/private
 * network targets -- including cloud metadata endpoints (169.254.169.254) and
 * DNS-rebinding attacks where a hostname resolves to a public IP at
 * validation time but a private one at connection time. Every connection
 * this module makes -- including the initial request, redirect hops, and any
 * TCP-level retry -- goes through `validatingLookup`, which re-resolves and
 * re-checks the IP at actual connect time rather than trusting a one-off
 * pre-check.
 */

const MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024; // 5MB -- a marketing site's HTML should never legitimately exceed this

export class SafeFetchError extends ValidationError {}

function ipv4ToLong(ip: string): number {
  return ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const long = ipv4ToLong(ip);
  const ranges: [string, number][] = [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16], // includes 169.254.169.254 cloud metadata
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
    ["255.255.255.255", 32],
  ];
  return ranges.some(([base, bits]) => {
    const baseLong = ipv4ToLong(base);
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (long & mask) === (baseLong & mask);
  });
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::1" || normalized === "::") return true;
  if (normalized.startsWith("fe80:") || normalized.startsWith("fec0:")) return true; // link-local
  // Unique local fc00::/7 -- first byte 0xfc or 0xfd
  const firstGroup = normalized.split(":")[0];
  if (/^fc[0-9a-f]{2}$/.test(firstGroup) || /^fd[0-9a-f]{2}$/.test(firstGroup)) return true;
  // IPv4-mapped, dotted form (::ffff:a.b.c.d) -- check the embedded IPv4
  const dottedMappedMatch = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (dottedMappedMatch) return isPrivateOrReservedIpv4(dottedMappedMatch[1]);
  // IPv4-mapped, hex-group form (::ffff:7f00:1) -- the WHATWG URL parser
  // normalizes bracketed IPv4-mapped literals to this form rather than
  // keeping dotted-quad notation, so both must be checked.
  const hexMappedMatch = normalized.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMappedMatch) {
    const g1 = parseInt(hexMappedMatch[1], 16);
    const g2 = parseInt(hexMappedMatch[2], 16);
    const dotted = `${(g1 >> 8) & 0xff}.${g1 & 0xff}.${(g2 >> 8) & 0xff}.${g2 & 0xff}`;
    return isPrivateOrReservedIpv4(dotted);
  }
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  if (isIPv4(ip)) return isPrivateOrReservedIpv4(ip);
  if (isIPv6(ip)) return isPrivateOrReservedIpv6(ip);
  return true; // unrecognized -- fail closed
}

const BLOCKED_HOSTNAME_SUFFIXES = [".localhost", ".local", ".internal"];

type LookupAllCallback = (err: NodeJS.ErrnoException | null, addresses: { address: string; family: number }[]) => void;
type LookupOneCallback = (err: NodeJS.ErrnoException | null, address: string, family: number) => void;

/**
 * Node 18.3+/20+ enables `autoSelectFamily` (Happy Eyeballs) by default, which
 * calls a custom http(s) Agent `lookup` with `{ all: true }` and expects the
 * callback to return the full `{address, family}[]` array rather than a
 * single address -- calling back with a single address under `all: true`
 * breaks the connection with an opaque "Invalid IP address: undefined"
 * downstream. Both call shapes must be handled correctly.
 */
function validatingLookup(
  hostname: string,
  options: (dns.LookupAllOptions & { all: true }) | dns.LookupOneOptions | LookupAllCallback | LookupOneCallback,
  callback?: LookupAllCallback | LookupOneCallback,
): void {
  const wantsAll = typeof options === "object" && options !== null && "all" in options && options.all === true;
  const cb = (typeof options === "function" ? options : callback!) as LookupAllCallback | LookupOneCallback;

  const fail = (message: string, code: string) => {
    const err = Object.assign(new Error(message), { code });
    if (wantsAll) (cb as LookupAllCallback)(err, []);
    else (cb as LookupOneCallback)(err, "", 4);
  };

  if (hostname === "localhost" || BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => hostname.toLowerCase().endsWith(suffix))) {
    fail("Blocked internal hostname", "EBLOCKED");
    return;
  }

  dns.lookup(hostname, { all: true }, (err, addresses) => {
    if (err) {
      fail(err.message, err.code ?? "ELOOKUP");
      return;
    }
    if (addresses.length === 0) {
      fail("DNS resolution returned no addresses", "EBLOCKED");
      return;
    }
    const blocked = addresses.find((a) => isPrivateOrReservedIp(a.address));
    if (blocked) {
      fail(`Blocked private/reserved IP address: ${blocked.address}`, "EBLOCKED");
      return;
    }

    if (wantsAll) {
      (cb as LookupAllCallback)(null, addresses);
    } else {
      const chosen = addresses[0];
      (cb as LookupOneCallback)(null, chosen.address, chosen.family);
    }
  });
}

export interface SafeFetchResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
  finalUrl: string;
}

/**
 * Syntax-only validation (no DNS lookup, no network call) -- exported so
 * SSRF-blocking rules can be unit tested without making a real connection.
 * The full safeFetchText pipeline still re-validates at actual connect time
 * via validatingLookup, since this check alone can't catch DNS rebinding.
 */
export function validateUrlSyntax(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SafeFetchError("Not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SafeFetchError("Only http and https URLs are allowed");
  }
  const hostname = url.hostname.toLowerCase();
  if (hostname === "localhost" || BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    throw new SafeFetchError("Internal hostnames are not allowed");
  }
  // WHATWG URL keeps brackets in .hostname for IPv6 literals (e.g. "[::1]") --
  // node:net's isIPv6 expects the bare address, so strip them before checking.
  const bareHostname = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (
    (isIPv4(bareHostname) && isPrivateOrReservedIpv4(bareHostname)) ||
    (isIPv6(bareHostname) && isPrivateOrReservedIpv6(bareHostname))
  ) {
    throw new SafeFetchError("Private/reserved IP addresses are not allowed");
  }
  return url;
}

/**
 * Fetches a single hop with no redirect-following and no size/time limiting
 * of its own -- those are enforced by the caller loop in `safeFetchText`.
 */
function fetchOneHop(
  url: URL,
  { timeoutMs, maxBytes }: { timeoutMs: number; maxBytes: number },
): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const req = transport.request(
      url,
      {
        method: "GET",
        lookup: validatingLookup as unknown as typeof dns.lookup,
        headers: {
          "User-Agent": "GrowthPilotAI-ProspectScanner/1.0 (+https://growthpilot.ai)",
          Accept: "text/html,application/xhtml+xml",
        },
        timeout: timeoutMs,
      },
      (res) => {
        let totalBytes = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes > maxBytes) {
            req.destroy(new Error("Response exceeded max allowed size"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          resolve({
            statusCode: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString("utf-8"),
          });
        });
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("Request timed out")));
    req.on("error", reject);
    req.end();
  });
}

/**
 * Safely fetches a prospect's public website for Prospect Intelligence's
 * research scanner. Throws SafeFetchError for anything disallowed (bad URL,
 * internal target, too many redirects, timeout, oversized response).
 */
export async function safeFetchText(
  rawUrl: string,
  opts: { timeoutMs?: number; maxBytes?: number } = {},
): Promise<SafeFetchResult> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;

  let currentUrl = validateUrlSyntax(rawUrl);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let result: { statusCode: number; headers: http.IncomingHttpHeaders; body: string };
    try {
      result = await fetchOneHop(currentUrl, { timeoutMs, maxBytes });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "EBLOCKED") {
        throw new SafeFetchError("The target address is not allowed");
      }
      throw new SafeFetchError(`Could not reach website: ${(err as Error).message}`);
    }

    if (result.statusCode >= 300 && result.statusCode < 400 && result.headers.location) {
      if (hop === MAX_REDIRECTS) {
        throw new SafeFetchError("Too many redirects");
      }
      currentUrl = validateUrlSyntax(new URL(result.headers.location, currentUrl).toString());
      continue;
    }

    if (result.statusCode < 200 || result.statusCode >= 300) {
      throw new SafeFetchError(`Website responded with status ${result.statusCode}`);
    }

    return {
      status: result.statusCode,
      headers: result.headers,
      body: result.body,
      finalUrl: currentUrl.toString(),
    };
  }

  throw new SafeFetchError("Too many redirects");
}
