"use client";

// Curseurs nexxia-design (DESIGN.md § 1, coque) : VARIANCE 4 · MOTION 5 · DENSITY 5.
// Contenu de la palette : recherche (Autocomplete de Base UI en ligne, motif « command palette » de sa
// documentation ; aucune dépendance ajoutée) et trois groupes :
// - « Tâches » : saisie libre → « Ajouter la tâche « … » » (`tasks.create`, côté et espace courants), en
//   premier si aucune commande ne correspond, sinon après la dernière correspondante (`arrangeAddTask`) ;
//   « Nouvelle tâche » ouvre l'ajout rapide ; liste et corbeille ;
// - « Aller à » : raccourcis de navigation, hors registre ;
// - « Actions » : actions du registre, lancées par la Server Action unique runAction (origine `palette`).
// Entrée lance la commande en surbrillance (la première au départ). Pas d'optimiste : la palette se ferme au
// succès. Une saisie propose toujours l'ajout de la tâche, sauf au-delà de `TASK_TITLE_MAX` : sans autre
// commande correspondante, la liste vide le dit (« titre trop long »).
// Focus visible (DESIGN.md § 11), un seul anneau à la fois : la rangée de recherche porte le focus par sa
// bordure basse (`ring`), le champ n'a pas d'outline ; l'option en surbrillance porte un anneau intérieur
// `ring` au clavier (la piste `pill-track` seule reste sous 3:1 sur `popover`), retiré au doigt
// (`pointer-coarse`) où la piste suffit. La page courante reste listée, marquée `aria-current` et d'une
// pastille « Ici » (masquée aux lecteurs d'écran, qui annoncent déjà `aria-current`).
// Syntaxe `@client` / `#catégorie` (spec todo-pro, « Palette ») : mêmes règles que l'ajout rapide
// (`useQuickSyntax`). Curseur dans un jeton : la liste propose les clients ou catégories, puis l'ajout de la
// tâche. « Créer … » n'est jamais en surbrillance : sans correspondance, l'ajout passe en tête (il bloque et
// le dit) ; sans ligne d'ajout (titre trop long), « Garder … » passe devant. Puces posées sans titre : aucune
// commande, une invite à le saisir (Entrée sans effet). Choisir une ligne pose une puce en tête du champ et laisse la palette ouverte. Échap ferme l'étape
// ou désarme le jeton avant de fermer la palette.
// Pas de bouton Fermer : Échap et clic dehors ferment (Dialog de Base UI). Pendant une action : commandes
// désactivées, état annoncé ; échec : message, la palette reste ouverte.
import { Autocomplete } from "@base-ui/react/autocomplete";
import { Plus, Search, TextCursorInput, type LucideIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useId, useRef, useState, useTransition } from "react";

import { runAction } from "@/app/(app)/actions";
import { useOpenQuickAdd } from "@/components/quick-add/quick-add-context";
import { isActivePath } from "@/components/shell/nav-items";
import {
  DisarmedUnderline,
  useDisarmedMirror,
} from "@/components/tasks/DisarmedUnderline";
import {
  type Change,
  type Draft,
  type Notice,
  withCategory,
  withClient,
} from "@/components/tasks/quick-add-refs";
import {
  CreateStep,
  DETAIL_SEPARATOR,
  KeepAsTextButton,
} from "@/components/tasks/QuickSyntaxMenu";
import { TokenChips } from "@/components/tasks/TokenChips";
import { useQuickSyntax } from "@/components/tasks/use-quick-syntax";
import { defaultLocale, isLocale } from "@/i18n/locales";
import { cspSection } from "@/lib/csp-section";
import { settleAction } from "@/lib/settle-action";
import { cn } from "@/lib/utils";
import { TASK_TITLE_MAX } from "@/modules/tasks/sides";

import {
  arrangeAddTask,
  matchesCommand,
  type PaletteCommand,
  type PaletteGroupKey,
  type PaletteScope,
  paletteGroups,
} from "./commands";

type CommandItem = PaletteCommand & {
  label: string;
  keywords: string;
  /** Vrai pour l'entrée de navigation de la page affichée. */
  current: boolean;
};
/** Ligne de la syntaxe : un client, une catégorie, « Créer … » ou « Garder … ». */
type SyntaxRow = {
  kind: "syntax";
  id: string;
  label: string;
  keywords: string;
  current: false;
  icon: LucideIcon | null;
  detail?: string;
  run: () => void;
};
type PaletteItem = CommandItem | SyntaxRow;
type PaletteGroup = { value: PaletteGroupKey; items: PaletteItem[] };

const SYNTAX_ICONS = { create: Plus, keep: TextCursorInput } as const;

function isAddTask(item: PaletteItem): boolean {
  return item.kind === "action" && item.action === "tasks.create";
}

type PalettePanelProps = {
  /** Côté et espace courants : la tâche ajoutée depuis la palette les prend. */
  scope: PaletteScope;
  /** Ferme la palette (commande lancée avec succès). */
  onDone: () => void;
};

/** Complément d'une ligne : puces de la tâche à ajouter, ou espace et parent d'une correspondance. */
function Legend({ item }: { item: PaletteItem }) {
  const parts =
    item.kind === "syntax"
      ? item.detail
        ? [item.detail]
        : []
      : item.kind === "action" && item.action === "tasks.create"
        ? item.legend
        : [];
  if (parts.length === 0) return null;
  return (
    <>
      {" "}
      <span
        className={cn(
          "truncate font-normal text-muted-foreground",
          // Ajout de tâche : la légende a sa ligne, sous le titre.
          !isAddTask(item) && "max-w-1/2 shrink-0",
        )}
      >
        {[DETAIL_SEPARATOR, parts.join(` ${DETAIL_SEPARATOR} `)].join(" ")}
      </span>
    </>
  );
}

export function PalettePanel({ scope, onDone }: PalettePanelProps) {
  const t = useTranslations("palette");
  const tShell = useTranslations("shell");
  const tNotice = useTranslations("tasks.quickAdd.notice");
  const currentLocale = useLocale();
  const router = useRouter();
  const openQuickAdd = useOpenQuickAdd();
  const pathname = usePathname();
  const hintId = useId();
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft>({
    side: scope.side,
    contextId: scope.contextId,
    client: null,
    category: null,
  });
  const [notices, setNotices] = useState<Notice[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const { mirror, syncMirror } = useDisarmedMirror(inputRef);

  function apply(change: Change) {
    setDraft(change.draft);
    setNotices(change.notices);
  }
  const syntax = useQuickSyntax({
    draft,
    onChange: apply,
    proSpaces:
      scope.proContexts ?? (scope.side === "pro" ? scope.contexts : []),
    inputRef,
    busy: pending,
    // Aucune pastille à relire : la puce est posée par la syntaxe.
    onCreated: () => {},
  });
  const query = syntax.text;
  const { step, message, status } = syntax.menu;
  // Jeton sous le curseur (ou étape de création) : la liste est celle de la syntaxe.
  const choosing = syntax.menu.sign !== null;

  function toItem(command: PaletteCommand): CommandItem {
    if (command.kind === "action" && command.action === "tasks.create")
      return {
        ...command,
        // Saisie de l'utilisateur : affichée telle quelle, jamais traduite.
        label: t("commands.addTask", { title: command.title }),
        keywords: "",
        current: false,
      };
    if (command.kind === "navigate" && command.keywordsKey === undefined)
      return {
        ...command,
        label: tShell(command.labelKey),
        keywords: t("navigationKeywords"),
        current: isActivePath(pathname, command.href),
      };
    return {
      ...command,
      label: t(`commands.${command.labelKey}`),
      keywords: t(`commands.${command.keywordsKey}`),
      current: command.kind === "navigate" && pathname === command.href,
    };
  }

  const preview = syntax.preview();
  // Puce posée, titre vide : aucune commande, Entrée ne doit pas en lancer une qui perdrait les puces.
  const needsTitle =
    !choosing &&
    !step &&
    preview.title === "" &&
    (preview.draft.client !== null || preview.draft.category !== null);
  const commandGroups = paletteGroups(
    isLocale(currentLocale) ? currentLocale : defaultLocale,
    // Jetons résolus retirés du titre ; les commandes, elles, se cherchent sur la saisie (`filter`).
    { query: preview.title, scope, draft: preview.draft },
  ).map(({ value, commands }) => ({ value, items: commands.map(toItem) }));

  function syntaxGroups(): PaletteGroup[] {
    if (step) return [];
    const hasMatch = syntax.menu.items.some((item) => item.kind === "match");
    const prefix =
      syntax.menu.sign === "@" ? "syntax.client" : "syntax.category";
    const rows: SyntaxRow[] = syntax.menu.items.map((item) => ({
      kind: "syntax",
      id: `syntax:${item.key}`,
      label:
        item.kind === "match" ? t(prefix, { name: item.label }) : item.label,
      keywords: "",
      current: false,
      icon: item.kind === "match" ? null : SYNTAX_ICONS[item.kind],
      detail: item.detail,
      run: item.run,
    }));
    const addTask = commandGroups.flatMap((g) => g.items).filter(isAddTask);
    // Sans correspondance, l'ajout en tête : « Créer » n'est jamais en surbrillance par défaut. Sans ligne
    // d'ajout (titre trop long), « Garder » prend cette place.
    const items = hasMatch
      ? [...rows, ...addTask]
      : addTask.length > 0
        ? [...addTask, ...rows]
        : rows.toSorted(
            (a, b) =>
              Number(b.id === "syntax:keep") - Number(a.id === "syntax:keep"),
          );
    return [{ value: "tasks", items }];
  }

  function commandList(): PaletteGroup[] {
    if (choosing || step) return syntaxGroups();
    return needsTitle ? [] : arrangeAddTask(commandGroups, query, isAddTask);
  }

  const groups = commandList().filter((group) => group.items.length > 0);

  function launch(item: PaletteItem) {
    if (pending || syntax.creating) return;
    setFailed(false);
    if (item.kind === "syntax") {
      item.run();
      return;
    }
    if (item.kind === "navigate") {
      onDone();
      // Section de CSP différente : chargement complet, une navigation côté client garderait la CSP d'origine.
      if (cspSection(item.href) !== cspSection(pathname))
        window.location.assign(item.href);
      else router.push(item.href);
      return;
    }
    if (item.kind === "quickAdd") {
      onDone();
      openQuickAdd();
      return;
    }
    // `null` : un jeton armé reste sans résolution, le message s'affiche.
    if (item.action === "tasks.create" && syntax.resolveForSubmit() === null)
      return;
    startTransition(async () => {
      // Rejet de l'appel = échec ; session expirée : renvoi vers /login relancé, Next navigue.
      const outcome = await settleAction(() =>
        runAction(item.action, item.params),
      );
      if (outcome.ok && outcome.value.ok) onDone();
      else setFailed(true);
    });
  }

  return (
    <Autocomplete.Root
      open
      inline
      items={groups}
      value={query}
      onValueChange={(value, details) => {
        // Choisir une ligne ne recopie pas son libellé dans le champ.
        if (details.reason === "item-press") return;
        const { target } = details.event;
        setFailed(false);
        syntax.change(
          value,
          (target instanceof HTMLInputElement ? target.selectionStart : null) ??
            value.length,
        );
      }}
      // L'ajout de la tâche reprend la saisie : toujours retenu.
      filter={(item: PaletteItem, query) =>
        item.kind === "syntax" || isAddTask(item) || matchesCommand(item, query)
      }
      itemToStringValue={(item: PaletteItem) => item.label}
      autoHighlight="always"
      keepHighlight
    >
      <div
        data-testid="palette-search"
        className="flex flex-wrap items-center gap-x-2.5 border-b border-border px-4 focus-within:border-ring has-[button]:py-1"
      >
        <Search
          aria-hidden="true"
          className="size-4.5 shrink-0 text-muted-foreground"
          strokeWidth={2}
        />
        <TokenChips
          client={draft.client?.name ?? null}
          category={draft.category?.name ?? null}
          onRemoveClient={() => apply(withClient(draft, null))}
          onRemoveCategory={() => apply(withCategory(draft, null))}
          disabled={pending || syntax.creating}
        />
        <span className="relative min-w-32 flex-1">
          <DisarmedUnderline
            ref={mirror}
            text={query}
            tokens={syntax.disarmed}
          />
          <Autocomplete.Input
            ref={inputRef}
            aria-label={t("search")}
            aria-describedby={hintId}
            placeholder={t("placeholder")}
            readOnly={syntax.creating}
            onSelect={(event) => {
              syntax.select(event.currentTarget.selectionStart ?? 0);
              syncMirror();
            }}
            onScroll={syncMirror}
            onKeyDown={(event) => {
              // Échap : d'abord l'étape ou le jeton, ensuite la palette.
              if (
                event.key === "Escape" &&
                (step || choosing || syntax.creating)
              ) {
                event.preventBaseUIHandler();
                syntax.onEscape(event);
              } else if (event.key === "Backspace") syntax.onKeyDown(event);
              else if (event.key === "Enter" && step) {
                event.preventBaseUIHandler();
                syntax.onKeyDown(event);
              }
            }}
            className="relative min-h-13 w-full bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
          />
        </span>
      </div>

      {notices.length > 0 && (
        <p
          aria-live="polite"
          data-testid="palette-notice"
          className="px-4 pt-2 text-small text-muted-foreground"
        >
          {notices
            .map((notice) => tNotice(notice.kind, { space: notice.space }))
            .join(` ${DETAIL_SEPARATOR} `)}
        </p>
      )}
      {message !== null && (
        <p
          role="alert"
          data-testid="palette-syntax-message"
          className="px-4 pt-2 text-small text-destructive"
        >
          {message}
        </p>
      )}
      {syntax.menu.keepAsText && (
        // Échap depuis le bouton : comme depuis le champ, sans remonter jusqu'au Dialog.
        <div onKeyDown={syntax.onEscape} className="flex px-4 pt-2">
          <KeepAsTextButton {...syntax.menu.keepAsText} />
        </div>
      )}
      {status !== null && (
        <p
          data-testid="palette-syntax-status"
          className="px-4 pt-2 text-small text-muted-foreground"
        >
          {status}
        </p>
      )}
      {step && (
        // Aucun contrôle de l'étape ne prend le focus au tap : le clavier iOS reste sur le champ.
        <div
          onMouseDown={(event) => event.preventDefault()}
          // Échap depuis un bouton de l'étape : elle seule se ferme, le focus revient au champ.
          onKeyDown={syntax.onEscape}
          className="p-2"
        >
          <CreateStep step={step} disabled={syntax.menu.creating} />
        </div>
      )}

      <div
        aria-busy={pending}
        className="max-h-80 overflow-y-auto overscroll-contain p-2"
      >
        {/* Sans résultat : titre à saisir après les puces, ou saisie trop longue sans commande correspondante. */}
        <Autocomplete.Empty>
          {!step && (
            <p className="px-3 py-6 text-small text-muted-foreground">
              {needsTitle
                ? t("titleRequired")
                : t("titleTooLong", { max: TASK_TITLE_MAX })}
            </p>
          )}
        </Autocomplete.Empty>
        <Autocomplete.List>
          {(group: PaletteGroup) => (
            <Autocomplete.Group
              key={group.value}
              items={group.items}
              className="not-last:mb-2"
            >
              <Autocomplete.GroupLabel className="px-3 pt-2 pb-1.5 text-eyebrow text-muted-foreground uppercase">
                {t(`groups.${group.value}`)}
              </Autocomplete.GroupLabel>
              <Autocomplete.Collection>
                {(item: PaletteItem) => (
                  <Autocomplete.Item
                    key={item.id}
                    value={item}
                    disabled={pending || syntax.creating}
                    onClick={() => launch(item)}
                    aria-current={item.current ? "page" : undefined}
                    className="flex min-h-11 cursor-default items-center gap-3 rounded-lg px-3 text-body font-semibold text-foreground outline-none select-none data-disabled:cursor-not-allowed data-disabled:opacity-60 data-highlighted:bg-pill-track data-highlighted:ring-2 data-highlighted:ring-ring data-highlighted:ring-inset pointer-coarse:data-highlighted:ring-0"
                  >
                    {item.icon && (
                      <item.icon
                        aria-hidden="true"
                        className="size-5 shrink-0 text-muted-foreground"
                        strokeWidth={2}
                      />
                    )}
                    {isAddTask(item) ? (
                      // Le titre saisi d'abord : deux lignes, les puces dessous (illisible à 390 px sur une seule).
                      <span className="flex min-w-0 flex-col py-2">
                        <span className="line-clamp-2 break-words">
                          {item.label}
                        </span>
                        <Legend item={item} />
                      </span>
                    ) : (
                      <>
                        <span className="min-w-0 truncate">{item.label}</span>
                        <Legend item={item} />
                      </>
                    )}
                    {item.current && (
                      <span
                        aria-hidden="true"
                        className="ml-auto shrink-0 text-caption font-medium text-muted-foreground"
                      >
                        {t("current")}
                      </span>
                    )}
                  </Autocomplete.Item>
                )}
              </Autocomplete.Collection>
            </Autocomplete.Group>
          )}
        </Autocomplete.List>
      </div>

      {/* Pied : aide clavier sur ordinateur ; sur mobile, visible seulement pour annoncer un état (la zone
          role="status" reste dans le DOM pour les lecteurs d'écran). */}
      <div
        className={cn(
          "flex min-h-11 items-center justify-between gap-3 border-t border-border px-4 py-2",
          !failed && !pending && "max-lg:sr-only",
        )}
      >
        <p
          id={hintId}
          className="sr-only text-caption text-muted-foreground lg:not-sr-only"
        >
          {t.rich("hint", {
            kbd: (chunks) => (
              <kbd className="rounded-sm bg-chip-neutral px-1.5 py-0.5 font-sans text-caption font-semibold text-chip-neutral-foreground">
                {chunks}
              </kbd>
            ),
          })}
        </p>
        <p
          role="status"
          data-testid="palette-status"
          className={cn(
            "text-small font-medium",
            failed ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {failed ? t("error") : pending ? t("pending") : null}
        </p>
      </div>
    </Autocomplete.Root>
  );
}
