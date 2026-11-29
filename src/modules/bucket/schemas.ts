import { cleanText } from "@/modules/core/clean-text";

import { BucketError, parseCategoryId } from "./errors";

// Entrées de la bucket list, validées à la main (pas de zod : même contrat que le module categories).
// Logique pure, sans base. Champs connus seulement : `workspaceId`, `kind`, `doneAt`… sont refusés, jamais
// ignorés en silence (le workspace vient de la session, `kind` du défaut de colonne, `done_at` de setDone).

export const TITLE_MAX = 120;

/**
 * Intitulé : règle partagée (cleanText) ; plus de 120 caractères (NFC, comme char_length côté base) →
 * title_too_long, tout autre refus → invalid_params.
 */
export function cleanTitle(title: unknown): string {
  return cleanText(title, {
    max: TITLE_MAX,
    invalid: () => new BucketError("invalid_params"),
    tooLong: () => new BucketError("title_too_long"),
  });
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
