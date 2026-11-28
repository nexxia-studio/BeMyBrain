"use server";

// Server Actions de l'invité : seules écritures de la page `/l/[token]`, sans compte ni session (le jeton du
// lien est la seule preuve). Exactement deux : ajouter et cocher. Aucune suppression, aucun renommage, aucun
// vidage n'existe ici ni en base (`app_guest` n'a que guest.*) ; tests/architecture verrouille la liste.
// Publiques par construction : listées dans tests/lint/server-actions.test.ts, sans requireSession.
// Le jeton arrive en argument, il est validé (forme) puis haché ; il n'est jamais journalisé ni mis dans un
// message d'erreur. Toute erreur devient un code fixe traduit par l'écran (GuestActionResult).
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";

import {
  GuestDbError,
  guestAddItem,
  guestReadOverrides,
  guestSetChecked,
} from "@/db/guest-db";
import { DomainError } from "@/lib/errors";
import { AISLE_KEYS, type AisleKey } from "@/modules/shopping/aisles";
import { classifyAisle } from "@/modules/shopping/classify";
import { cleanLabel } from "@/modules/shopping/mutations";

import {
  type GuestActionCode,
  type GuestActionResult,
  guestCodeOf,
  reportGuestFailure,
} from "./errors";
import { signalGuestWrite } from "./publish";
import { allowCheck } from "./rate-limit";
import { hashGuestToken, isGuestTokenForm } from "./token";

// Borne large (protège d'une saisie énorme) ; la règle exacte (80 caractères après nettoyage, caractères
// refusés) est celle de cleanLabel, la même que l'app.
const LABEL_INPUT_MAX = 400;

const addParams = z.strictObject({
  label: z.string().min(1).max(LABEL_INPUT_MAX),
});
const checkParams = z.strictObject({
  itemId: z.uuid(),
  checked: z.boolean(),
});

const fail = (code: GuestActionCode): GuestActionResult => ({
  ok: false,
  code,
});

const isAisleKey = (key: string): key is AisleKey =>
  (AISLE_KEYS as readonly string[]).includes(key);

/** Code d'un refus de cleanLabel (ShoppingError) ; null si l'erreur n'en est pas un. */
function labelRefusal(error: unknown): GuestActionCode | null {
  if (!(error instanceof DomainError)) return null;
  return error.code === "label_too_long" ? "label-too-long" : "invalid-input";
}

export async function addGuestItem(
  token: string,
  label: string,
): Promise<GuestActionResult> {
  if (!isGuestTokenForm(token)) return fail("invalid-link");
  const parsed = addParams.safeParse({ label });
  if (!parsed.success) return fail("invalid-input");

  let clean: string;
  try {
    // Avant toute requête : la base tolère U+200D (ZWJ entre pictogrammes) que seul cleanLabel sait vérifier.
    clean = cleanLabel(parsed.data.label);
  } catch (error) {
    unstable_rethrow(error);
    return fail(labelRefusal(error) ?? "invalid-input");
  }

  try {
    const tokenHash = hashGuestToken(token);
    // Corrections du propriétaire : lues ici, jamais renvoyées au navigateur.
    const overrides = new Map<string, AisleKey>();
    for (const { keyword, aisle_key } of await guestReadOverrides(tokenHash))
      if (isAisleKey(aisle_key)) overrides.set(keyword, aisle_key);
    const { aisle } = classifyAisle(clean, { overrides });
    const added = await guestAddItem(tokenHash, clean, aisle);
    await signalGuestWrite(tokenHash);
    return { ok: true, rev: added.rev };
  } catch (error) {
    unstable_rethrow(error);
    return failed(error, "add");
  }
}

export async function setGuestChecked(
  token: string,
  itemId: string,
  checked: boolean,
): Promise<GuestActionResult> {
  if (!isGuestTokenForm(token)) return fail("invalid-link");
  const parsed = checkParams.safeParse({ itemId, checked });
  if (!parsed.success) return fail("invalid-input");

  const tokenHash = hashGuestToken(token);
  if (!allowCheck(tokenHash)) return fail("rate-limited");

  try {
    const done = await guestSetChecked(
      tokenHash,
      parsed.data.itemId.toLowerCase(),
      parsed.data.checked,
    );
    await signalGuestWrite(tokenHash);
    return { ok: true, rev: done.rev };
  } catch (error) {
    unstable_rethrow(error);
    return failed(error, "check");
  }
}

/** Refus attendu (lien, plafond, saisie, verrou) ou panne : un code fixe, le détail seulement au journal. */
function failed(error: unknown, where: string): GuestActionResult {
  const code = guestCodeOf(error);
  if (
    !(error instanceof GuestDbError) ||
    code === "unavailable" ||
    code === "isolation"
  )
    reportGuestFailure(error, where);
  return fail(code);
}
