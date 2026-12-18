import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@growthpilot/db";
import { createUser } from "../users";
import { createOrganizationWithOwner } from "../organizations";
import { createWorkspace } from "../workspaces";
import { createProspect, researchProspectWebsite, getProspect, listProspects, updateProspectWebsite } from "../prospects";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors";

// Phase 8 exit criteria for the Prospect Intelligence spec's own test list:
// invalid URL, duplicate prospects, unreachable website / failed research
// jobs, and workspace isolation must all be covered -- not just the happy
// path already exercised by prospect-audit.test.ts and prospect-crm.test.ts.
const suffix = Date.now().toString(36);

describe("prospect intelligence: prospect lifecycle", () => {
  let owner: { id: string };
  let outsider: { id: string };
  let org: { id: string };
  let otherOrg: { id: string };
  let workspaceId: string;

  beforeAll(async () => {
    owner = await createUser({
      email: `prospects-core-${suffix}@test.growthpilot.local`,
      password: "password123",
      name: "Prospects Core Owner",
    });
    outsider = await createUser({
      email: `prospects-core-outsider-${suffix}@test.growthpilot.local`,
      password: "password123",
      name: "Outsider",
    });
    org = await createOrganizationWithOwner({ name: `Prospects Core Org ${suffix}`, ownerUserId: owner.id });
    otherOrg = await createOrganizationWithOwner({ name: `Prospects Core Other Org ${suffix}`, ownerUserId: outsider.id });
    const workspace = await createWorkspace({ organizationId: org.id, actorUserId: owner.id, name: "Launch" });
    workspaceId = workspace.id;
  });

  afterAll(async () => {
    if (org?.id) await prisma.organization.delete({ where: { id: org.id } }).catch(() => undefined);
    if (otherOrg?.id) await prisma.organization.delete({ where: { id: otherOrg.id } }).catch(() => undefined);
    if (owner?.id) await prisma.user.delete({ where: { id: owner.id } }).catch(() => undefined);
    if (outsider?.id) await prisma.user.delete({ where: { id: outsider.id } }).catch(() => undefined);
  });

  it("rejects a malformed website URL rather than creating a prospect from garbage input", async () => {
    await expect(
      createProspect({
        organizationId: org.id,
        workspaceId,
        actorUserId: owner.id,
        businessWebsite: "not a url at all",
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("deduplicates prospects by normalized website instead of creating a second record", async () => {
    const first = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "https://Example-Dedup-Test.com/",
      businessName: "First submission",
    });

    const second = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "http://www.example-dedup-test.com",
      businessName: "Second submission, should be ignored",
    });

    expect(second.id).toBe(first.id);
    expect(second.businessName).toBe("First submission");

    const count = await prisma.prospect.count({
      where: { organizationId: org.id, normalizedWebsite: "example-dedup-test.com" },
    });
    expect(count).toBe(1);
  });

  it(
    "marks the prospect as failed with a reason when the website cannot be reached, and leaves it in that state",
    async () => {
      const prospect = await createProspect({
        organizationId: org.id,
        workspaceId,
        actorUserId: owner.id,
        businessWebsite: "https://this-domain-should-not-resolve-growthpilot-test.invalid/",
      });

      await expect(
        researchProspectWebsite(org.id, owner.id, prospect.id),
      ).rejects.toThrow();

      const updated = await prisma.prospect.findUniqueOrThrow({ where: { id: prospect.id } });
      expect(updated.status).toBe("failed");
      expect(updated.failureReason).toBeTruthy();
    },
    30000,
  );

  it("stores a schemeless website (typed without http/https) as an absolute URL, so the scanner can fetch it", async () => {
    const prospect = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "schemeless-test.com",
    });

    expect(prospect.businessWebsite.startsWith("https://")).toBe(true);
    expect(() => new URL(prospect.businessWebsite)).not.toThrow();
  });

  it("lets the owner correct a bad website on a stuck prospect and resets it back to pending", async () => {
    const prospect = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "https://this-domain-should-not-resolve-growthpilot-test-2.invalid/",
    });
    await expect(researchProspectWebsite(org.id, owner.id, prospect.id)).rejects.toThrow();
    const failed = await prisma.prospect.findUniqueOrThrow({ where: { id: prospect.id } });
    expect(failed.status).toBe("failed");

    const fixed = await updateProspectWebsite({
      organizationId: org.id,
      actorUserId: owner.id,
      prospectId: prospect.id,
      businessWebsite: "example-fixed-website-test.com",
      businessName: "Corrected Name",
    });

    expect(fixed.status).toBe("pending");
    expect(fixed.failureReason).toBeNull();
    expect(fixed.businessName).toBe("Corrected Name");
    expect(fixed.normalizedWebsite).toBe("example-fixed-website-test.com");
  });

  it("refuses to update a prospect's website to one already used by another prospect in the org", async () => {
    const first = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "https://clash-target-test.com",
    });
    const second = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "https://clash-source-test.com",
    });

    await expect(
      updateProspectWebsite({
        organizationId: org.id,
        actorUserId: owner.id,
        prospectId: second.id,
        businessWebsite: "https://clash-target-test.com",
      }),
    ).rejects.toThrow(ValidationError);
    void first;
  });

  it("throws NotFoundError when researching a prospect id that does not belong to the organization", async () => {
    const prospect = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "https://example-isolation-test.com/",
    });

    await expect(researchProspectWebsite(otherOrg.id, outsider.id, prospect.id)).rejects.toThrow(NotFoundError);
  });

  it("keeps prospects workspace/organization-isolated: a non-member cannot list or fetch another org's prospects", async () => {
    const prospect = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "https://example-isolation-test-2.com/",
    });

    await expect(getProspect(org.id, outsider.id, prospect.id)).rejects.toThrow(ForbiddenError);

    const otherOrgProspects = await listProspects(otherOrg.id, outsider.id);
    expect(otherOrgProspects.find((p) => p.id === prospect.id)).toBeUndefined();
  });
});
