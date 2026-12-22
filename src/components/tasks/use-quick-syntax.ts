"use client";

// Saisie `@client` / `#catégorie` de l'ajout rapide (spec todo-pro, « Syntaxe de saisie ») : texte, curseur,
// jetons désarmés, lignes du menu et clavier. La découpe et la résolution sont dans
// `src/modules/tasks/quick-syntax.ts`, les effets sur côté et espace dans `quick-add-refs.ts`.
// Le focus reste toujours dans le champ titre (clavier iOS) : le menu ne le prend jamais.
import { useTranslations } from "next-intl";
import { type RefObject, useId, useLayoutEffect, useState } from "react";

import { matchName } from "@/modules/core/name-key";
import {
  carryDisarmed,
  disarm,
  type DisarmedToken,
  parseQuickInput,
  type QuickToken,
  removeToken,
  resolveQuickInput,
  resolveToken,
} from "@/modules/tasks/quick-syntax";

import { creationSpace, type ProSpace } from "./ClientChip";
import {
  createQuickAddCategory,
  createQuickAddClient,
  type CreateOutcome,
} from "./load-quick-add-refs";
import {
  type CategoryOption,
  type Change,
  type ClientOption,
  type Draft,
  effectiveSpaceId,
  quickContextId,
  withCategory,
  withClient,
  withResolution,
} from "./quick-add-refs";
import { useQuickRefs } from "./use-quick-refs";

export type SyntaxItem = {
  key: string;
  kind: "match" | "create" | "keep";
  label: string;
  /** Complément à droite du nom (espace, parent, nombre de marques). */
  detail?: string;
  run: () => void;
};

/** Étape de création ouverte depuis le menu : espace, et parent pour un client. */
type Step = {
  token: QuickToken;
  spaceId: string | null;
  parentId: string | null;
};

type Options = {
  draft: Draft;
  onChange: (change: Change) => void;
  proSpaces: ProSpace[];
  inputRef: RefObject<HTMLInputElement | null>;
  /** Envoi en cours : ni menu ni retrait de puce. */
  busy: boolean;
  /** Client ou catégorie créé : les pastilles relisent leurs listes. */
  onCreated: () => void;
};

const same = (token: QuickToken, mark: DisarmedToken) =>
  token.start === mark.start && token.raw === mark.raw;

function capitalize(name: string): string {
  return name.charAt(0).toLocaleUpperCase("fr") + name.slice(1);
}

export function useQuickSyntax({
  draft,
  onChange,
  proSpaces,
  inputRef,
  busy,
  onCreated,
}: Options) {
  const t = useTranslations("tasks.quickAdd.syntax");
  const tClient = useTranslations("tasks.quickAdd.client");
  const tCategory = useTranslations("tasks.quickAdd.category");
  const tClientErrors = useTranslations("clients.errors");
  const tTaskErrors = useTranslations("tasks.errors");
  const listId = useId();
  const [text, setText] = useState("");
  const [caret, setCaret] = useState(0);
  const [disarmed, setDisarmed] = useState<DisarmedToken[]>([]);
  // Jeton qui a bloqué le dernier envoi.
  const [blocked, setBlocked] = useState<DisarmedToken | null>(null);
  // Ligne atteinte aux flèches ; `null` : surbrillance par défaut.
  const [moved, setMoved] = useState<string | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Curseur à replacer après un retrait de jeton (un objet neuf rejoue l'effet).
  const [restore, setRestore] = useState<{ at: number } | null>(null);

  const parsed = parseQuickInput(text, caret, disarmed);
  const wants = (sign: string) =>
    parsed.tokens.some((k) => k.sign === sign && k.state === "armed");
  const refs = useQuickRefs(wants("@"), wants("#"));
  const contextId = quickContextId(draft, proSpaces);

  useLayoutEffect(() => {
    if (restore) inputRef.current?.setSelectionRange(restore.at, restore.at);
  }, [restore, inputRef]);

  function listOf(sign: QuickToken["sign"]) {
    return sign === "@" ? refs.clients : refs.categories;
  }

  function resolution(token: QuickToken) {
    return token.sign === "@"
      ? resolveToken(token, refs.clients.list, {
          contextId,
          recentIds: refs.clients.recentIds,
        })
      : resolveToken(token, refs.categories.list, { contextId });
  }

  function resetMenu() {
    setBlocked(null);
    setMoved(null);
    setStep(null);
    setError(null);
  }

  /** Retire du texte un jeton devenu puce ; le curseur revient à sa place. */
  function drop(
    value: string,
    token: QuickToken,
    marks: readonly DisarmedToken[],
  ) {
    const next = removeToken(value, token);
    setText(next.text);
    setCaret(next.caret);
    setDisarmed(carryDisarmed(value, next.text, marks, next.caret));
    setRestore({ at: next.caret });
    resetMenu();
  }

  function pickClient(token: QuickToken, client: ClientOption) {
    onChange(withClient(draft, client));
    drop(text, token, disarmed);
  }

  function pickCategory(token: QuickToken, category: CategoryOption) {
    onChange(withCategory(draft, category));
    drop(text, token, disarmed);
  }

  function change(next: string, at: number) {
    const marks = carryDisarmed(text, next, disarmed, at);
    setText(next);
    setCaret(at);
    setDisarmed(marks);
    resetMenu();
    // Espace tapée à l'instant après une correspondance exacte unique : la puce se pose sans le menu.
    const closed = parseQuickInput(next, at, marks).justClosed;
    if (!closed || next.length <= text.length || next[at - 1] !== " ") return;
    // raccourci: liste pas encore arrivée → pas de puce à l'espace, elle se résout à l'envoi.
    if (listOf(closed.sign).status !== "ready") return;
    const found = resolution(closed);
    if (found.kind !== "resolved") return;
    onChange(
      closed.sign === "@"
        ? withClient(draft, found.match as ClientOption)
        : withCategory(draft, found.match as CategoryOption),
    );
    drop(next, closed, marks);
  }

  // Jeton dont le menu est ouvert : celui qui a bloqué l'envoi, sinon celui sous le curseur, sinon celui que
  // l'espace vient de fermer quand un nom correspond exactement mais en préfixe d'un autre (« Ouate »).
  const blockedToken = blocked
    ? parsed.tokens.find((k) => k.state === "armed" && same(k, blocked))
    : undefined;
  const kept = (() => {
    const closed = parsed.justClosed;
    if (!closed || listOf(closed.sign).status !== "ready") return null;
    const found = resolution(closed);
    return found.kind === "menu" && found.exact ? closed : null;
  })();
  const token = busy ? null : (blockedToken ?? parsed.active ?? kept);

  async function create(
    target: QuickToken,
    run: () => Promise<CreateOutcome<ClientOption | CategoryOption>>,
  ) {
    if (creating) return;
    setCreating(true);
    setError(null);
    const outcome = await run();
    setCreating(false);
    if (!outcome.ok) {
      const errors = target.sign === "@" ? tClientErrors : tTaskErrors;
      const code = outcome.code as never;
      setError(
        outcome.code && errors.has(code)
          ? errors(code)
          : (target.sign === "@" ? tClient : tCategory)("createFailed"),
      );
      return;
    }
    onCreated();
    if (target.sign === "@") pickClient(target, outcome.option as ClientOption);
    else pickCategory(target, outcome.option as CategoryOption);
  }

  const stepName = step ? capitalize(step.token.query) : "";
  const stepSpace = proSpaces.find((space) => space.id === step?.spaceId);
  const parents = refs.clients.list.filter(
    (c) => c.parentId === null && c.contextId === step?.spaceId,
  );

  function confirmStep() {
    if (!step || !stepSpace) return;
    const parent = parents.find((c) => c.id === step.parentId);
    void create(step.token, () =>
      step.token.sign === "@"
        ? createQuickAddClient(stepName, stepSpace, parent)
        : createQuickAddCategory(stepName, stepSpace),
    );
  }

  /** Désarme un jeton (Échap, ligne du menu, bouton du message). */
  function keep(target: QuickToken) {
    const marks = [...disarmed, disarm(target)];
    setDisarmed(marks);
    resetMenu();
    if (!blockedToken) return;
    // L'envoi était bloqué : le message passe au jeton non résolu suivant.
    const next = resolveText(marks).unresolved[0];
    if (next) setBlocked(disarm(next));
  }

  function matchItems(target: QuickToken): SyntaxItem[] {
    const found = resolution(target);
    if (target.sign === "@") {
      return (found.matches as ClientOption[]).map((client) => {
        const brands = refs.clients.list.filter(
          (c) => c.parentId === client.id,
        ).length;
        const detail =
          client.parentName ??
          (brands > 0 ? t("brandCount", { count: brands }) : undefined);
        return {
          key: client.id,
          kind: "match",
          label: client.name,
          detail,
          run: () => pickClient(target, client),
        };
      });
    }
    return (found.matches as CategoryOption[]).map((category) => ({
      key: category.id,
      kind: "match",
      label: category.name,
      detail: contextId === null ? category.context : undefined,
      run: () => pickCategory(target, category),
    }));
  }

  /** Ligne « Créer … », jamais en surbrillance par défaut ; absente si un nom correspond exactement. */
  function createItem(target: QuickToken): SyntaxItem | null {
    const scoped =
      target.sign === "#" && contextId !== null
        ? refs.categories.list.filter((c) => c.contextId === contextId)
        : listOf(target.sign).list;
    if (
      proSpaces.length === 0 ||
      scoped.some((c) => matchName(target.query, c.name) === "exact")
    )
      return null;
    const name = capitalize(target.query);
    const fixed = proSpaces.find((space) => space.id === contextId);
    const base = { key: "create", kind: "create" as const };
    if (target.sign === "@") {
      const spaceId = creationSpace(proSpaces, effectiveSpaceId(draft))!.id;
      return {
        ...base,
        label: t("createClient", { name }),
        run: () => setStep({ token: target, spaceId, parentId: null }),
      };
    }
    return fixed
      ? {
          ...base,
          label: t("createCategoryIn", { name, space: fixed.name }),
          run: () =>
            void create(target, () => createQuickAddCategory(name, fixed)),
        }
      : {
          ...base,
          label: t("createCategory", { name }),
          run: () => setStep({ token: target, spaceId: null, parentId: null }),
        };
  }

  const status = token ? listOf(token.sign).status : null;
  const ready = status === "ready";
  const matches = token && ready ? matchItems(token) : [];
  const creator = token && ready ? createItem(token) : null;
  const items: SyntaxItem[] = token
    ? [
        ...matches,
        ...(creator ? [creator] : []),
        // Sans clavier physique, pas d'Échap (iPhone). Envoi bloqué : le bouton du message prend le relais.
        ...(blockedToken && ready
          ? []
          : [
              {
                key: "keep",
                kind: "keep" as const,
                label: t("keep", { token: token.raw }),
                run: () => keep(token),
              },
            ]),
      ]
    : [];
  const active =
    items.find((item) => item.key === moved) ??
    (matches.length > 0 ? matches[0]! : null);

  const listText = (target: QuickToken) => {
    const texts = target.sign === "@" ? tClient : tCategory;
    if (status === "loading") return texts("loading");
    if (status === "failed") return texts("loadFailed");
    return matches.length === 0
      ? texts("noMatch", { name: target.query })
      : null;
  };

  const blockedMessage = blockedToken
    ? !ready
      ? listText(blockedToken)
      : t(
          blockedToken.sign === "@" ? "unresolvedClient" : "unresolvedCategory",
          { token: blockedToken.raw },
        )
    : null;

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    const field = event.currentTarget;
    if (event.key === "Enter") {
      if (step) {
        event.preventDefault();
        confirmStep();
      } else if (active) {
        event.preventDefault();
        active.run();
      }
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (step || items.length === 0) return;
      event.preventDefault();
      const down = event.key === "ArrowDown";
      const at = active ? items.indexOf(active) : down ? -1 : 0;
      const next = (at + (down ? 1 : -1) + items.length) % items.length;
      setMoved(items[next]!.key);
    } else if (
      event.key === "Backspace" &&
      !busy &&
      !creating &&
      field.selectionStart === 0 &&
      field.selectionEnd === 0 &&
      (draft.category || draft.client)
    ) {
      event.preventDefault();
      onChange(
        draft.category ? withCategory(draft, null) : withClient(draft, null),
      );
    }
  }

  /**
   * Échap ferme l'étape, sinon désarme le jeton du menu, sans fermer l'ajout rapide, et rend le focus au champ.
   * Pendant une création : sans effet (elle poserait la puce à l'inverse de ce dernier choix).
   */
  function onEscape(event: React.KeyboardEvent) {
    if (event.key !== "Escape" || (!creating && !step && !token)) return;
    event.preventDefault();
    event.stopPropagation();
    if (creating) return;
    if (step) setStep(null);
    else keep(token!);
    inputRef.current?.focus();
  }

  function resolveText(marks?: readonly DisarmedToken[]) {
    return resolveQuickInput<ClientOption, CategoryOption>(
      marks ? parseQuickInput(text, caret, marks) : parsed,
      { clients: refs.clients.list, categories: refs.categories.list },
      { contextId, recentIds: refs.clients.recentIds },
    );
  }

  /** Ce que l'envoi créerait, sans rien poser : titre nettoyé et brouillon. */
  function preview(): { title: string; draft: Draft } {
    const result = resolveText();
    return { title: result.title, draft: withResolution(draft, result).draft };
  }

  /**
   * À l'envoi : pose ce que le texte résout et rend le titre nettoyé avec le brouillon à envoyer ; `null` tant
   * qu'un jeton armé n'a pas de résolution (le message s'affiche).
   */
  function resolveForSubmit(): { title: string; draft: Draft } | null {
    const result = resolveText();
    const waiting = result.unresolved[0];
    if (waiting) {
      setBlocked(disarm(waiting));
      setMoved(null);
      setStep(null);
      return null;
    }
    const applied = withResolution(draft, result);
    onChange(applied);
    setText(result.title);
    setCaret(result.title.length);
    // Rien en attente : tous les jetons armés sortent du titre. Un à un, depuis la fin, pour que les marques
    // des jetons désarmés suivent (comme `drop`).
    let value = text;
    let marks: DisarmedToken[] = disarmed;
    for (const token of parsed.tokens.toReversed()) {
      if (token.state === "disarmed") continue;
      const next = removeToken(value, token);
      marks = carryDisarmed(value, next.text, marks, next.caret);
      value = next.text;
    }
    // Le titre est rogné : les espaces de tête décalent les marques.
    const lead = value.length - value.trimStart().length;
    setDisarmed(marks.map((mark) => ({ ...mark, start: mark.start - lead })));
    resetMenu();
    return { title: result.title, draft: applied.draft };
  }

  return {
    text,
    creating,
    disarmed: parsed.tokens.filter((k) => k.state === "disarmed"),
    change,
    select: setCaret,
    onKeyDown,
    onEscape,
    preview,
    resolveForSubmit,
    /** Après une création de tâche réussie. */
    reset() {
      setText("");
      setCaret(0);
      setDisarmed([]);
      resetMenu();
    },
    menu: {
      id: listId,
      sign: token?.sign ?? null,
      label: token
        ? t(token.sign === "@" ? "menuClient" : "menuCategory")
        : null,
      items,
      activeKey: active?.key ?? null,
      // Envoi bloqué : le message dit tout, pas de seconde ligne « Aucun client ».
      status: token && !step && !blockedToken ? listText(token) : null,
      message: error ?? blockedMessage,
      /** Bouton du message de jeton non résolu : même effet qu'Échap. */
      keepAsText:
        blockedToken && ready
          ? {
              label: t("keep", { token: blockedToken.raw }),
              disabled: creating,
              run: () => {
                keep(blockedToken);
                inputRef.current?.focus();
              },
            }
          : null,
      step: step
        ? {
            isClient: step.token.sign === "@",
            title:
              step.token.sign === "@"
                ? t("createClient", { name: stepName })
                : t("createCategory", { name: stepName }),
            spaces: proSpaces,
            spaceId: step.spaceId,
            parents,
            parentId: step.parentId,
            onSpace: (spaceId: string) =>
              setStep({ ...step, spaceId, parentId: null }),
            onParent: (parentId: string | null) =>
              setStep({ ...step, parentId }),
            onConfirm: confirmStep,
            onCancel: () => setStep(null),
          }
        : null,
      creating,
    },
  };
}

export type QuickSyntaxMenuModel = ReturnType<typeof useQuickSyntax>["menu"];
