import crypto from "node:crypto";
import { prisma } from "@growthpilot/db";
import {
  buildLinkedInAuthorizationUrl,
  exchangeLinkedInCode,
  fetchLinkedInIdentity,
  publishLinkedInTextPost,
  buildFacebookAuthorizationUrl,
  listFacebookPages,
  publishFacebookPagePost,
  publishFacebookPageVideo,
  buildInstagramAuthorizationUrl,
  listInstagramAccounts,
  publishInstagramPost,
  buildXAuthorizationUrl,
  exchangeXCode,
  fetchXIdentity,
  publishXPost,
  publishXVideoPost,
  publishLinkedInVideoPost,
  buildYouTubeAuthorizationUrl,
  exchangeYouTubeCode,
  refreshYouTubeAccessToken,
  fetchYouTubeChannel,
  publishYouTubeVideo,
} from "@growthpilot/integrations";
import { requireMembership, requirePermission } from "./rbac";
import { PERMISSIONS } from "./permissions";
import { writeAuditLog } from "./audit";
import { NotFoundError, ConflictError } from "./errors";
import { encryptSecret, decryptSecret } from "./crypto";
import { getPublicAssetUrl } from "./asset-links";

export function getLinkedInAuthorizationUrl(state: string): string {
  return buildLinkedInAuthorizationUrl(state);
}

export function getFacebookAuthorizationUrl(state: string): string {
  return buildFacebookAuthorizationUrl(state);
}

export function getXAuthorizationUrl(state: string, codeChallenge: string): string {
  return buildXAuthorizationUrl(state, codeChallenge);
}

export function getInstagramAuthorizationUrl(state: string): string {
  return buildInstagramAuthorizationUrl(state);
}

export function getYouTubeAuthorizationUrl(state: string): string {
  return buildYouTubeAuthorizationUrl(state);
}

// Access tokens expire in ~1hr; uploads need a refresh token stored up
// front (same requirement as Google Ads -- same Google OAuth family).
export async function connectYouTubeAccount(input: {
  organizationId: string;
  actorUserId: string;
  code: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.ORG_MANAGE_INTEGRATIONS);

  const token = await exchangeYouTubeCode(input.code);
  if (!token.refreshToken) {
    throw new ConflictError(
      "Google did not return a refresh token. Disconnect this app's access at myaccount.google.com/permissions and try connecting again.",
    );
  }

  const channel = await fetchYouTubeChannel(token.accessToken);

  const account = await prisma.connectedAccount.upsert({
    where: {
      organizationId_provider_providerAccountId: {
        organizationId: input.organizationId,
        provider: "youtube",
        providerAccountId: channel.channelId,
      },
    },
    create: {
      organizationId: input.organizationId,
      provider: "youtube",
      providerAccountId: channel.channelId,
      displayName: channel.title,
      status: "connected",
      connectedByUserId: input.actorUserId,
    },
    update: { status: "connected", displayName: channel.title },
  });

  const expiresAt = new Date(Date.now() + token.expiresInSeconds * 1000);
  await prisma.oAuthToken.upsert({
    where: { connectedAccountId: account.id },
    create: {
      connectedAccountId: account.id,
      accessTokenEncrypted: encryptSecret(token.accessToken),
      refreshTokenEncrypted: encryptSecret(token.refreshToken),
      scope: "https://www.googleapis.com/auth/youtube.upload",
      expiresAt,
    },
    update: {
      accessTokenEncrypted: encryptSecret(token.accessToken),
      refreshTokenEncrypted: encryptSecret(token.refreshToken),
      expiresAt,
    },
  });

  await writeAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    action: "integration.connected",
    targetType: "ConnectedAccount",
    targetId: account.id,
    metadata: { provider: "youtube", channelId: channel.channelId },
  });

  return account;
}

// A Facebook user can manage multiple Pages; each Page becomes its own
// ConnectedAccount (its own token, its own publish target) rather than
// forcing a single-Page choice during connect.
export async function connectFacebookPages(input: {
  organizationId: string;
  actorUserId: string;
  code: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.ORG_MANAGE_INTEGRATIONS);

  const pages = await listFacebookPages(input.code);
  if (pages.length === 0) {
    throw new ConflictError("No Facebook Pages found for this account. You need to manage at least one Page.");
  }

  const accounts = [];
  // Meta's long-lived Page tokens don't carry their own expiry; 60 days
  // matches the practical lifetime of the long-lived user token they were
  // minted from, after which reconnecting is the safe default.
  const expiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

  for (const page of pages) {
    const account = await prisma.connectedAccount.upsert({
      where: {
        organizationId_provider_providerAccountId: {
          organizationId: input.organizationId,
          provider: "facebook",
          providerAccountId: page.pageId,
        },
      },
      create: {
        organizationId: input.organizationId,
        provider: "facebook",
        providerAccountId: page.pageId,
        displayName: page.name,
        status: "connected",
        connectedByUserId: input.actorUserId,
      },
      update: { status: "connected", displayName: page.name },
    });

    await prisma.oAuthToken.upsert({
      where: { connectedAccountId: account.id },
      create: {
        connectedAccountId: account.id,
        accessTokenEncrypted: encryptSecret(page.accessToken),
        scope: "pages_manage_posts",
        expiresAt,
      },
      update: { accessTokenEncrypted: encryptSecret(page.accessToken), expiresAt },
    });

    await writeAuditLog({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: "integration.connected",
      targetType: "ConnectedAccount",
      targetId: account.id,
    });

    accounts.push(account);
  }

  return accounts;
}

/** Same account-discovery shape as connectFacebookPages, for the linked Instagram accounts instead. */
export async function connectInstagramAccounts(input: {
  organizationId: string;
  actorUserId: string;
  code: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.ORG_MANAGE_INTEGRATIONS);

  const igAccounts = await listInstagramAccounts(input.code);
  if (igAccounts.length === 0) {
    throw new ConflictError(
      "No Instagram professional account found. Link an Instagram Business/Creator account to one of your Facebook Pages first.",
    );
  }

  const accounts = [];
  const expiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

  for (const ig of igAccounts) {
    const account = await prisma.connectedAccount.upsert({
      where: {
        organizationId_provider_providerAccountId: {
          organizationId: input.organizationId,
          provider: "instagram",
          providerAccountId: ig.igUserId,
        },
      },
      create: {
        organizationId: input.organizationId,
        provider: "instagram",
        providerAccountId: ig.igUserId,
        displayName: ig.username,
        status: "connected",
        connectedByUserId: input.actorUserId,
      },
      update: { status: "connected", displayName: ig.username },
    });

    await prisma.oAuthToken.upsert({
      where: { connectedAccountId: account.id },
      create: {
        connectedAccountId: account.id,
        accessTokenEncrypted: encryptSecret(ig.pageAccessToken),
        scope: "instagram_content_publish",
        expiresAt,
      },
      update: { accessTokenEncrypted: encryptSecret(ig.pageAccessToken), expiresAt },
    });

    await writeAuditLog({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: "integration.connected",
      targetType: "ConnectedAccount",
      targetId: account.id,
    });

    accounts.push(account);
  }

  return accounts;
}

export async function connectXAccount(input: {
  organizationId: string;
  actorUserId: string;
  code: string;
  codeVerifier: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.ORG_MANAGE_INTEGRATIONS);

  const token = await exchangeXCode(input.code, input.codeVerifier);
  const identity = await fetchXIdentity(token.accessToken);

  const account = await prisma.connectedAccount.upsert({
    where: {
      organizationId_provider_providerAccountId: {
        organizationId: input.organizationId,
        provider: "x",
        providerAccountId: identity.userId,
      },
    },
    create: {
      organizationId: input.organizationId,
      provider: "x",
      providerAccountId: identity.userId,
      displayName: identity.username,
      status: "connected",
      connectedByUserId: input.actorUserId,
    },
    update: { status: "connected", displayName: identity.username },
  });

  const expiresAt = new Date(Date.now() + token.expiresInSeconds * 1000);
  await prisma.oAuthToken.upsert({
    where: { connectedAccountId: account.id },
    create: {
      connectedAccountId: account.id,
      accessTokenEncrypted: encryptSecret(token.accessToken),
      scope: token.scope,
      expiresAt,
    },
    update: { accessTokenEncrypted: encryptSecret(token.accessToken), scope: token.scope, expiresAt },
  });

  await writeAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    action: "integration.connected",
    targetType: "ConnectedAccount",
    targetId: account.id,
  });

  return account;
}

export async function connectLinkedInAccount(input: {
  organizationId: string;
  actorUserId: string;
  code: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.ORG_MANAGE_INTEGRATIONS);

  const token = await exchangeLinkedInCode(input.code);
  const identity = await fetchLinkedInIdentity(token.accessToken);

  const account = await prisma.connectedAccount.upsert({
    where: {
      organizationId_provider_providerAccountId: {
        organizationId: input.organizationId,
        provider: "linkedin",
        providerAccountId: identity.memberId,
      },
    },
    create: {
      organizationId: input.organizationId,
      provider: "linkedin",
      providerAccountId: identity.memberId,
      displayName: identity.name,
      status: "connected",
      connectedByUserId: input.actorUserId,
    },
    update: { status: "connected", displayName: identity.name },
  });

  const expiresAt = new Date(Date.now() + token.expiresInSeconds * 1000);
  await prisma.oAuthToken.upsert({
    where: { connectedAccountId: account.id },
    create: {
      connectedAccountId: account.id,
      accessTokenEncrypted: encryptSecret(token.accessToken),
      scope: token.scope,
      expiresAt,
    },
    update: { accessTokenEncrypted: encryptSecret(token.accessToken), scope: token.scope, expiresAt },
  });

  await writeAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    action: "integration.connected",
    targetType: "ConnectedAccount",
    targetId: account.id,
  });

  return account;
}

export async function disconnectConnectedAccount(input: {
  organizationId: string;
  connectedAccountId: string;
  actorUserId: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.ORG_MANAGE_INTEGRATIONS);

  const account = await prisma.connectedAccount.findFirst({
    where: { id: input.connectedAccountId, organizationId: input.organizationId },
  });
  if (!account) throw new NotFoundError("Connected account not found in this organization");

  await prisma.connectedAccount.update({ where: { id: account.id }, data: { status: "disconnected" } });

  await writeAuditLog({
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    action: "integration.disconnected",
    targetType: "ConnectedAccount",
    targetId: account.id,
  });
}

export async function listConnectedAccounts(organizationId: string, actorUserId: string) {
  await requireMembership(organizationId, actorUserId);
  return prisma.connectedAccount.findMany({ where: { organizationId }, orderBy: { createdAt: "desc" } });
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function doPublish(
  account: { provider: string; providerAccountId: string; displayName: string | null },
  accessTokenEncrypted: string,
  text: string,
) {
  const accessToken = decryptSecret(accessTokenEncrypted);

  switch (account.provider) {
    case "linkedin": {
      const result = await publishLinkedInTextPost({ accessToken, memberId: account.providerAccountId, text });
      return { postUrn: result.postUrn, postUrl: result.postUrl };
    }
    case "facebook": {
      const result = await publishFacebookPagePost({
        pageId: account.providerAccountId,
        pageAccessToken: accessToken,
        text,
      });
      return { postUrn: result.postId, postUrl: result.postUrl };
    }
    case "x": {
      const result = await publishXPost({
        accessToken,
        username: account.displayName ?? account.providerAccountId,
        text,
      });
      return { postUrn: result.tweetId, postUrl: result.postUrl };
    }
    case "instagram":
      throw new Error("Instagram posts require an image or video -- text-only posts aren't supported by its API.");
    default:
      throw new Error(`Publishing isn't implemented for provider "${account.provider}"`);
  }
}

export async function publishSocialPost(input: {
  organizationId: string;
  connectedAccountId: string;
  campaignId?: string;
  body: string;
  actorUserId: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.CONTENT_PUBLISH);

  const account = await prisma.connectedAccount.findFirst({
    where: { id: input.connectedAccountId, organizationId: input.organizationId },
    include: { oauthToken: true },
  });
  if (!account) throw new NotFoundError("Connected account not found in this organization");
  if (account.status !== "connected" || !account.oauthToken) {
    throw new ConflictError("This account is not connected. Reconnect it before publishing.");
  }
  if (account.oauthToken.expiresAt <= new Date()) {
    await prisma.connectedAccount.update({ where: { id: account.id }, data: { status: "expired" } });
    throw new ConflictError("This account's connection has expired. Reconnect it before publishing.");
  }

  const campaign = input.campaignId ? await prisma.campaign.findUnique({ where: { id: input.campaignId } }) : null;

  const post = await prisma.socialPost.create({
    data: {
      organizationId: input.organizationId,
      workspaceId: campaign?.workspaceId,
      campaignId: input.campaignId,
      connectedAccountId: account.id,
      provider: account.provider,
      body: input.body,
      status: "publishing",
      idempotencyKey: crypto.randomUUID(),
      attempts: 1,
      createdByUserId: input.actorUserId,
    },
  });

  try {
    const result = await doPublish(account, account.oauthToken.accessTokenEncrypted, input.body);

    const updated = await prisma.socialPost.update({
      where: { id: post.id },
      data: { status: "published", providerPostId: result.postUrn, providerPostUrl: result.postUrl },
    });

    await writeAuditLog({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      action: "social.published",
      targetType: "SocialPost",
      targetId: post.id,
      metadata: { provider: account.provider, providerPostId: result.postUrn },
    });

    return updated;
  } catch (err) {
    await prisma.socialPost.update({
      where: { id: post.id },
      data: { status: "failed", failureReason: errorMessage(err) },
    });
    throw err;
  }
}

async function doPublishVideo(
  account: { id: string; provider: string; providerAccountId: string; displayName: string | null },
  accessTokenEncrypted: string,
  refreshTokenEncrypted: string | null,
  fileBuffer: Buffer,
  mimeType: string,
  description: string | undefined,
  organizationId: string,
  assetId: string,
) {
  const accessToken = decryptSecret(accessTokenEncrypted);

  switch (account.provider) {
    case "youtube": {
      // YouTube access tokens expire in ~1hr; always refresh right before
      // uploading rather than trusting a cached token that may be stale by
      // the time a (possibly slow) upload actually runs.
      if (!refreshTokenEncrypted) {
        throw new Error("This YouTube account has no stored refresh token; reconnect it.");
      }
      const refreshed = await refreshYouTubeAccessToken(decryptSecret(refreshTokenEncrypted));
      await prisma.oAuthToken.update({
        where: { connectedAccountId: account.id },
        data: {
          accessTokenEncrypted: encryptSecret(refreshed.accessToken),
          expiresAt: new Date(Date.now() + refreshed.expiresInSeconds * 1000),
        },
      });
      const title = (description ?? "GrowthPilot AI video").slice(0, 95);
      const result = await publishYouTubeVideo({
        accessToken: refreshed.accessToken,
        fileBuffer,
        mimeType,
        title,
        description: description ?? "",
      });
      return { postUrn: result.videoId, postUrl: result.videoUrl };
    }
    case "facebook": {
      const result = await publishFacebookPageVideo({
        pageId: account.providerAccountId,
        pageAccessToken: accessToken,
        fileBuffer,
        mimeType,
        description,
      });
      return { postUrn: result.postId, postUrl: result.postUrl };
    }
    case "instagram": {
      // Instagram's Graph API only accepts media by public URL, not a raw
      // upload -- mint a short-lived signed link to this asset instead.
      const mediaUrl = getPublicAssetUrl(organizationId, assetId);
      const result = await publishInstagramPost({
        igUserId: account.providerAccountId,
        pageAccessToken: accessToken,
        mediaUrl,
        mediaType: "VIDEO",
        caption: description,
      });
      return { postUrn: result.postId, postUrl: result.postUrl };
    }
    case "linkedin": {
      const result = await publishLinkedInVideoPost({
        accessToken,
        memberId: account.providerAccountId,
        fileBuffer,
        text: description ?? "",
      });
      return { postUrn: result.postUrn, postUrl: result.postUrl };
    }
    case "x": {
      const result = await publishXVideoPost({
        accessToken,
        username: account.displayName ?? account.providerAccountId,
        text: description ?? "",
        fileBuffer,
        mimeType,
      });
      return { postUrn: result.tweetId, postUrl: result.postUrl };
    }
    default:
      throw new Error(`Video publishing isn't implemented yet for "${account.provider}".`);
  }
}

/**
 * Publishes a rendered video to every connected account for the given
 * organization. Each account is attempted independently -- one account's
 * failure (including providers that don't support video yet) never blocks
 * the others, so callers get a per-account result list rather than an
 * all-or-nothing outcome.
 */
export async function publishSocialVideo(input: {
  organizationId: string;
  videoProjectId: string;
  assetId: string;
  fileBuffer: Buffer;
  mimeType: string;
  description?: string;
  actorUserId: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.CONTENT_PUBLISH);

  const accounts = await prisma.connectedAccount.findMany({
    where: { organizationId: input.organizationId, status: "connected" },
    include: { oauthToken: true },
  });

  // Re-publishing (e.g. after some accounts failed) must not re-post to
  // accounts that already succeeded for this video.
  const alreadyPublished = await prisma.socialPost.findMany({
    where: { videoProjectId: input.videoProjectId, status: "published" },
    select: { connectedAccountId: true },
  });
  const alreadyPublishedAccountIds = new Set(alreadyPublished.map((p) => p.connectedAccountId));

  const results: { provider: string; account: string; status: "published" | "failed"; postUrl?: string; reason?: string }[] = [];

  for (const account of accounts) {
    if (!account.oauthToken) continue;
    if (alreadyPublishedAccountIds.has(account.id)) {
      results.push({ provider: account.provider, account: account.displayName ?? account.providerAccountId, status: "published" });
      continue;
    }

    const post = await prisma.socialPost.create({
      data: {
        organizationId: input.organizationId,
        videoProjectId: input.videoProjectId,
        connectedAccountId: account.id,
        provider: account.provider,
        body: input.description ?? "",
        status: "publishing",
        idempotencyKey: crypto.randomUUID(),
        attempts: 1,
        createdByUserId: input.actorUserId,
      },
    });

    try {
      const result = await doPublishVideo(
        account,
        account.oauthToken.accessTokenEncrypted,
        account.oauthToken.refreshTokenEncrypted,
        input.fileBuffer,
        input.mimeType,
        input.description,
        input.organizationId,
        input.assetId,
      );
      await prisma.socialPost.update({
        where: { id: post.id },
        data: { status: "published", providerPostId: result.postUrn, providerPostUrl: result.postUrl },
      });
      results.push({ provider: account.provider, account: account.displayName ?? account.providerAccountId, status: "published", postUrl: result.postUrl });

      await writeAuditLog({
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        action: "social.video_published",
        targetType: "SocialPost",
        targetId: post.id,
        metadata: { provider: account.provider, providerPostId: result.postUrn },
      });
    } catch (err) {
      const reason = errorMessage(err);
      await prisma.socialPost.update({ where: { id: post.id }, data: { status: "failed", failureReason: reason } });
      results.push({ provider: account.provider, account: account.displayName ?? account.providerAccountId, status: "failed", reason });
    }
  }

  return results;
}

export async function retryPublishSocialPost(input: {
  organizationId: string;
  socialPostId: string;
  actorUserId: string;
}) {
  await requirePermission(input.organizationId, input.actorUserId, PERMISSIONS.CONTENT_PUBLISH);

  const post = await prisma.socialPost.findFirst({
    where: { id: input.socialPostId, organizationId: input.organizationId },
    include: { connectedAccount: { include: { oauthToken: true } } },
  });
  if (!post) throw new NotFoundError("Post not found in this organization");
  if (post.status === "published") return post;

  const account = post.connectedAccount;
  if (account.status !== "connected" || !account.oauthToken) {
    throw new ConflictError("This account is not connected. Reconnect it before publishing.");
  }

  await prisma.socialPost.update({
    where: { id: post.id },
    data: { status: "publishing", attempts: { increment: 1 } },
  });

  try {
    const result = await doPublish(account, account.oauthToken.accessTokenEncrypted, post.body);
    return await prisma.socialPost.update({
      where: { id: post.id },
      data: {
        status: "published",
        providerPostId: result.postUrn,
        providerPostUrl: result.postUrl,
        failureReason: null,
      },
    });
  } catch (err) {
    return await prisma.socialPost.update({
      where: { id: post.id },
      data: { status: "failed", failureReason: errorMessage(err) },
    });
  }
}

export async function listSocialPosts(organizationId: string, actorUserId: string) {
  await requireMembership(organizationId, actorUserId);
  return prisma.socialPost.findMany({
    where: { organizationId },
    include: { connectedAccount: true, campaign: true },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Per-provider publish outcomes for one video, read back from the SocialPost
 * rows publishSocialVideo already wrote -- used instead of threading the
 * full result list through a redirect URL's query string, which can exceed
 * the browser/proxy URL length limit once there are several providers or a
 * long failure message and crash the page on load.
 */
export async function getSocialPostResultsForVideo(
  organizationId: string,
  videoProjectId: string,
  actorUserId: string,
) {
  await requireMembership(organizationId, actorUserId);
  const posts = await prisma.socialPost.findMany({
    where: { organizationId, videoProjectId },
    include: { connectedAccount: true },
    orderBy: { createdAt: "desc" },
  });
  return posts.map((p) => ({
    provider: p.provider,
    account: p.connectedAccount?.displayName ?? p.connectedAccount?.providerAccountId ?? "unknown",
    status: p.status as "published" | "failed" | "publishing" | "queued",
    reason: p.failureReason,
  }));
}
