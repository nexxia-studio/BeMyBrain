import { z } from "zod";

import { cleanText } from "@/modules/core/clean-text";

import { ClientsError } from "./errors";

// Validation du module clients, côté serveur seulement (zod ne doit pas entrer dans un bundle client, gotcha
// CSP « eval »). Entrées strictes : un champ inconnu (workspaceId compris) est refusé, jamais ignoré.

export const CLIENT_NAME_MAX = 80;

/** Borne large côté schéma ; la règle exacte (80 caractères après nettoyage) est celle de cleanClientName. */
const NAME_INPUT_MAX = 400;

/** uuid en minuscules : les comparaisons d'identifiants du module (`===`) ne ratent plus sur la casse. */
const lowerUuid = () => z.uuid().transform((s) => s.toLowerCase());

export const clientIdSchema = lowerUuid();

export const createClientInputSchema = z.strictObject({
  name: z.string().min(1).max(NAME_INPUT_MAX),
  /** Espace Pro. Facultatif si `parentId` est donné (la marque prend l'espace de son parent). */
  contextId: lowerUuid().optional(),
  parentId: lowerUuid().optional(),
});
export type CreateClientInput = z.input<typeof createClientInputSchema>;

export const renameClientInputSchema = z.strictObject({
  id: lowerUuid(),
  name: z.string().min(1).max(NAME_INPUT_MAX),
});
export type RenameClientInput = z.input<typeof renameClientInputSchema>;

export const setClientParentInputSchema = z.strictObject({
  id: lowerUuid(),
  /** `null` : détacher la marque. */
  parentId: lowerUuid().nullable(),
});
export type SetClientParentInput = z.input<typeof setClientParentInputSchema>;

export const listClientsOptionsSchema = z.strictObject({
  contextId: lowerUuid().optional(),
  includeArchived: z.boolean().optional(),
  query: z.string().max(200).optional(),
});
export type ListClientsOptions = z.input<typeof listClientsOptionsSchema>;

/** Refus → invalid_params, sans la valeur reçue (pas de ZodError masquée par withUserDb). */
export function parseClientsInput<S extends z.ZodType>(
  schema: S,
  value: unknown,
): z.output<S> {
  const result = schema.safeParse(value);
  if (!result.success) throw new ClientsError("invalid_params");
  return result.data;
}

/** Nom saisi nettoyé (NFC, espaces réduits, caractères invisibles refusés), 1 à 80 caractères. */
export function cleanClientName(name: unknown): string {
  return cleanText(name, {
    max: CLIENT_NAME_MAX,
    invalid: () => new ClientsError("invalid_params"),
    tooLong: () => new ClientsError("name_too_long"),
  });
}
