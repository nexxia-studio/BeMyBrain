import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { getShareTokenKey } from "@/env";

// Jeton de partage chiffré au repos (AES-256-GCM). Format : v1.<base64url(iv | chiffré | tag)>.
// AAD = identifiant du lien en minuscules : un chiffré ne se rejoue pas sur un autre lien.
// Toute défaillance (clé, format, altération) devient « unavailable » : aucune valeur n'est citée.
const PREFIX = "v1.";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type EncryptResult =
  { ok: true; ciphertext: string } | { ok: false; reason: "unavailable" };
export type DecryptResult =
  { ok: true; token: string } | { ok: false; reason: "unavailable" };

const UNAVAILABLE = Object.freeze({
  ok: false,
  reason: "unavailable",
} as const);

function readKey(): Buffer | undefined {
  const raw = getShareTokenKey();
  if (!raw) return undefined;
  const key = Buffer.from(raw, "base64");
  // base64 strict : Buffer.from ignore silencieusement les caractères invalides.
  if (key.length !== 32 || key.toString("base64") !== raw) return undefined;
  return key;
}

export function encryptToken(token: string, linkId: string): EncryptResult {
  try {
    if (!UUID.test(linkId)) return UNAVAILABLE;
    const key = readKey();
    if (!key) return UNAVAILABLE;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv("aes-256-gcm", key, iv, {
      authTagLength: TAG_BYTES,
    });
    cipher.setAAD(Buffer.from(linkId.toLowerCase(), "utf8"));
    const body = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
    return {
      ok: true,
      ciphertext:
        PREFIX +
        Buffer.concat([iv, body, cipher.getAuthTag()]).toString("base64url"),
    };
  } catch {
    return UNAVAILABLE;
  }
}

export function decryptToken(
  ciphertext: string,
  linkId: string,
): DecryptResult {
  try {
    if (!ciphertext.startsWith(PREFIX) || !UUID.test(linkId)) {
      return UNAVAILABLE;
    }
    const key = readKey();
    if (!key) return UNAVAILABLE;
    const raw = Buffer.from(ciphertext.slice(PREFIX.length), "base64url");
    if (raw.length < IV_BYTES + TAG_BYTES) return UNAVAILABLE;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      raw.subarray(0, IV_BYTES),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAAD(Buffer.from(linkId.toLowerCase(), "utf8"));
    decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
    const body = raw.subarray(IV_BYTES, raw.length - TAG_BYTES);
    return {
      ok: true,
      token: Buffer.concat([decipher.update(body), decipher.final()]).toString(
        "utf8",
      ),
    };
  } catch {
    return UNAVAILABLE;
  }
}
