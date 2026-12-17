import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@growthpilot/db";
import { createUser } from "../users";
import { createOrganizationWithOwner } from "../organizations";
import { createWorkspace } from "../workspaces";
import { createProspect } from "../prospects";
import { generateAuditForProspect, updateProspectAudit } from "../prospect-audit";
import { ForbiddenError, NotFoundError, ValidationError } from "../errors";

// Spec requires an "Edit Audit" action distinct from regenerating it -- the
// agency must be able to correct the AI's own scores/text by hand.
const suffix = Date.now().toString(36);

describe("prospect intelligence: edit audit", () => {
  let owner: { id: string };
  let outsider: { id: string };
  let org: { id: string };
  let workspaceId: string;

  beforeAll(async () => {
    owner = await createUser({
      email: `prospect-audit-edit-${suffix}@test.growthpilot.local`,
      password: "password123",
      name: "Audit Edit Owner",
    });
    outsider = await createUser({
      email: `prospect-audit-edit-outsider-${suffix}@test.growthpilot.local`,
      password: "password123",
      name: "Outsider",
    });
    org = await createOrganizationWithOwner({ name: `Audit Edit Org ${suffix}`, ownerUserId: owner.id });
    const workspace = await createWorkspace({ organizationId: org.id, actorUserId: owner.id, name: "Launch" });
    workspaceId = workspace.id;
  });

  afterAll(async () => {
    if (org?.id) await prisma.organization.delete({ where: { id: org.id } }).catch(() => undefined);
    if (owner?.id) await prisma.user.delete({ where: { id: owner.id } }).catch(() => undefined);
    if (outsider?.id) await prisma.user.delete({ where: { id: outsider.id } }).catch(() => undefined);
  });

  it("refuses to edit an audit that doesn't exist yet", async () => {
    const prospect = await createProspect({
      organizationId: org.id,
      workspaceId,
      actorUserId: owner.id,
      businessWebsite: "https://example.net/",
    });

    await expect(
      updateProspectAudit({
        organizationId: org.id,
        actorUserId: owner.id,
        prospectId: prospect.id,
        overallScore: 50,
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it(
    "lets the owner correct a real audit's scores and text, clamps out-of-range scores, and rejects a bad priority",
    async () => {
      const prospect = await createProspect({
        organizationId: org.id,
        workspaceId,
        actorUserId: owner.id,
        businessWebsite: "https://example.com/",
        businessName: "Example Edit Business",
      });

      await generateAuditForProspect({ organizationId: org.id, actorUserId: owner.id, prospectId: prospect.id });

      const edited = await updateProspectAudit({
        organizationId: org.id,
        actorUserId: owner.id,
        prospectId: prospect.id,
        businessDescription: "Manually corrected description.",
        overallScore: 500,
        qualificationReason: "Manually corrected reason.",
        qualificationPriority: "high",
      });

      expect(edited.businessDescription).toBe("Manually corrected description.");
      expect(edited.overallScore).toBe(100);
      expect(edited.qualificationReason).toBe("Manually corrected reason.");
      expect(edited.qualificationPriority).toBe("high");

      await expect(
        updateProspectAudit({
          organizationId: org.id,
          actorUserId: owner.id,
          prospectId: prospect.id,
          qualificationPriority: "urgent",
        }),
      ).rejects.toThrow(ValidationError);

      await expect(
        updateProspectAudit({
          organizationId: org.id,
          actorUserId: outsider.id,
          prospectId: prospect.id,
          overallScore: 1,
        }),
      ).rejects.toThrow(ForbiddenError);
    },
    60000,
  );
});
