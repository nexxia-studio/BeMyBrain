import { DomainError, INVALID_PARAMS_MESSAGE } from "@/lib/errors";

export type ClientsErrorCode =
  /** Paramètre refusé : aucune requête n'est envoyée. */
  | "invalid_params"
  /** Nom de plus de 80 caractères après nettoyage. */
  | "name_too_long"
  /** Client absent du workspace. */
  | "client_not_found"
  /** Nom déjà pris (casse et accents ignorés, tous espaces du workspace). `archived` et `id` si c'est un archivé. */
  | "client_name_taken"
  /** Un seul niveau : le parent est lui-même une marque. */
  | "client_depth"
  /** Espace demandé différent de celui du parent. */
  | "client_context_mismatch"
  /** Parent archivé : il faut d'abord le désarchiver. */
  | "client_parent_archived"
  /** Un client n'existe que dans un espace Pro. */
  | "client_private_context"
  /** Espace absent du workspace. */
  | "context_not_found";

/** Détail d'un `client_name_taken` : jamais le nom, seulement l'identifiant d'un client archivé. */
export type NameTakenDetail = { archived: boolean; id?: string };

export class ClientsError extends DomainError {
  declare readonly code: ClientsErrorCode;
  /** Renseignés pour `client_name_taken` seulement. `id` : uniquement quand le nom appartient à un archivé. */
  readonly archived?: boolean;
  readonly id?: string;
  constructor(code: ClientsErrorCode, detail?: NameTakenDetail) {
    super(code);
    // En dur : résiste à la minification (voir DomainError).
    this.name = "ClientsError";
    if (detail) {
      this.archived = detail.archived;
      if (detail.id !== undefined) this.id = detail.id;
    }
  }
}

/** Messages anglais lisibles par un modèle (canal assistant) ; l'UI traduit par `code`. Aucun nom de client. */
export const CLIENTS_ERROR_MESSAGES: Record<ClientsErrorCode, string> = {
  invalid_params: INVALID_PARAMS_MESSAGE,
  name_too_long: "A client name is limited to 80 characters.",
  client_not_found:
    "This client does not exist. List the clients to check its id.",
  client_name_taken:
    "A client already uses this name (case and accents ignored). If the error says the client is archived, unarchive it with clients.unarchive and the returned id.",
  client_depth:
    "The parent is itself a brand. Only one level is allowed: use a top-level client as the parent.",
  client_context_mismatch:
    "A brand is always in the space of its parent. Use the parent's space or omit the space.",
  client_parent_archived:
    "The parent client is archived. Unarchive it first with clients.unarchive.",
  client_private_context:
    "Clients only exist in a Pro space. Choose a Pro space.",
  context_not_found:
    "No space has this id. List the spaces and use one of their ids.",
};

const SQLSTATE = /^[0-9A-Z]{5}$/;

/**
 * SQLSTATE d'une erreur du pilote ou de sa cause (Drizzle enveloppe l'erreur). Le `detail` d'une 23505
 * porte le nom du client : on ne lit que le code, l'erreur brute n'est jamais propagée ni journalisée.
 */
export function pgCodeOf(error: unknown): string | undefined {
  for (const candidate of [
    error,
    (error as { cause?: unknown } | null)?.cause,
  ]) {
    const code = (candidate as { code?: unknown } | null)?.code;
    if (typeof code === "string" && SQLSTATE.test(code)) return code;
  }
  return undefined;
}
