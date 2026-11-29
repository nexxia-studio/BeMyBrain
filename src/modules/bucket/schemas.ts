import { BucketError, parseCategoryId } from "./errors";

// Entrées de la bucket list, validées à la main (pas de zod : même contrat que le module categories).
// Logique pure, sans base. Champs connus seulement : `workspaceId`, `kind`, `doneAt`… sont refusés, jamais
// ignorés en silence (le workspace vient de la session, `kind` du défaut de colonne, `done_at` de setDone).

export const TITLE_MAX = 120;

// raccourci: règle de nettoyage recopiée de cleanLabel (shopping) et cleanCategoryName (categories), qui
// codent chacune leur limite et leur classe d'erreur — à factoriser dans core quand un quatrième module en a besoin.
/**
 * Intitulé : NFC, espaces réduits, bords retirés, U+00AD retiré. Refus (invalid_params) : caractère de
 * contrôle (\p{Cc}), caractère de format invisible (\p{Cf}) sauf U+200D entre deux pictogrammes, intitulé
 * sans caractère visible. Plus de 120 caractères (NFC, comme char_length côté base) → title_too_long.
 */
export function cleanTitle(title: unknown): string {
  if (typeof title !== "string") throw new BucketError("invalid_params");
  const clean = title
    .normalize("NFC")
    .replace(/\u00AD/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  const withoutZwj = clean.replace(
    /(?<=\p{Extended_Pictographic}[\u{FE0F}\u{1F3FB}-\u{1F3FF}]*)\u200D(?=\p{Extended_Pictographic})/gu,
    "",
  );
  if (/[\p{Cc}\p{Cf}]/u.test(withoutZwj)) {
    throw new BucketError("invalid_params");
  }
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(clean)) {
    throw new BucketError("invalid_params");
  }
  if ([...clean].length > TITLE_MAX) throw new BucketError("title_too_long");
  return clean;
}

const ISO_DAY = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

/**
 * Jour AAAA-MM-JJ strict (chiffres ASCII, date de calendrier réelle, année 1000 à 9999), sans heure ni
 * fuseau : la chaîne part telle quelle vers la colonne `date`. Passé ou futur accepté.
 */
export function parseDueOn(value: unknown): string {
  if (typeof value !== "string") throw new BucketError("invalid_params");
  const match = ISO_DAY.exec(value);
  if (!match) throw new BucketError("invalid_params");
  const [year, month, day] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  if (year < 1000) throw new BucketError("invalid_params");
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new BucketError("invalid_params");
  }
  return value;
}

export type AddItemInput = {
  title: string;
  /** Absent : « Autre » de la bucket list. */
  categoryId?: string;
  dueOn?: string;
};

export type UpdateItemInput = {
  title?: string;
  categoryId?: string;
  /** null : efface la date. */
  dueOn?: string | null;
};

function asRecord(input: unknown, allowed: ReadonlySet<string>) {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new BucketError("invalid_params");
  }
  const record = input as Record<string, unknown>;
  if (Object.keys(record).some((k) => !allowed.has(k))) {
    throw new BucketError("invalid_params");
  }
  return record;
}

const ADD_FIELDS = new Set(["title", "categoryId", "dueOn"]);
const UPDATE_FIELDS = new Set(["title", "categoryId", "dueOn"]);

export function parseAddInput(input: unknown): AddItemInput {
  const record = asRecord(input, ADD_FIELDS);
  const out: AddItemInput = { title: cleanTitle(record.title) };
  if (record.categoryId !== undefined) {
    out.categoryId = parseCategoryId(record.categoryId);
  }
  if (record.dueOn !== undefined && record.dueOn !== null) {
    out.dueOn = parseDueOn(record.dueOn);
  }
  return out;
}

export function parseUpdateInput(input: unknown): UpdateItemInput {
  const record = asRecord(input, UPDATE_FIELDS);
  const out: UpdateItemInput = {};
  if (record.title !== undefined) out.title = cleanTitle(record.title);
  if (record.categoryId !== undefined) {
    out.categoryId = parseCategoryId(record.categoryId);
  }
  if (record.dueOn !== undefined) {
    out.dueOn = record.dueOn === null ? null : parseDueOn(record.dueOn);
  }
  if (Object.keys(out).length === 0) throw new BucketError("invalid_params");
  return out;
}
