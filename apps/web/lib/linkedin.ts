const VERSION = process.env.LINKEDIN_API_VERSION ?? "202610";
const API = "https://api.linkedin.com";

const headers = (token: string) => ({ Authorization: `Bearer ${token}`, "LinkedIn-Version": VERSION, "X-Restli-Protocol-Version": "2.0.0", "Content-Type": "application/json" });

/** A failed LinkedIn call. `status` 401 means the token is expired or was revoked: the user must reconnect. */
export class LinkedInError extends Error {
  constructor(public status: number, message: string, public what: string) {
    super(message);
    this.name = "LinkedInError";
  }
  get needsReconnect(): boolean { return this.status === 401; }
}

async function ok(res: Response, what: string): Promise<Response> {
  if (!res.ok) throw new LinkedInError(res.status, `LinkedIn ${what} failed (${res.status}): ${(await res.text()).slice(0, 300)}`, what);
  return res;
}

export const SCOPES = "openid profile w_member_social";

export function authorizeUrl(redirectUri: string, state: string): string {
  const p = new URLSearchParams({ response_type: "code", client_id: process.env.LINKEDIN_CLIENT_ID ?? "", redirect_uri: redirectUri, state, scope: SCOPES });
  return `https://www.linkedin.com/oauth/v2/authorization?${p}`;
}

export async function exchangeCode(code: string, redirectUri: string): Promise<{ access_token: string; expires_in: number }> {
  const res = await ok(await fetch("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: process.env.LINKEDIN_CLIENT_ID ?? "", client_secret: process.env.LINKEDIN_CLIENT_SECRET ?? "" }),
  }), "token exchange");
  return res.json();
}

export async function memberUrn(token: string): Promise<string> {
  const res = await ok(await fetch(`${API}/v2/userinfo`, { headers: { Authorization: `Bearer ${token}` } }), "userinfo");
  const { sub } = (await res.json()) as { sub: string };
  return `urn:li:person:${sub}`;
}

/** Cheap check that the token still works, before uploading any media. Throws LinkedInError(401) if it does not. */
export async function checkToken(token: string): Promise<void> {
  await ok(await fetch(`${API}/v2/userinfo`, { headers: { Authorization: `Bearer ${token}` } }), "token check");
}

export async function uploadImage(token: string, owner: string, bytes: Uint8Array): Promise<string> {
  const init = await ok(await fetch(`${API}/rest/images?action=initializeUpload`, { method: "POST", headers: headers(token), body: JSON.stringify({ initializeUploadRequest: { owner } }) }), "image init");
  const { value } = (await init.json()) as { value: { uploadUrl: string; image: string } };
  await ok(await fetch(value.uploadUrl, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: bytes as BodyInit }), "image upload");
  return value.image;
}

const PART = 4194304;

export async function uploadVideo(token: string, owner: string, bytes: Uint8Array): Promise<string> {
  const init = await ok(await fetch(`${API}/rest/videos?action=initializeUpload`, { method: "POST", headers: headers(token), body: JSON.stringify({ initializeUploadRequest: { owner, fileSizeBytes: bytes.length, uploadCaptions: false, uploadThumbnail: false } }) }), "video init");
  const { value } = (await init.json()) as { value: { video: string; uploadToken: string; uploadInstructions: Array<{ uploadUrl: string; firstByte: number; lastByte: number }> } };
  const etags: string[] = [];
  for (const part of value.uploadInstructions) {
    const chunk = bytes.slice(part.firstByte, Math.min(part.lastByte + 1, bytes.length, part.firstByte + PART));
    const r = await ok(await fetch(part.uploadUrl, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: chunk as BodyInit }), "video part upload");
    etags.push((r.headers.get("etag") ?? "").replace(/"/g, ""));
  }
  await ok(await fetch(`${API}/rest/videos?action=finalizeUpload`, { method: "POST", headers: headers(token), body: JSON.stringify({ finalizeUploadRequest: { video: value.video, uploadToken: value.uploadToken ?? "", uploadedPartIds: etags } }) }), "video finalize");
  return value.video;
}

export interface PostInput { author: string; text: string; videoUrn?: string; imageUrns?: string[] }

/** The exact JSON body for POST /rest/posts. LinkedIn allows one media type per post: video wins, then 1 image or 2-20 images. */
export function buildPostBody(p: PostInput): Record<string, unknown> {
  const body: Record<string, unknown> = {
    author: p.author, commentary: p.text, visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
  };
  const imgs = p.imageUrns ?? [];
  if (p.videoUrn) body.content = { media: { id: p.videoUrn } };
  else if (imgs.length === 1) body.content = { media: { id: imgs[0] } };
  else if (imgs.length >= 2) body.content = { multiImage: { images: imgs.slice(0, 20).map((id) => ({ id, altText: "Project screenshot" })) } };
  return body;
}

/** The final step. Creates the public post. */
export async function createPost(token: string, p: PostInput): Promise<string> {
  const res = await ok(await fetch(`${API}/rest/posts`, { method: "POST", headers: headers(token), body: JSON.stringify(buildPostBody(p)) }), "create post");
  const urn = res.headers.get("x-restli-id");
  if (!urn) throw new LinkedInError(502, "LinkedIn did not return a post id", "create post");
  return urn;
}

export interface PublishInput {
  token: string;
  author: string;
  text: string;
  /** Raw bytes of the screenshots to attach (used when there is no video). */
  images: Uint8Array[];
  video?: Uint8Array;
  /** Do everything except the final POST /rest/posts. */
  dryRun?: boolean;
}

export type PublishResult =
  | { dryRun: false; urn: string; url: string }
  | { dryRun: true; request: { method: "POST"; url: string; headers: Record<string, string>; body: Record<string, unknown> }; uploaded: { video: string | null; images: string[] } };

/**
 * The full publish flow: check the token, upload media, build the post, then POST it.
 * With `dryRun` it stops before the POST and returns the exact request it would have sent (token redacted).
 */
export async function publishPost(i: PublishInput): Promise<PublishResult> {
  await checkToken(i.token);
  let videoUrn: string | undefined;
  let imageUrns: string[] | undefined;
  if (i.video) videoUrn = await uploadVideo(i.token, i.author, i.video);
  else if (i.images.length) imageUrns = await Promise.all(i.images.slice(0, 9).map((b) => uploadImage(i.token, i.author, b)));
  const post: PostInput = { author: i.author, text: i.text, videoUrn, imageUrns };
  if (i.dryRun) {
    return {
      dryRun: true,
      request: { method: "POST", url: `${API}/rest/posts`, headers: { ...headers("<redacted>") }, body: buildPostBody(post) },
      uploaded: { video: videoUrn ?? null, images: imageUrns ?? [] },
    };
  }
  const urn = await createPost(i.token, post);
  return { dryRun: false, urn, url: postUrl(urn) };
}

export const postUrl = (urn: string) => `https://www.linkedin.com/feed/update/${urn}/`;
