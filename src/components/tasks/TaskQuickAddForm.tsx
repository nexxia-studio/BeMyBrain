"use client";

// Curseurs nexxia-design (spec todo-unifiee, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Formulaire tâche de l'ajout rapide (spec todo-unifiee, « Ajout rapide ») : titre (libellé visible, 16 px
// contre le zoom iOS, focus d'office par la coque), puis pastilles d'un tap facultatives (Espace, Client, Catégorie, Date, Tags),
// puis « Ajouter ». Repli : sous 1024 px, une colonne, bouton pleine largeur en bas (pouce) ; à partir de
// 1024 px, pastilles à gauche et bouton pilule à droite sur la même rangée.
// Création par le registre (`tasks.create`, Server Action `runAppAction`, origine `app`) : pas d'optimiste.
// Pendant l'appel : bouton désactivé (« Ajout… »), titre en lecture seule (le focus et le clavier restent),
// pastilles désactivées. Succès : titre, date, tags et catégorie vidés, espace et client gardés (rafale pour un
// même client), focus au titre, « Tâche ajoutée » + « Ouvrir ». Échec : saisie conservée, message (code traduit, sinon générique).
// Syntaxe `@client` / `#catégorie` dans le titre (spec todo-pro) : `useQuickSyntax`, menu `QuickSyntaxMenu`,
// puces `TokenChips` en tête du champ ; un jeton désarmé est souligné en pointillé par un calque sous la saisie.
// Validation : titre non vide côté client seulement (zod interdit dans le bundle client, CSP) ; le schéma du
// serveur (`createTaskInputSchema`) tranche.
import { motion } from "motion/react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useId, useLayoutEffect, useRef, useState, useTransition } from "react";

import { runAppAction } from "@/app/(app)/tasks/actions";
import type { TaskErrorCode } from "@/modules/tasks/errors";
import { settleAction } from "@/lib/settle-action";
import { cn } from "@/lib/utils";
import { getUserTimeZone, todayIn } from "@/modules/core/time-zone";
import { TASK_TITLE_MAX } from "@/modules/tasks/sides";

import type { QuickAddFormProps } from "../quick-add/quick-add-types";
import { CategoryChip } from "./CategoryChip";
import { ClientChip } from "./ClientChip";
import { ContextChip } from "./ContextChip";
import { type DueDate, DueDateChip } from "./DueDateChip";
import {
  createQuickAddCategory,
  createQuickAddClient,
  loadQuickAddCategories,
  loadQuickAddClients,
} from "./load-quick-add-refs";
import { loadWorkspaceTags } from "./load-workspace-tags";
import { QuickSyntaxMenu, syntaxOptionId } from "./QuickSyntaxMenu";
import {
  afterAdd,
  type Change,
  type Draft,
  effectiveSpaceId,
  type Notice,
  withCategory,
  withClient,
  withContext,
} from "./quick-add-refs";
import { TagsChip } from "./TagsChip";
import { TokenChips } from "./TokenChips";
import { useQuickSyntax } from "./use-quick-syntax";

type Status =
  | { kind: "idle" }
  | { kind: "added"; taskId: string | null }
  | { kind: "failed"; code?: TaskErrorCode };

const NO_DUE: DueDate = { date: null, time: null };

/** Id de la tâche créée (`tasks.create` renvoie son détail ; la Server Action renvoie `unknown`). */
function createdId(result: unknown): string | null {
  return typeof result === "object" &&
    result !== null &&
    "id" in result &&
    typeof result.id === "string"
    ? result.id
    : null;
}

export function TaskQuickAddForm({
  scope,
  initialFocusRef,
  onClose,
}: QuickAddFormProps) {
  const t = useTranslations("tasks");
  const titleId = useId();
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState<Draft>({
    side: scope.side,
    contextId: scope.contextId,
    client: null,
    category: null,
  });
  const [notices, setNotices] = useState<Notice[]>([]);
  const [due, setDue] = useState<DueDate>(NO_DUE);
  const [tags, setTags] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  // Remonte les pastilles Date et Tags après un succès : sans champ d'heure ouvert, tags relus (ceux créés
  // par l'ajout précédent existent désormais en base).
  const [round, setRound] = useState(0);
  // Remonte les pastilles Client et Catégorie après une création faite par la syntaxe.
  const [refsRound, setRefsRound] = useState(0);

  // Espaces proposés : ceux du côté de la tâche (un client ou une catégorie la passe côté Pro).
  const proSpaces =
    scope.proContexts ?? (scope.side === "pro" ? scope.contexts : []);
  const spaceOptions = draft.side === scope.side ? scope.contexts : proSpaces;
  const spaceNames = new Map(
    [...scope.contexts, ...proSpaces].map((space) => [space.id, space.name]),
  );
  const context = spaceOptions.find((option) => option.id === draft.contextId);

  function apply(change: Change) {
    setDraft(change.draft);
    setNotices(change.notices);
  }
  const syntax = useQuickSyntax({
    draft,
    onChange: apply,
    proSpaces,
    inputRef: initialFocusRef,
    busy: pending,
    onCreated: () => setRefsRound((n) => n + 1),
  });
  const title = syntax.text;
  const locked = pending || syntax.creating;
  const empty = title.trim() === "";
  // Calque du soulignement : même défilement horizontal que le champ.
  const mirror = useRef<HTMLSpanElement>(null);
  function syncMirror() {
    if (mirror.current && initialFocusRef.current) {
      mirror.current.scrollLeft = initialFocusRef.current.scrollLeft;
    }
  }
  useLayoutEffect(syncMirror);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (empty || locked) return;
    const resolved = syntax.resolveForSubmit();
    // Jetons seuls (« @gemology ») : les puces sont posées, il reste le titre à saisir.
    if (resolved === null || resolved.title === "") return;
    const { draft } = resolved;
    // Le client fixe lui-même l'espace (le registre refuse un espace différent) : `context` seulement sans client.
    const spaceName =
      draft.contextId === null ? undefined : spaceNames.get(draft.contextId);
    const params = {
      title: resolved.title,
      side: draft.side,
      ...(draft.client === null && spaceName && { context: spaceName }),
      ...(draft.client && { client: draft.client.name }),
      ...(draft.category && { category: draft.category.name }),
      ...(due.date !== null && { dueDate: due.date }),
      ...(due.time !== null && { dueTime: due.time }),
      ...(tags.length > 0 && { tags }),
    };
    setStatus({ kind: "idle" });
    startTransition(async () => {
      const outcome = await settleAction(() =>
        runAppAction("tasks.create", params),
      );
      if (outcome.ok && outcome.value.ok) {
        syntax.reset();
        setDue(NO_DUE);
        setTags([]);
        setDraft(afterAdd(draft));
        setRound((n) => n + 1);
        setStatus({ kind: "added", taskId: createdId(outcome.value.result) });
        initialFocusRef.current?.focus();
      } else {
        setStatus({
          kind: "failed",
          code:
            outcome.ok && !outcome.value.ok ? outcome.value.code : undefined,
        });
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={titleId} className="text-small font-medium">
          {t("quickAdd.title")}
        </label>
        <div onKeyDown={syntax.onEscape} className="flex flex-col gap-1.5">
          <div className="flex min-h-11 w-full flex-wrap items-center gap-x-2 rounded-lg border border-input bg-row px-3 focus-within:border-ring">
            <TokenChips
              client={draft.client?.name ?? null}
              category={draft.category?.name ?? null}
              onRemoveClient={() => apply(withClient(draft, null))}
              onRemoveCategory={() => apply(withCategory(draft, null))}
              disabled={locked}
            />
            <span className="relative min-w-32 flex-1">
              {syntax.disarmed.length > 0 && (
                <span
                  ref={mirror}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center overflow-hidden text-base whitespace-pre text-transparent"
                >
                  {syntax.disarmed.map((token, index) => (
                    <span key={token.start}>
                      {title.slice(
                        syntax.disarmed[index - 1]?.end ?? 0,
                        token.start,
                      )}
                      <span
                        data-testid="disarmed-token"
                        className="underline decoration-muted-foreground decoration-dashed underline-offset-4"
                      >
                        {token.raw}
                      </span>
                    </span>
                  ))}
                  <span>{title.slice(syntax.disarmed.at(-1)!.end)}</span>
                </span>
              )}
              <input
                id={titleId}
                ref={initialFocusRef}
                type="text"
                value={title}
                readOnly={locked}
                maxLength={TASK_TITLE_MAX}
                autoComplete="off"
                enterKeyHint="done"
                aria-controls={syntax.menu.label ? syntax.menu.id : undefined}
                aria-activedescendant={
                  syntax.menu.activeKey && !syntax.menu.step
                    ? syntaxOptionId(syntax.menu.id, syntax.menu.activeKey)
                    : undefined
                }
                onChange={(event) =>
                  syntax.change(
                    event.target.value,
                    event.target.selectionStart ?? event.target.value.length,
                  )
                }
                onSelect={(event) => {
                  syntax.select(event.currentTarget.selectionStart ?? 0);
                  syncMirror();
                }}
                onScroll={syncMirror}
                onKeyDown={syntax.onKeyDown}
                className="relative min-h-11 w-full bg-transparent text-base text-foreground outline-none"
              />
            </span>
          </div>
          <QuickSyntaxMenu menu={syntax.menu} />
        </div>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap gap-2">
          {spaceOptions.length > 0 && (
            <ContextChip
              contexts={spaceOptions}
              value={context?.id ?? null}
              onChange={(contextId) => apply(withContext(draft, contextId))}
              disabled={locked}
              emptyLabel="label"
            />
          )}
          <ClientChip
            key={`client-${refsRound}`}
            value={draft.client}
            onChange={(client) => apply(withClient(draft, client))}
            disabled={locked}
            emptyLabel="label"
            loadClients={loadQuickAddClients}
            createClient={createQuickAddClient}
            proSpaces={proSpaces}
            spaceId={effectiveSpaceId(draft)}
          />
          <CategoryChip
            key={`category-${refsRound}`}
            value={draft.category}
            onChange={(category) => apply(withCategory(draft, category))}
            disabled={locked}
            emptyLabel="label"
            loadCategories={loadQuickAddCategories}
            createCategory={createQuickAddCategory}
            proSpaces={proSpaces}
            spaceId={effectiveSpaceId(draft)}
          />
          <DueDateChip
            key={`date-${round}`}
            today={todayIn(getUserTimeZone(), new Date())}
            value={due}
            onChange={setDue}
            disabled={locked}
            emptyLabel="label"
          />
          <TagsChip
            loadTags={loadWorkspaceTags}
            key={`tags-${round}`}
            value={tags}
            onChange={setTags}
            disabled={locked}
            emptyLabel="label"
          />
        </div>
        <motion.button
          type="submit"
          disabled={empty || locked}
          whileTap={empty || locked ? undefined : { scale: 0.97 }}
          transition={{ duration: 0.1, ease: "easeOut" }}
          className="flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-primary px-5 text-body font-semibold text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60 lg:rounded-full"
        >
          {pending ? t("quickAdd.submitting") : t("quickAdd.submit")}
        </motion.button>
      </div>

      <p
        aria-live="polite"
        data-testid="quick-add-notice"
        className="min-h-0 text-small text-muted-foreground empty:hidden"
      >
        {notices
          .map((notice) =>
            t(`quickAdd.notice.${notice.kind}`, { space: notice.space }),
          )
          .join(" · ")}
      </p>

      <p
        role="status"
        data-testid="quick-add-status"
        className={cn(
          "flex min-h-6 flex-wrap items-center gap-x-3 text-small font-medium",
          status.kind === "failed" ? "text-destructive" : "text-foreground",
        )}
      >
        {status.kind === "added" && (
          <>
            <span>{t("quickAdd.added")}</span>
            {status.taskId && (
              <Link
                href={`/tasks/${status.taskId}`}
                onClick={onClose}
                className="flex min-h-11 items-center font-semibold text-link hover:text-link-hover"
              >
                {t("quickAdd.open")}
              </Link>
            )}
          </>
        )}
        {status.kind === "failed" &&
          (status.code ? t(`errors.${status.code}`) : t("quickAdd.failed"))}
      </p>
    </form>
  );
}
