import crypto from "node:crypto";

const PREFIX = "v1";

function key(): Buffer {
  const raw = process.env.SHIPNOTE_ENCRYPTION_KEY;
  if (!raw) throw new Error("SHIPNOTE_ENCRYPTION_KEY is not set. Generate one with: openssl rand -base64 32");
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) throw new Error("SHIPNOTE_ENCRYPTION_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)");
  return buf;
}

/** AES-256-GCM. Output: v1:<iv>:<tag>:<ciphertext>, all base64. A fresh random IV is used every time. */
export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [PREFIX, iv.toString("base64"), c.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

export const isEncrypted = (s: string): boolean => s.startsWith(`${PREFIX}:`);

/** Decrypts v1 blobs; passes legacy plaintext through unchanged so old rows keep working. */
export function decrypt(blob: string): string {
  if (!isEncrypted(blob)) return blob;
  const [, iv, tag, data] = blob.split(":");
  if (!iv || !tag || !data) throw new Error("Malformed ciphertext");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
}

export const last4 = (s: string): string => s.slice(-4);
