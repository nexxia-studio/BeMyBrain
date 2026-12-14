import { DomainError, INVALID_PARAMS_MESSAGE } from "@/lib/errors";

export type TaskErrorCode =
  /** Paramètre refusé par zod : aucune requête n'est envoyée. */
  | "invalid_params"
  /** Tâche absente du workspace, ou à la corbeille (pour toute écriture sauf la restauration). */
  | "not_found"
  /** Espace désigné par son nom introuvable dans le workspace de la session. */
  | "context_not_found"
  /** Sous-tâche d'une sous-tâche : un seul niveau. */
  | "subtask_depth"
  /** Côté ou espace d'une sous-tâche modifié directement : ils suivent la parente. */
  | "subtask_follows_parent"
  /** Parente à la corbeille : restauration d'une de ses sous-tâches, ou création d'une sous-tâche sous elle. */
  | "parent_in_trash"
  /**
   * Rattachement d'une tâche qui a au moins une sous-tâche active : un seul niveau. Si elle en a aussi à la
   * corbeille, c'est ce code qui sort ; une fois les actives détachées, l'essai suivant répond
   * has_trashed_subtasks (deux messages l'un après l'autre : assumé).
   */
  | "has_subtasks"
  /**
   * Rattachement d'une tâche sans sous-tâche active, mais avec au moins une sous-tâche à la corbeille.
   * Remède : la restaurer puis la détacher. Il n'y a pas de suppression définitive (aucun droit DELETE sur
   * tasks) : ne jamais promettre de « vider la corbeille ».
   */
  | "has_trashed_subtasks"
  /** Parente visée de l'autre côté (privé / pro) que la tâche. */
  | "cross_side_parent"
  /** Relation demandée entre deux tâches de côtés différents (privé / pro). Jamais levé au retrait. */
  | "cross_side_relation"
  /** Blocage demandé alors que le blocage inverse existe déjà entre les deux tâches. */
  | "relation_conflict"
  /** Catégorie absente du workspace. */
  | "category_not_found"
  /** Nom déjà pris dans l'espace (casse et accents ignorés). `archived` et `id` si c'est une archivée. */
  | "category_name_taken"
  /** Tranche 1 : une catégorie n'existe que dans un espace Pro (décision Q2). */
  | "category_private_context"
  /** Nom de plus de 40 caractères après nettoyage. */
  | "category_name_too_long"
  /** Espace Pro sans liste de départ (ni Nexxia ni Trustup). */
  | "no_starter_categories"
  /** Écriture concurrente sur les mêmes catégories (interblocage 40P01) : réessayer. */
  | "category_busy"
  /** Client absent du workspace. */
  | "client_not_found"
  /** Client archivé : refusé sur une tâche (celui d'une tâche déjà liée reste). */
  | "client_archived"
  /** Client d'un autre espace que celui demandé (`context`), ou côté Privé demandé avec un client. */
  | "client_context_mismatch"
  /** Catégorie archivée : refusée sur une tâche. */
  | "category_archived"
  /** Catégorie d'un autre espace que celui de la tâche, ou tâche sans espace. */
  | "category_context_mismatch"
  /**
   * Un nom de catégorie à résoudre sans espace connu : la tâche n'a pas d'espace, ou plusieurs espaces Pro
   * ont une catégorie de ce nom. Le nom de l'espace lève le doute.
   */
  | "context_required";

/** Détail d'un `category_name_taken` : jamais le nom, seulement l'identifiant d'une catégorie archivée. */
export type CategoryNameTakenDetail = { archived: boolean; id?: string };

/**
 * Message anglais par code, lisible par un modèle (assistant, connecteur) : ce qui est refusé et quoi faire.
 * Pas de l'interface (celle-ci traduit le code via messages/*.json). Phrases fixes : jamais la valeur reçue
 * ni une donnée d'un autre workspace.
 */
export const TASK_ERROR_MESSAGES = {
  invalid_params: INVALID_PARAMS_MESSAGE,
  not_found:
    "The task does not exist or is in the trash, or the relation to remove does not exist. List the tasks or get the task to check its ids and relations.",
  context_not_found:
    "No space has this name. List the spaces of the side and use one of their names.",
  subtask_depth:
    "The parent is itself a subtask. Only one level of subtasks is allowed: use a top-level task as the parent, or detach the parent first (set its parent to null) and retry.",
  subtask_follows_parent:
    "A subtask always has the side and space of its parent. Change them on the parent task instead.",
  parent_in_trash: "The parent task is in the trash. Restore the parent first.",
  has_subtasks:
    "The task has active subtasks, so it cannot become a subtask itself. Detach them all first (tasks.setParent with parentId null on each subtask), then retry. If the task also has subtasks in the trash, the retry returns has_trashed_subtasks.",
  has_trashed_subtasks:
    "The task has no active subtask left but still has subtasks in the trash, so it cannot become a subtask itself. The trash cannot be emptied: find them with tasks.listTrash, restore each one with tasks.restore, then detach it with tasks.setParent (parentId null), and retry.",
  cross_side_parent:
    "The parent task is on the other side (private or pro). A subtask must be on the same side as its parent: choose a parent on the same side, or change the side of the task first.",
  cross_side_relation:
    "The two tasks are on different sides (private and pro). A relation only links tasks on the same side: choose another task on the same side.",
  relation_conflict:
    "The opposite blocking relation already exists between these two tasks: a task cannot block a task that blocks it. Remove the existing blocking relation first, or use the related type.",
  category_not_found:
    "No category has this name or id. List the categories with tasks.listCategories and use a name exactly as listed (no abbreviation).",
  category_name_taken:
    "A category of this space already uses this name (case and accents ignored). If the error says the category is archived, unarchive it with tasks.unarchiveCategory and the returned id.",
  category_private_context:
    "Task categories only exist in a Pro space. Choose a Pro space.",
  category_name_too_long: "A category name is limited to 40 characters.",
  no_starter_categories:
    "This space has no default category list (only the Nexxia and Trustup spaces have one). Create the categories one by one with tasks.saveCategory.",
  category_busy:
    "Another change touched these categories at the same time. Try again.",
  client_not_found:
    "No client has this name. List the clients with clients.list and use a name exactly as listed (no abbreviation).",
  client_archived:
    "This client is archived. Unarchive it with clients.unarchive, or choose another client.",
  client_context_mismatch:
    "The client belongs to another space than the requested one, and a client always puts the task on the pro side. Omit the space, or choose a client of that space.",
  category_archived:
    "This category is archived. Unarchive it with tasks.unarchiveCategory, or choose another category.",
  category_context_mismatch:
    "The category belongs to another space than the task, or the task has no space. Choose a category of the space of the task.",
  context_required:
    "The space is needed to find this category: the task has no space, or several spaces have a category with this name. Pass the name of the space as context.",
} as const satisfies Record<TaskErrorCode, string>;

export class TaskError extends DomainError {
  declare readonly code: TaskErrorCode;
  /** Renseignés pour `category_name_taken` seulement. `id` : uniquement quand le nom appartient à une archivée. */
  readonly archived?: boolean;
  readonly id?: string;
  constructor(code: TaskErrorCode, detail?: CategoryNameTakenDetail) {
    super(code);
    // En dur : résiste à la minification (voir DomainError).
    this.name = "TaskError";
    if (detail) {
      this.archived = detail.archived;
      if (detail.id !== undefined) this.id = detail.id;
    }
  }
}
