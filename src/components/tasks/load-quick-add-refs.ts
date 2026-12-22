// Clients, catégories et clients récents pour les pastilles de l'ajout rapide (registre d'actions, origine
// `app`, comme `loadWorkspaceTags`) ; création d'un client ou d'une catégorie depuis le menu par les Server
// Actions des écrans de Réglages (codes traduits par `clients.errors.*` et `tasks.errors.*`). Aucun nom dans
// une erreur ni un journal : seuls des codes sortent d'ici.
import { createClient } from "@/app/(app)/settings/clients/actions";
import { saveCategory } from "@/app/(app)/settings/categories/actions";
import { runAppAction } from "@/app/(app)/tasks/actions";
import { settleAction } from "@/lib/settle-action";

import type { CategoryOption, ClientOption } from "./quick-add-refs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function clientOption(value: unknown): ClientOption | null {
  if (!isRecord(value)) return null;
  const { id, name, contextId, context, parentId, parentName } = value;
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    typeof contextId !== "string"
  )
    return null;
  return {
    id,
    name,
    contextId,
    context: typeof context === "string" ? context : "",
    parentId: typeof parentId === "string" ? parentId : null,
    parentName: typeof parentName === "string" ? parentName : null,
  };
}

function categoryOption(value: unknown): CategoryOption | null {
  if (!isRecord(value)) return null;
  const { id, name, contextId, context } = value;
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    typeof contextId !== "string"
  )
    return null;
  return {
    id,
    name,
    contextId,
    context: typeof context === "string" ? context : "",
  };
}

function options<T>(
  result: unknown,
  parse: (value: unknown) => T | null,
): T[] | null {
  if (!Array.isArray(result)) return null;
  const parsed = result.map(parse);
  return parsed.every((item) => item !== null) ? (parsed as T[]) : null;
}

export type QuickAddClients = { clients: ClientOption[]; recentIds: string[] };

/** Clients actifs et ids des clients récents, `null` si une lecture échoue. */
export async function loadQuickAddClients(): Promise<QuickAddClients | null> {
  const [all, recent] = await Promise.all([
    settleAction(() => runAppAction("clients.list", {})),
    settleAction(() => runAppAction("clients.listRecent", {})),
  ]);
  if (!all.ok || !all.value.ok) return null;
  const clients = options(all.value.result, clientOption);
  if (clients === null) return null;
  // Les récents ne sont qu'un tri : leur échec ne cache pas les clients.
  const recentClients =
    recent.ok && recent.value.ok
      ? options(recent.value.result, clientOption)
      : null;
  return { clients, recentIds: (recentClients ?? []).map((c) => c.id) };
}

/** Catégories actives de tous les espaces Pro, dans leur ordre, `null` si la lecture échoue. */
export async function loadQuickAddCategories(): Promise<
  CategoryOption[] | null
> {
  const outcome = await settleAction(() =>
    runAppAction("tasks.listCategories", {}),
  );
  return outcome.ok && outcome.value.ok
    ? options(outcome.value.result, categoryOption)
    : null;
}

export type CreateOutcome<T> =
  { ok: true; option: T } | { ok: false; code?: string };

/** Crée un client, ou une marque de `parent`, dans un espace Pro (`createClient` de Réglages > Clients). */
export async function createQuickAddClient(
  name: string,
  space: { id: string; name: string },
  parent?: { name: string },
): Promise<CreateOutcome<ClientOption>> {
  const outcome = await settleAction(() =>
    createClient({
      name,
      context: space.name,
      ...(parent && { parent: parent.name }),
    }),
  );
  if (!outcome.ok) return { ok: false };
  if (!outcome.value.ok) return { ok: false, code: outcome.value.code };
  const created = clientOption(
    isRecord(outcome.value.result)
      ? {
          ...outcome.value.result,
          context: space.name,
          parentName: parent?.name ?? null,
        }
      : null,
  );
  return created ? { ok: true, option: created } : { ok: false };
}

/** Crée une catégorie dans un espace Pro (`saveCategory` de Réglages > Catégories). */
export async function createQuickAddCategory(
  name: string,
  space: { id: string; name: string },
): Promise<CreateOutcome<CategoryOption>> {
  const outcome = await settleAction(() =>
    saveCategory({ name, context: space.name }),
  );
  if (!outcome.ok) return { ok: false };
  if (!outcome.value.ok) return { ok: false, code: outcome.value.code };
  const created = categoryOption(
    isRecord(outcome.value.result)
      ? { ...outcome.value.result, context: space.name }
      : null,
  );
  return created ? { ok: true, option: created } : { ok: false };
}
