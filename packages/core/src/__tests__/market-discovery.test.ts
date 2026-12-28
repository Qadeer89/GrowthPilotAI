import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@growthpilot/db";
import { createUser } from "../users";
import { createOrganizationWithOwner } from "../organizations";
import { createWorkspace } from "../workspaces";
import { startMarketScan, listReviewQueue, reviewMatchCandidate, listMarketScans, isReviewWorthy } from "../market-discovery";
import { ForbiddenError, ValidationError, NotFoundError } from "../errors";

const suffix = Date.now().toString(36);

describe("isReviewWorthy (review-queue noise fix)", () => {
  it("suppresses a name-only match -- common chain names like Great Clips flooded the queue with false positives in the Dallas PoC", () => {
    expect(isReviewWorthy(["name"])).toBe(false);
  });

  it("keeps an address-only, phone-only, or websiteDomain-only match -- those are strong coincidences worth a human look", () => {
    expect(isReviewWorthy(["address"])).toBe(true);
    expect(isReviewWorthy(["phone"])).toBe(true);
    expect(isReviewWorthy(["websiteDomain"])).toBe(true);
  });

  it("keeps any match with 2+ agreeing signals, even if name is one of them", () => {
    expect(isReviewWorthy(["name", "address"])).toBe(true);
  });
});

describe("market discovery", () => {
  let owner: { id: string };
  let outsider: { id: string };
  let org: { id: string };
  let workspaceId: string;

  beforeAll(async () => {
    owner = await createUser({
      email: `market-discovery-${suffix}@test.growthpilot.local`,
      password: "password123",
      name: "Market Discovery Owner",
    });
    outsider = await createUser({
      email: `market-discovery-outsider-${suffix}@test.growthpilot.local`,
      password: "password123",
      name: "Outsider",
    });
    org = await createOrganizationWithOwner({ name: `Market Discovery Org ${suffix}`, ownerUserId: owner.id });
    const workspace = await createWorkspace({ organizationId: org.id, actorUserId: owner.id, name: "Launch" });
    workspaceId = workspace.id;
  });

  afterAll(async () => {
    if (org?.id) await prisma.organization.delete({ where: { id: org.id } }).catch(() => undefined);
    if (owner?.id) await prisma.user.delete({ where: { id: owner.id } }).catch(() => undefined);
    if (outsider?.id) await prisma.user.delete({ where: { id: outsider.id } }).catch(() => undefined);
  });

  it("rejects an unknown niche before any network call", async () => {
    await expect(
      startMarketScan({
        organizationId: org.id,
        workspaceId,
        actorUserId: owner.id,
        nicheKey: "not-a-real-niche",
        areaLabel: "Dallas, TX",
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("rejects a non-member of the organization", async () => {
    await expect(
      startMarketScan({
        organizationId: org.id,
        workspaceId,
        actorUserId: outsider.id,
        nicheKey: "barbershop",
        areaLabel: "Dallas, TX",
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("sends a partial-signal match to the review queue instead of auto-merging, and the owner can resolve it", async () => {
    const scan = await prisma.marketScan.create({
      data: {
        organizationId: org.id,
        workspaceId,
        nicheKey: "barbershop",
        areaLabel: "Test City, TX",
        minLat: 0,
        minLon: 0,
        maxLat: 1,
        maxLon: 1,
        status: "completed",
        createdByUserId: owner.id,
      },
    });

    const businessA = await prisma.discoveredBusiness.create({
      data: {
        marketScanId: scan.id,
        organizationId: org.id,
        nicheKey: "barbershop",
        name: "Test Barbershop",
        normalizedName: "test barbershop",
        address: "100 Main St",
        normalizedAddress: "100 main st",
        phoneKnown: false,
        websiteKnown: false,
        sourceRecords: [],
      },
    });
    const businessB = await prisma.discoveredBusiness.create({
      data: {
        marketScanId: scan.id,
        organizationId: org.id,
        nicheKey: "barbershop",
        name: "Test Barbershop",
        normalizedName: "test barbershop",
        address: "200 Other St",
        normalizedAddress: "200 other st",
        phoneKnown: false,
        websiteKnown: false,
        sourceRecords: [],
      },
    });
    const candidate = await prisma.matchCandidate.create({
      data: {
        organizationId: org.id,
        businessAId: businessA.id,
        businessBId: businessB.id,
        matchedSignals: ["name"],
        conflictingSignals: ["address"],
      },
    });

    const queue = await listReviewQueue(org.id, owner.id);
    expect(queue.some((c) => c.id === candidate.id)).toBe(true);
    const found = queue.find((c) => c.id === candidate.id)!;
    expect(found.businessA?.id).toBe(businessA.id);
    expect(found.businessB?.id).toBe(businessB.id);

    const resolved = await reviewMatchCandidate({
      organizationId: org.id,
      actorUserId: owner.id,
      matchCandidateId: candidate.id,
      decision: "rejected",
    });
    expect(resolved.status).toBe("rejected");

    const queueAfter = await listReviewQueue(org.id, owner.id);
    expect(queueAfter.some((c) => c.id === candidate.id)).toBe(false);

    // Resolving never deletes either underlying business record.
    const stillA = await prisma.discoveredBusiness.findUnique({ where: { id: businessA.id } });
    const stillB = await prisma.discoveredBusiness.findUnique({ where: { id: businessB.id } });
    expect(stillA).not.toBeNull();
    expect(stillB).not.toBeNull();
  });

  it("throws NotFoundError for a match candidate outside the caller's organization", async () => {
    await expect(
      reviewMatchCandidate({
        organizationId: org.id,
        actorUserId: owner.id,
        matchCandidateId: "not-a-real-id",
        decision: "rejected",
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it.runIf(Boolean(process.env.MARKET_DISCOVERY_CONTACT_EMAIL))(
    "runs a real end-to-end scan against OpenStreetMap for one city/niche (PoC validation)",
    async () => {
      const scan = await startMarketScan({
        organizationId: org.id,
        workspaceId,
        actorUserId: owner.id,
        nicheKey: "barbershop",
        areaLabel: "Dallas, TX",
      });

      expect(scan.status).toBe("completed");
      expect(scan.totalDiscovered).toBeGreaterThanOrEqual(0);

      const scans = await listMarketScans(org.id, owner.id);
      expect(scans.some((s) => s.id === scan.id)).toBe(true);
    },
    420000,
  );
});
