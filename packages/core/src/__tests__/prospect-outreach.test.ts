import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@growthpilot/db";
import { createUser } from "../users";
import { createOrganizationWithOwner } from "../organizations";
import { createWorkspace } from "../workspaces";
import { createProspect } from "../prospects";
import { generateAuditForProspect } from "../prospect-audit";
import { generateOutreachForProspect, updateProspectOutreach } from "../prospect-outreach";
import { ForbiddenError, ValidationError } from "../errors";

// Phase 6 exit criteria: outreach content must (a) actually be produced by a
// real AI call grounded in a real, already-generated audit (no mocked
// "success"), (b) refuse to generate before an audit exists rather than
// fabricating content from nothing, and (c) remain fully user-editable
// after generation without another AI call.
const suffix = Date.now().toString(36);

describe("prospect intelligence: outreach generation", () => {
  let owner: { id: string };
  let outsider: { id: string };
  let org: { id: string };
  let workspaceId: string;

  beforeAll(async () => {
    owner = await createUser({
      email: `prospect-outreach-${suffix}@test.growthpilot.local`,
      password: "password123",
      name: "Prospect Outreach Owner",
    });
    outsider = await createUser({
      email: `prospect-outreach-outsider-${suffix}@test.growthpilot.local`,
      password: "password123",
      name: "Outsider",
    });
    org = await createOrganizationWithOwner({ name: `Prospect Outreach Org ${suffix}`, ownerUserId: owner.id });
    const workspace = await createWorkspace({ organizationId: org.id, actorUserId: owner.id, name: "Launch" });
    workspaceId = workspace.id;
  });

  afterAll(async () => {
    if (org?.id) await prisma.organization.delete({ where: { id: org.id } }).catch(() => undefined);
    if (owner?.id) await prisma.user.delete({ where: { id: owner.id } }).catch(() => undefined);
    if (outsider?.id) await prisma.user.delete({ where: { id: outsider.id } }).catch(() => undefined);
  });

  it(
    "refuses to generate outreach before an audit exists",
    async () => {
      const prospect = await createProspect({
        organizationId: org.id,
        workspaceId,
        actorUserId: owner.id,
        businessWebsite: "https://example.net/",
      });

      await expect(
        generateOutreachForProspect({ organizationId: org.id, actorUserId: owner.id, prospectId: prospect.id }),
      ).rejects.toThrow(ValidationError);
    },
    20000,
  );

  it(
    "rejects outreach generation from a user who is not a member of the organization",
    async () => {
      const prospect = await createProspect({
        organizationId: org.id,
        workspaceId,
        actorUserId: owner.id,
        businessWebsite: "https://example.com/",
      });

      await expect(
        generateOutreachForProspect({ organizationId: org.id, actorUserId: outsider.id, prospectId: prospect.id }),
      ).rejects.toThrow(ForbiddenError);
    },
    20000,
  );

  it(
    "generates outreach grounded in a real audit, then lets the user edit it without another AI call",
    async () => {
      const prospect = await createProspect({
        organizationId: org.id,
        workspaceId,
        actorUserId: owner.id,
        businessWebsite: "https://example.com/",
        businessName: "Example Test Business",
        industry: "General",
        targetService: "SEO Optimization",
      });

      await generateAuditForProspect({ organizationId: org.id, actorUserId: owner.id, prospectId: prospect.id });

      const outreach = await generateOutreachForProspect({
        organizationId: org.id,
        actorUserId: owner.id,
        prospectId: prospect.id,
      });

      for (const field of ["coldEmailSubject", "coldEmailBody", "linkedinMessage", "videoScript", "salesPitch"] as const) {
        expect(typeof outreach[field]).toBe("string");
        expect(outreach[field].length).toBeGreaterThan(0);
        expect(outreach[field]).not.toContain("—");
        expect(outreach[field]).not.toContain("–");
      }

      const edited = await updateProspectOutreach({
        organizationId: org.id,
        actorUserId: owner.id,
        prospectId: prospect.id,
        coldEmailSubject: "A manually edited subject line",
      });

      expect(edited.coldEmailSubject).toBe("A manually edited subject line");
      // Fields not passed to the edit must be left untouched, not wiped.
      expect(edited.coldEmailBody).toBe(outreach.coldEmailBody);
      expect(edited.linkedinMessage).toBe(outreach.linkedinMessage);
    },
    90000,
  );

  it(
    "refuses to save edits before any outreach has been generated",
    async () => {
      const prospect = await createProspect({
        organizationId: org.id,
        workspaceId,
        actorUserId: owner.id,
        businessWebsite: "https://example.org/",
      });

      await expect(
        updateProspectOutreach({
          organizationId: org.id,
          actorUserId: owner.id,
          prospectId: prospect.id,
          coldEmailSubject: "Should not be possible",
        }),
      ).rejects.toThrow();
    },
    20000,
  );
});
