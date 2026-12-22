import { expect, type Locator, type Page } from "@playwright/test";
import { and, eq } from "drizzle-orm";

import fr from "../messages/fr.json";
import { tasks } from "../src/db/schema/tasks";
import { withE2eAccount } from "./task-cleanup";
import {
  openQuickAdd,
  quickAddTitle,
  submitQuickAdd,
  sweepTasks,
  t,
  trashTasks,
  uniqueTitle,
} from "./todo";

// Aides des parcours To-do Pro (spec todo-pro, scénarios 1, 3, 7, 8, 9, 10, 11), interface en français.
// Clients et catégories se créent par les écrans de Réglages (aucune suppression définitive n'existe) : chaque
// parcours crée les siens, avec un nom unique (`uniqueName`), et `cleanup()` les archive à la fin, avec les
// tâches mises à la corbeille. Les noms archivés restent sur le compte e2e, c'est voulu : leur suffixe unique
// évite tout conflit (le nom d'un client est unique dans le workspace, archivés compris).

/** Espaces Pro du compte e2e (contenu saisi, jamais traduit). */
export const NEXXIA = "Nexxia";
export const TRUSTUP = "Trustup";

// Suffixe de l'exécution : CI = id du run et index de la part (`SHARD`), local = horodatage. `start` distingue en
// plus deux workers d'un même run (un échec relance le worker, le compteur repart de zéro) : un nom archivé garde
// son nom, il ne doit jamais être redemandé. Court : une catégorie tient en 40 caractères.
const runId = process.env.GITHUB_RUN_ID
  ? `${Number(process.env.GITHUB_RUN_ID).toString(36)}${process.env.SHARD ?? "0"}`
  : Date.now().toString(36);
const start = Math.floor(Math.random() * 46_656).toString(36);
let counter = 0;

/** Nom unique pour ce test : `<base> e2e-<exécution>-<départ>-<compteur>`. */
export function uniqueName(base: string): string {
  counter += 1;
  return `${base} e2e-${runId}-${start}-${counter}`;
}

/** Expression qui retrouve un nom exact (« …-1 » ne trouve pas « …-10 »). */
export function nameRe(name: string): RegExp {
  return new RegExp(
    `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`,
  );
}

/** Préfixe commun des titres de tâche de ces parcours : la lecture de fin de fichier les cherche par lui. */
export const TASK_PREFIX = "ProE2E";

export function proTitle(base: string): string {
  return uniqueTitle(`${TASK_PREFIX} ${base}`);
}

const createdTasks: string[] = [];

/** Note une tâche créée hors de `addProTask` : `cleanup()` la met à la corbeille. */
export function trackTask(id: string) {
  createdTasks.push(id);
}
const createdClients: string[] = [];
const createdCategories: { name: string; space: string }[] = [];

/** Note un client créé depuis la saisie (hors `createClient`) : `cleanup()` l'archive. */
export function trackClient(name: string) {
  createdClients.push(name);
}

/** Origine enregistrée d'une tâche du compte e2e (aucun écran ne l'affiche), lue en base. */
export function taskOrigin(page: Page, id: string) {
  return withE2eAccount(page, async (tx, workspaceId) => {
    const [task] = await tx
      .select({ origin: tasks.origin })
      .from(tasks)
      .where(and(eq(tasks.workspaceId, workspaceId), eq(tasks.id, id)));
    return task?.origin;
  });
}

/** Écran Réglages > Clients, chargé. */
export async function openClients(page: Page) {
  await page.goto("/settings/clients");
  await expect(
    page.getByRole("heading", { level: 1, name: fr.clients.title }),
  ).toBeVisible();
  // Le titre s'affiche déjà dans le squelette de chargement : sans cette attente, `count()` d'une ligne vaut 0
  // et le nettoyage saute le client.
  await expect(
    page.getByRole("switch", { name: fr.clients.archivedToggle }),
  ).toBeVisible();
}

/** Ligne d'un client (ou d'une marque) de Réglages > Clients. */
export function clientRow(page: Page, name: string): Locator {
  return page.getByRole("button", { name: nameRe(name) });
}

/** Écran Réglages > Catégories, segment de l'espace choisi (le segment n'existe qu'avec plusieurs espaces Pro). */
export async function openCategories(page: Page, space: string) {
  await page.goto("/settings/categories");
  await expect(
    page.getByRole("heading", { level: 1, name: fr.taskCategories.title }),
  ).toBeVisible();
  // Le titre s'affiche déjà dans le squelette de chargement : attendre le contenu avant de chercher les segments,
  // sinon on les croit absents et le clic est sauté.
  await expect(
    page.getByRole("switch", { name: fr.taskCategories.archivedToggle }),
  ).toBeVisible();
  // exact : « Espace » est aussi un morceau de « Espaces affichés » (filtre de l'en-tête).
  const segments = page.getByRole("group", {
    name: fr.taskCategories.spacesLabel,
    exact: true,
  });
  if ((await segments.count()) > 0) {
    const segment = segments.getByRole("button", { name: space, exact: true });
    await segment.click();
    await expect(segment).toHaveAttribute("aria-pressed", "true");
  }
}

/** Ligne d'une catégorie de Réglages > Catégories. */
export function categoryRow(page: Page, name: string): Locator {
  return page
    .getByRole("list", {
      name: new RegExp(`^${fr.taskCategories.listLabel.split("{")[0]}`),
    })
    .getByRole("button", { name: nameRe(name) });
}

/** Menu « … » d'une catégorie. */
export function categoryMenu(page: Page, name: string): Locator {
  return page.getByRole("button", {
    name: t("taskCategories.menu.trigger", { name }),
  });
}

/** Crée un client (marque si `parent`) par Réglages > Clients ; noté pour `cleanup()` avant l'envoi. */
export async function createClient(
  page: Page,
  name: string,
  space: string,
  parent?: string,
) {
  createdClients.push(name);
  await openClients(page);
  await page
    .getByRole("region", { name: space, exact: true })
    .getByRole("button", { name: fr.clients.add })
    .click();
  const sheet = page.getByRole("dialog", {
    name: fr.clients.sheet.createTitle,
  });
  await sheet
    .getByLabel(fr.clients.sheet.nameLabel, { exact: true })
    .fill(name);
  if (parent !== undefined) {
    await sheet
      .getByLabel(fr.clients.sheet.parentLabel, { exact: true })
      .selectOption({ label: parent });
  }
  await sheet
    .getByRole("button", { name: fr.clients.sheet.create, exact: true })
    .click();
  await expect(sheet).toBeHidden();
  await expect(clientRow(page, name)).toBeVisible();
}

/** Crée une catégorie par Réglages > Catégories ; notée pour `cleanup()` avant l'envoi. */
export async function createCategory(page: Page, name: string, space: string) {
  createdCategories.push({ name, space });
  await openCategories(page, space);
  await page.getByRole("button", { name: fr.taskCategories.add }).click();
  const sheet = page.getByRole("dialog", {
    name: fr.taskCategories.sheet.createTitle,
  });
  await sheet
    .getByLabel(fr.taskCategories.sheet.nameLabel, { exact: true })
    .fill(name);
  await sheet
    .getByRole("button", {
      name: fr.taskCategories.sheet.create,
      exact: true,
    })
    .click();
  await expect(sheet).toBeHidden();
  await expect(categoryRow(page, name)).toBeVisible();
}

/** Pastille Client ou Catégorie de l'ajout rapide (le nom accessible commence par le nom du champ). */
export function refChip(
  scope: Page | Locator,
  field: "client" | "category",
): Locator {
  const label = fr.tasks.quickAdd[field].label;
  return scope.getByRole("button", { name: new RegExp(`^${label} :`) });
}

/** Ligne d'un client ou d'une catégorie dans le menu ouvert d'une pastille. */
export function refOption(page: Page, name: string): Locator {
  return page.getByRole("button", { name: nameRe(name) });
}

/** Choisit un client ou une catégorie par la recherche de sa pastille. */
export async function pickRef(
  page: Page,
  dialog: Locator,
  field: "client" | "category",
  name: string,
) {
  await refChip(dialog, field).click();
  await page
    .getByRole("searchbox", { name: fr.tasks.quickAdd[field].search })
    .fill(name);
  await refOption(page, name).click();
  await expect(
    dialog.getByRole("button", {
      name: t(`tasks.quickAdd.${field}.menuLabel`, { current: name }),
    }),
  ).toBeVisible();
}

/**
 * Crée une tâche par l'ajout rapide avec client et catégorie choisis aux pastilles (aucun signe tapé), puis le
 * referme. Le côté affiché est celui de la page : poser le côté voulu avant. Renvoie l'id de la tâche.
 */
export async function addProTask(
  page: Page,
  title: string,
  refs: { client?: string; category?: string } = {},
): Promise<string> {
  const dialog = await openQuickAdd(page);
  await quickAddTitle(dialog).fill(title);
  if (refs.client !== undefined)
    await pickRef(page, dialog, "client", refs.client);
  if (refs.category !== undefined)
    await pickRef(page, dialog, "category", refs.category);
  const id = await submitQuickAdd(dialog);
  createdTasks.push(id);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  return id;
}

/**
 * À appeler en `afterEach`, même après un échec : tâches à la corbeille, puis clients et catégories archivés
 * (la corbeille d'abord : une tâche liée garde son client). Chaque étape est tentée, le premier échec est
 * relancé à la fin.
 */
export async function cleanup(page: Page) {
  const failures: unknown[] = [];
  const attempt = async (step: () => Promise<void>) => {
    try {
      await step();
    } catch (error) {
      failures.push(error);
    }
  };
  const tasks = createdTasks.splice(0);
  const clients = createdClients.splice(0);
  const categories = createdCategories.splice(0);
  await attempt(() => trashTasks(page, tasks));
  await attempt(async () => {
    if (clients.length === 0) return;
    await openClients(page);
    for (const name of clients) {
      // Archiver un parent archive ses marques : leur ligne a déjà disparu.
      const row = clientRow(page, name);
      if ((await row.count()) === 0) continue;
      await row.click();
      const sheet = page.getByRole("dialog", {
        name: fr.clients.sheet.editTitle,
      });
      await sheet
        .getByRole("button", { name: fr.clients.sheet.archive, exact: true })
        .click();
      await expect(sheet).toBeHidden();
      await expect(row).toHaveCount(0);
    }
  });
  await attempt(async () => {
    for (const space of new Set(categories.map((c) => c.space))) {
      await openCategories(page, space);
      for (const { name } of categories.filter((c) => c.space === space)) {
        if ((await categoryRow(page, name).count()) === 0) continue;
        await categoryMenu(page, name).click();
        await page
          .getByRole("menuitem", { name: fr.taskCategories.menu.archive })
          .click();
        await expect(categoryRow(page, name)).toHaveCount(0);
      }
    }
  });
  if (failures.length > 0) {
    throw new Error("Nettoyage To-do Pro incomplet", { cause: failures[0] });
  }
}

/**
 * Lecture de fin de fichier : aucune tâche, aucun client ni aucune catégorie ACTIFS de ces parcours (les
 * archivés restent, c'est voulu). Les tâches se cherchent par leur préfixe (`sweepTasks` les met à la corbeille
 * si elles existent, la valeur rendue doit donc être zéro).
 */
export async function expectNoActiveLeftovers(page: Page) {
  expect(await sweepTasks(page, TASK_PREFIX)).toBe(0);
  await openClients(page);
  // « -e2e- » : un client créé depuis la saisie n'a pas d'espace dans son nom.
  await expect(page.getByRole("button", { name: /[ -]e2e-/ })).toHaveCount(0);
  for (const space of [NEXXIA, TRUSTUP]) {
    await openCategories(page, space);
    await expect(page.getByRole("button", { name: /[ -]e2e-/ })).toHaveCount(0);
  }
}
