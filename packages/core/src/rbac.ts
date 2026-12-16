import { prisma } from "@growthpilot/db";
import { ForbiddenError } from "./errors";
import { DEFAULT_ROLE_PERMISSIONS, type PermissionKey, type SystemRoleName } from "./permissions";

/**
 * The single tenant-isolation checkpoint every service function must call
 * before touching organization-scoped data. It is not enough that a Prisma
 * query filters by organizationId — the caller must also be proven to be a
 * member of that exact organization with the required permission, server
 * side, every time. Never trust organizationId from client input alone.
 */
export async function requirePermission(
  organizationId: string,
  actorUserId: string,
  permission: PermissionKey,
): Promise<{ memberId: string; roleId: string }> {
  const membership = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId: actorUserId } },
    include: { role: { include: { permissions: { include: { permission: true } } } } },
  });

  if (!membership) {
    throw new ForbiddenError("User is not a member of this organization");
  }

  const hasPermission = membership.role.permissions.some(
    (rp) => rp.permission.key === permission,
  );

  if (hasPermission) {
    return { memberId: membership.id, roleId: membership.roleId };
  }

  // Self-healing for permission keys added after an organization's roles were
  // already seeded (seedSystemRoles only runs once, at org creation): a
  // built-in system role is always supposed to carry everything
  // DEFAULT_ROLE_PERMISSIONS says it should, so grant it here rather than
  // requiring a one-off migration script for every org created before this
  // permission existed. Never grants anything beyond that declared default,
  // and never touches a custom (non-system) role.
  const roleName = membership.role.name as SystemRoleName;
  const shouldHavePermission =
    membership.role.isSystem && DEFAULT_ROLE_PERMISSIONS[roleName]?.includes(permission);

  if (!shouldHavePermission) {
    throw new ForbiddenError(`Missing permission: ${permission}`);
  }

  const permissionRow = await prisma.permission.upsert({
    where: { key: permission },
    update: {},
    create: { key: permission, description: permission },
  });
  await prisma.rolePermission.upsert({
    where: { roleId_permissionId: { roleId: membership.roleId, permissionId: permissionRow.id } },
    update: {},
    create: { roleId: membership.roleId, permissionId: permissionRow.id },
  });

  return { memberId: membership.id, roleId: membership.roleId };
}

/** Looser check used for read paths that only need org membership, no specific permission. */
export async function requireMembership(
  organizationId: string,
  actorUserId: string,
): Promise<{ memberId: string; roleId: string }> {
  const membership = await prisma.organizationMember.findUnique({
    where: { organizationId_userId: { organizationId, userId: actorUserId } },
  });

  if (!membership) {
    throw new ForbiddenError("User is not a member of this organization");
  }

  return { memberId: membership.id, roleId: membership.roleId };
}
