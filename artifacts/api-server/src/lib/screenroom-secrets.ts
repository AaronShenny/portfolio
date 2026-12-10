import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const PREFIX = "v1:";

function deriveKey(secretMaterial?: string): Buffer {
  const source = secretMaterial ?? process.env.SESSION_SECRET ?? process.env.CLERK_SECRET_KEY;
  if (!source || source.trim().length < 8) {
    throw new Error("Server encryption key is not configured.");
  }
  return createHash("sha256").update(`screenroom-provider-secret:${source}`).digest();
}

export function encryptProviderSecret(plaintext: string, secretMaterial?: string): string {
  const key = deriveKey(secretMaterial);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptProviderSecret(payload: string, secretMaterial?: string): string {
  if (!payload.startsWith(PREFIX)) {
    throw new Error("Unsupported encrypted secret format.");
  }
  const parts = payload.slice(PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Malformed encrypted secret.");
  }
  const [ivB64, tagB64, dataB64] = parts as [string, string, string];
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const data = Buffer.from(dataB64, "base64");
  const key = deriveKey(secretMaterial);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}
