import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@growthpilot/db";
import { createUser } from "../users";
import { createOrganizationWithOwner } from "../organizations";
import { createWorkspace } from "../workspaces";
import { createProspect, addProspectToCrm } from "../prospects";
import { ForbiddenError, ValidationError } from "../errors";

// Phase 7 exit criteria: "Add to CRM" must (a) actually create a real Lead
// row linked back to the prospect (no fake success), (b) refuse a second
// add for the same prospect rather than creating a duplicate lead, and (c)
// refuse an invalid email rather than writing garbage into the CRM.
const suffix = Date.now().toString(36);

describe("prospect intelligence: add to CRM", () => {
  let owner: { id: string };
  let outsider: { id: string };
  let org: { id: string };
  let workspaceId: string;

  beforeAll(async () => {
    owner = await createUser({
      email: `prospect-crm-${suffix}@test.growthpilot.local`,
      password: "password123",
      name: "Prospect CRM Owner",
    });
    outsider = await createUser({
      email: `prospect-crm-outsider-${suffix}@test.growthpilot.local`,
      password: "password123",
      name: "Outsider",
    });
    org = await createOrganizationWithOwner({ name: `Prospect CRM Org ${suffix}`, ownerUserId: owner.id });
    const workspace = await createWorkspace({ organizationId: org.id, actorUserId: owner.id, name: "Launch" });
    workspaceId = workspace.id;
  });

  afterAll(async () => {
    if (org?.id) await prisma.organization.delete({ where: { id: org.id } }).catch(() => undefined);
    if (owner?.id) await prisma.user.delete({ where: { id: owner.id } }).catch(() => undefined);
    if (outsider?.id) await prisma.user.delete({ where: { id: outsider.id } }).catch(() => undefined);
  });

  it("rejects an invalid email", async () => {
    const prospect = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "https://example.com/",
    });

    await expect(
      addProspectToCrm({
        organizationId: org.id,
        actorUserId: owner.id,
        prospectId: prospect.id,
        email: "not-an-email",
      }),
    ).rejects.toThrow(ValidationError);
  });

  it("rejects a user who is not a member of the organization", async () => {
    const prospect = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "https://example.org/",
    });

    await expect(
      addProspectToCrm({
        organizationId: org.id,
        actorUserId: outsider.id,
        prospectId: prospect.id,
        email: "contact@example.org",
      }),
    ).rejects.toThrow(ForbiddenError);
  });

  it("creates a real Lead linked to the prospect, and refuses to add the same prospect twice", async () => {
    const prospect = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "https://example.net/",
      businessName: "Example Net Business",
    });

    const lead = await addProspectToCrm({
      organizationId: org.id,
      actorUserId: owner.id,
      prospectId: prospect.id,
      email: "Contact@Example.NET",
    });

    expect(lead.prospectId).toBe(prospect.id);
    expect(lead.organizationId).toBe(org.id);
    expect(lead.workspaceId).toBe(workspaceId);
    expect(lead.email).toBe("contact@example.net");
    expect(lead.name).toBe("Example Net Business");
    expect(lead.status).toBe("new");

    const storedLead = await prisma.lead.findUnique({ where: { id: lead.id } });
    expect(storedLead).not.toBeNull();

    await expect(
      addProspectToCrm({
        organizationId: org.id,
        actorUserId: owner.id,
        prospectId: prospect.id,
        email: "someone-else@example.net",
      }),
    ).rejects.toThrow(ValidationError);
  });
});
