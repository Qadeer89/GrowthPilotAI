import { prisma } from "@growthpilot/db";
import { geocodeArea, queryOverpassPois, type GeoBoundingBox, type OverpassElement } from "@growthpilot/integrations";
import { classifyNicheCandidate } from "@growthpilot/ai";
import { requirePermission, requireMembership } from "./rbac";
import { PERMISSIONS } from "./permissions";
import { writeAuditLog } from "./audit";
import { ValidationError, NotFoundError } from "./errors";
import { safeFetchText, SafeFetchError } from "./safe-fetch";

// Market Discovery (free/public-sources-only PoC -- see the approved scope).
// A niche maps to one or more OSM tags. `ambiguousTags` lists tags that are
// not a reliable signal on their own and need AI classification against the
// business name before being trusted (requirement: evidence-based
// classification, not a blind tag match). For the barbershop PoC every tag
// below is treated as unambiguous -- the hook exists for niches where it
// isn't (e.g. a generic `shop=beauty` tag for a hair/barber niche).
export const NICHE_TAG_MAPPINGS: Record<
  string,
  { label: string; description: string; reliableTags: string[]; ambiguousTags: string[] }
> = {
  barbershop: {
    label: "Barbershops",
    description: "A barbershop or hair salon offering haircuts/grooming, not a general beauty/spa business",
    reliableTags: ["shop=hairdresser", "shop=barber"],
    ambiguousTags: [],
  },
  dental: {
    label: "Dental Clinics",
    description: "A dental practice (general dentist, orthodontist, or other dental specialist)",
    reliableTags: ["amenity=dentist"],
    ambiguousTags: [],
  },
};

const OVERPASS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function normalizeName(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ");
}

function normalizeAddress(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ");
}

function normalizePhone(raw: string): string {
  return raw.replace(/[^\d]/g, "");
}

function websiteDomainOf(raw: string): string | undefined {
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

function addressFromTags(tags: Record<string, string>): string | undefined {
  const parts = [tags["addr:housenumber"], tags["addr:street"], tags["addr:city"], tags["addr:state"], tags["addr:postcode"]].filter(
    Boolean,
  );
  return parts.length > 0 ? parts.join(" ") : undefined;
}

/**
 * Common chain names (Great Clips, Supercuts, ...) make `name` alone a weak
 * dedup signal -- lots of real, distinct branches share one. A `name`-only
 * match is therefore never sent to the review queue (it was flooding it with
 * false positives during the Dallas PoC review). Any other single signal
 * (address/phone/websiteDomain alone) is a much stronger coincidence between
 * two different records and still goes to review.
 */
export function isReviewWorthy(matchedSignals: string[]): boolean {
  return !(matchedSignals.length === 1 && matchedSignals[0] === "name");
}

/**
 * Verifies a discovered website through the existing SSRF-hardened scanner.
 * OSM's `website` tag is sometimes a stale deep link rather than the live
 * homepage, so a 404 gets one retry at the bare domain root before being
 * treated as a real failure. Every non-verified outcome gets a specific,
 * stored reason -- "discovered" alone doesn't tell a reviewer whether a site
 * is dead, blocked, or just temporarily unreachable.
 */
async function verifyWebsite(website: string): Promise<{ verificationStatus: string; verificationFailureReason?: string }> {
  const describeFailure = (err: SafeFetchError): string => {
    const statusMatch = err.message.match(/status (\d+)/);
    const status = statusMatch ? Number(statusMatch[1]) : undefined;
    if (status === 403) return "Blocked by the site (HTTP 403) -- common bot-detection behavior; the business may still be real";
    if (status) return `Website responded with HTTP ${status}`;
    return "Could not connect to the website (domain may be down, expired, or unreachable)";
  };

  try {
    await safeFetchText(website, { timeoutMs: 8000 });
    return { verificationStatus: "website_verified" };
  } catch (err) {
    if (!(err instanceof SafeFetchError)) throw err;
    const is404 = /status 404/.test(err.message);
    if (is404) {
      const root = new URL(website);
      const alreadyAtRoot = root.pathname === "/" && !root.search;
      if (!alreadyAtRoot) {
        root.pathname = "/";
        root.search = "";
        try {
          await safeFetchText(root.toString(), { timeoutMs: 8000 });
          return { verificationStatus: "website_verified" };
        } catch (rootErr) {
          if (!(rootErr instanceof SafeFetchError)) throw rootErr;
          return { verificationStatus: "discovered", verificationFailureReason: "HTTP 404 at the tagged URL and at the domain root" };
        }
      }
    }
    return { verificationStatus: "discovered", verificationFailureReason: describeFailure(err) };
  }
}

async function getOverpassResult(bboxKey: string, bbox: GeoBoundingBox, tags: string[]) {
  const cacheKey = `${bboxKey}:${tags.slice().sort().join(",")}`;
  const cached = await prisma.overpassCache.findUnique({ where: { cacheKey } });
  if (cached && Date.now() - cached.fetchedAt.getTime() < OVERPASS_CACHE_TTL_MS) {
    return { elements: cached.response as unknown as OverpassElement[], requestCount: 0, cacheHit: true };
  }

  const result = await queryOverpassPois(bbox, tags);
  await prisma.overpassCache.upsert({
    where: { cacheKey },
    update: { response: result.elements as unknown as object, fetchedAt: new Date() },
    create: { cacheKey, response: result.elements as unknown as object },
  });
  return { ...result, cacheHit: false };
}

/**
 * Runs one Market Discovery scan: geocode the area, query Overpass for the
 * niche's tags (through the cache), normalize + classify + deduplicate
 * candidates, and persist them. Ambiguous matches never auto-merge -- they
 * become a MatchCandidate for a human to resolve (see reviewMatchCandidate).
 */
export async function startMarketScan(input: {
  organizationId: string;
  workspaceId: string;
  actorUserId: string;
  nicheKey: string;
  areaLabel: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.MARKET_DISCOVERY_MANAGE);

  const mapping = NICHE_TAG_MAPPINGS[input.nicheKey];
  if (!mapping) {
    throw new ValidationError(`Unknown niche "${input.nicheKey}". Supported niches: ${Object.keys(NICHE_TAG_MAPPINGS).join(", ")}`);
  }

  const geocode = await geocodeArea(input.areaLabel);

  const scan = await prisma.marketScan.create({
    data: {
      organizationId: input.organizationId,
      workspaceId: input.workspaceId,
      nicheKey: input.nicheKey,
      areaLabel: input.areaLabel,
      minLat: geocode.boundingBox.minLat,
      minLon: geocode.boundingBox.minLon,
      maxLat: geocode.boundingBox.maxLat,
      maxLon: geocode.boundingBox.maxLon,
      status: "running",
      createdByUserId: input.actorUserId,
    },
  });

  try {
    const allTags = [...mapping.reliableTags, ...mapping.ambiguousTags];
    const bboxKey = `${geocode.boundingBox.minLat},${geocode.boundingBox.minLon},${geocode.boundingBox.maxLat},${geocode.boundingBox.maxLon}`;
    const { elements, requestCount, cacheHit } = await getOverpassResult(bboxKey, geocode.boundingBox, allTags);

    const existing = await prisma.discoveredBusiness.findMany({
      where: { organizationId: input.organizationId, nicheKey: input.nicheKey },
    });

    let totalDiscovered = 0;
    for (const element of elements) {
      const tags = element.tags ?? {};
      const name = tags.name;
      if (!name) continue; // an unnamed POI isn't a usable business candidate

      const isAmbiguous = mapping.ambiguousTags.some((t) => {
        const [k, v] = t.split("=");
        return tags[k] === v;
      });
      let classificationEvidence: string | undefined;
      if (isAmbiguous) {
        const classification = await classifyNicheCandidate({
          nicheKey: input.nicheKey,
          nicheDescription: mapping.description,
          businessName: name,
          sourceTags: tags,
        });
        if (!classification.data.isMatch) continue;
        classificationEvidence = classification.data.evidence;
      }

      const address = addressFromTags(tags);
      const phone = tags["contact:phone"] ?? tags.phone;
      const website = tags["contact:website"] ?? tags.website;
      const normalizedNameValue = normalizeName(name);
      const normalizedAddressValue = address ? normalizeAddress(address) : undefined;
      const normalizedPhoneValue = phone ? normalizePhone(phone) : undefined;
      const websiteDomain = website ? websiteDomainOf(website) : undefined;

      const sourceRecord = {
        sourceKey: "osm",
        sourceRecordId: `${element.type}/${element.id}`,
        fetchedAt: new Date().toISOString(),
        rawData: element,
      };

      // Multi-signal dedup against already-discovered businesses for this
      // niche/org: every signal present on both sides must agree to treat
      // these as the same business and merge silently. Any disagreement --
      // or a signal missing on one side -- is a MatchCandidate for a human,
      // never an automatic merge.
      let matched: (typeof existing)[number] | undefined;
      let partial: { candidate: (typeof existing)[number]; matchedSignals: string[]; conflictingSignals: string[] } | undefined;

      for (const candidate of existing) {
        const signals: Array<[string, string | undefined, string | null | undefined]> = [
          ["name", normalizedNameValue, candidate.normalizedName],
          ["address", normalizedAddressValue, candidate.normalizedAddress],
          ["phone", normalizedPhoneValue, candidate.normalizedPhone],
          ["websiteDomain", websiteDomain, candidate.websiteDomain],
        ];
        const matchedSignals: string[] = [];
        const conflictingSignals: string[] = [];
        for (const [key, a, b] of signals) {
          if (a && b) {
            if (a === b) matchedSignals.push(key);
            else conflictingSignals.push(key);
          }
        }
        if (matchedSignals.length === 0) continue;
        if (conflictingSignals.length === 0 && matchedSignals.length === signals.filter(([, a, b]) => a && b).length) {
          matched = candidate;
          break;
        }
        if (!partial && isReviewWorthy(matchedSignals)) partial = { candidate, matchedSignals, conflictingSignals };
      }

      if (matched) {
        // Same business re-discovered (e.g. matched on name+address+website
        // with nothing conflicting): fold this source record into the
        // existing one rather than creating a duplicate row.
        const priorSources = Array.isArray(matched.sourceRecords) ? matched.sourceRecords : [];
        await prisma.discoveredBusiness.update({
          where: { id: matched.id },
          data: { sourceRecords: [...priorSources, sourceRecord] as unknown as object },
        });
        continue;
      }

      // A website found via OSM is enrichment-checked through the existing,
      // SSRF-hardened Prospect Intelligence scanner -- reused unmodified,
      // not reimplemented. A failed check never deletes the candidate or
      // its website field; it only leaves verificationStatus at "discovered"
      // (a site that's temporarily down is not the same claim as "no site"),
      // with a specific reason stored so a reviewer isn't left guessing why.
      let verificationStatus = "discovered";
      let verificationFailureReason: string | undefined;
      if (website) {
        const result = await verifyWebsite(website);
        verificationStatus = result.verificationStatus;
        verificationFailureReason = result.verificationFailureReason;
      }

      const created = await prisma.discoveredBusiness.create({
        data: {
          marketScanId: scan.id,
          organizationId: input.organizationId,
          nicheKey: input.nicheKey,
          name,
          normalizedName: normalizedNameValue,
          address,
          normalizedAddress: normalizedAddressValue,
          phone,
          normalizedPhone: normalizedPhoneValue,
          phoneKnown: Boolean(phone),
          website,
          websiteDomain,
          websiteKnown: Boolean(website),
          verificationStatus,
          verificationFailureReason,
          classificationEvidence,
          sourceRecords: [sourceRecord] as unknown as object,
        },
      });
      existing.push(created);
      totalDiscovered += 1;

      if (partial) {
        await prisma.matchCandidate.create({
          data: {
            organizationId: input.organizationId,
            businessAId: partial.candidate.id,
            businessBId: created.id,
            matchedSignals: partial.matchedSignals,
            conflictingSignals: partial.conflictingSignals,
          },
        });
      }
    }

    await prisma.marketScan.update({
      where: { id: scan.id },
      data: { status: "completed", completedAt: new Date(), totalDiscovered, overpassRequestCount: requestCount, cacheHit },
    });

    await writeAuditLog({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: "market_discovery.scan_completed",
      targetType: "MarketScan",
      targetId: scan.id,
      metadata: { nicheKey: input.nicheKey, areaLabel: input.areaLabel, totalDiscovered, cacheHit },
    });

    return prisma.marketScan.findUniqueOrThrow({ where: { id: scan.id } });
  } catch (err) {
    await prisma.marketScan.update({
      where: { id: scan.id },
      data: { status: "failed", failureReason: err instanceof Error ? err.message : "Unknown error" },
    });
    throw err;
  }
}

export async function listMarketScans(organizationId: string, actorUserId: string) {
  await requireMembership(organizationId, actorUserId);
  return prisma.marketScan.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" } });
}

export async function getMarketScan(organizationId: string, actorUserId: string, scanId: string) {
  await requireMembership(organizationId, actorUserId);
  const scan = await prisma.marketScan.findFirst({
    where: { id: scanId, organizationId },
    include: { businesses: { orderBy: { createdAt: "desc" } } },
  });
  if (!scan) throw new NotFoundError("Market scan not found");
  return scan;
}

export async function listReviewQueue(organizationId: string, actorUserId: string) {
  await requireMembership(organizationId, actorUserId);
  const candidates = await prisma.matchCandidate.findMany({
    where: { organizationId, status: "pending" },
    orderBy: { createdAt: "desc" },
  });
  const businessIds = Array.from(new Set(candidates.flatMap((c) => [c.businessAId, c.businessBId])));
  const businesses = await prisma.discoveredBusiness.findMany({ where: { id: { in: businessIds } } });
  const byId = new Map(businesses.map((b) => [b.id, b]));
  return candidates.map((c) => ({ ...c, businessA: byId.get(c.businessAId), businessB: byId.get(c.businessBId) }));
}

export async function reviewMatchCandidate(input: {
  organizationId: string;
  actorUserId: string;
  matchCandidateId: string;
  decision: "confirmed_merge" | "rejected";
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.MARKET_DISCOVERY_MANAGE);
  const candidate = await prisma.matchCandidate.findFirst({
    where: { id: input.matchCandidateId, organizationId: input.organizationId },
  });
  if (!candidate) throw new NotFoundError("Match candidate not found");

  // A confirmed merge is recorded, not auto-executed as a destructive delete
  // -- both DiscoveredBusiness rows stay intact and queryable; a future
  // phase can add the actual merge/consolidation step once this review
  // signal has been used for a while.
  return prisma.matchCandidate.update({
    where: { id: input.matchCandidateId },
    data: { status: input.decision, reviewedByUserId: input.actorUserId, reviewedAt: new Date() },
  });
}

export async function markBusinessVerified(input: {
  organizationId: string;
  actorUserId: string;
  businessId: string;
  verificationStatus: "website_verified" | "contact_verified" | "manually_confirmed";
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.MARKET_DISCOVERY_MANAGE);
  const business = await prisma.discoveredBusiness.findFirst({
    where: { id: input.businessId, organizationId: input.organizationId },
  });
  if (!business) throw new NotFoundError("Discovered business not found");

  return prisma.discoveredBusiness.update({
    where: { id: input.businessId },
    data: { verificationStatus: input.verificationStatus },
  });
}
