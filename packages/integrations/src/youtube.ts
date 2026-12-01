// YouTube Data API v3 connector -- OAuth + resumable video upload. Same
// Google OAuth token endpoints as google-ads.ts (every Google product uses
// the same accounts.google.com / oauth2.googleapis.com endpoints), kept as
// its own file/client since the scope and redirect URI are specific to
// YouTube, not shared with the Google Ads connection.
const OAUTH_TOKEN_URL = "https://www.googleapis.com/oauth2/v3/token";
const OAUTH_AUTH_BASE = "https://accounts.google.com/o/oauth2/v2/auth";
const YOUTUBE_SCOPE = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
].join(" ");
const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";
const YOUTUBE_UPLOAD_BASE = "https://www.googleapis.com/upload/youtube/v3/videos";

type YouTubeConfig = { clientId: string; clientSecret: string; redirectUri: string };

function config(): YouTubeConfig {
  const clientId = process.env.YOUTUBE_OAUTH_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_OAUTH_CLIENT_SECRET;
  const redirectUri = process.env.YOUTUBE_REDIRECT_URI ?? "http://localhost:3000/api/auth/youtube/callback";
  if (!clientId || !clientSecret) {
    throw new Error(
      "YOUTUBE_OAUTH_CLIENT_ID/YOUTUBE_OAUTH_CLIENT_SECRET are not configured in apps/web/.env.local",
    );
  }
  return { clientId, clientSecret, redirectUri };
}

export function buildYouTubeAuthorizationUrl(state: string): string {
  const { clientId, redirectUri } = config();
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    scope: YOUTUBE_SCOPE,
    // offline + consent guarantee a refresh_token comes back even on a
    // repeat consent from the same Google account -- uploads need a long-
    // lived refresh token since access tokens only last ~1 hour.
    access_type: "offline",
    prompt: "consent",
  });
  return `${OAUTH_AUTH_BASE}?${params.toString()}`;
}

export type YouTubeTokenResult = { accessToken: string; refreshToken: string | null; expiresInSeconds: number };

export async function exchangeYouTubeCode(code: string): Promise<YouTubeTokenResult> {
  const { clientId, clientSecret, redirectUri } = config();
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
  });

  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!response.ok) {
    throw new Error(`YouTube OAuth code exchange failed (${response.status}): ${await response.text()}`);
  }

  const data = (await response.json()) as { access_token: string; refresh_token?: string; expires_in: number };
  return { accessToken: data.access_token, refreshToken: data.refresh_token ?? null, expiresInSeconds: data.expires_in };
}

export async function refreshYouTubeAccessToken(refreshToken: string): Promise<{ accessToken: string; expiresInSeconds: number }> {
  const { clientId, clientSecret } = config();
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
  });

  const response = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!response.ok) {
    throw new Error(`YouTube OAuth token refresh failed (${response.status}): ${await response.text()}`);
  }

  const data = (await response.json()) as { access_token: string; expires_in: number };
  return { accessToken: data.access_token, expiresInSeconds: data.expires_in };
}

export type YouTubeIdentity = { channelId: string; title: string };

// "mine=true" scopes this to the channel owned by the authenticated Google
// account -- a Google account normally has exactly one default channel, but
// can have several Brand Account channels; this returns whichever one the
// consent screen's account currently is (the user picks which account to
// authorize as, same as every other provider here).
export async function fetchYouTubeChannel(accessToken: string): Promise<YouTubeIdentity> {
  const response = await fetch(`${YOUTUBE_API_BASE}/channels?part=snippet&mine=true`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    throw new Error(`YouTube channel lookup failed (${response.status}): ${await response.text()}`);
  }
  const data = (await response.json()) as { items?: Array<{ id: string; snippet: { title: string } }> };
  const channel = data.items?.[0];
  if (!channel) {
    throw new Error("No YouTube channel found for this Google account");
  }
  return { channelId: channel.id, title: channel.snippet.title };
}

export type PublishYouTubeVideoInput = {
  accessToken: string;
  fileBuffer: Buffer;
  mimeType: string;
  title: string;
  description: string;
};

export type PublishYouTubeVideoResult = { videoId: string; videoUrl: string };

// Resumable upload per Google's documented flow: (1) POST metadata to get a
// session Location URL, (2) PUT the raw video bytes to that URL. Uploaded
// as "private" rather than "public" -- the account owner reviews and
// publishes it from YouTube Studio themselves, since the description/title
// here are generated text, not something that should go live unreviewed.
export async function publishYouTubeVideo(input: PublishYouTubeVideoInput): Promise<PublishYouTubeVideoResult> {
  const initResponse = await fetch(`${YOUTUBE_UPLOAD_BASE}?uploadType=resumable&part=snippet,status`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json",
      "X-Upload-Content-Type": input.mimeType,
      "X-Upload-Content-Length": String(input.fileBuffer.length),
    },
    body: JSON.stringify({
      snippet: { title: input.title, description: input.description },
      status: { privacyStatus: "private" },
    }),
  });
  if (!initResponse.ok) {
    throw new Error(`YouTube upload session create failed (${initResponse.status}): ${await initResponse.text()}`);
  }

  const uploadUrl = initResponse.headers.get("location");
  if (!uploadUrl) {
    throw new Error("YouTube upload session response had no Location header");
  }

  const uploadResponse = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": input.mimeType, "Content-Length": String(input.fileBuffer.length) },
    body: new Uint8Array(input.fileBuffer),
  });
  if (!uploadResponse.ok) {
    throw new Error(`YouTube video upload failed (${uploadResponse.status}): ${await uploadResponse.text()}`);
  }

  const data = (await uploadResponse.json()) as { id: string };
  return { videoId: data.id, videoUrl: `https://www.youtube.com/watch?v=${data.id}` };
}
