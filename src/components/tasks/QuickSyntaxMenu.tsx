"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Menu de la syntaxe `@` / `#`, sous le champ titre, dans le flux du tiroir (jamais une popup qui prendrait le
// focus ou serait rognée par le défilement du tiroir). Aucun contrôle ne prend le focus au tap
// (`preventDefault` sur `mousedown`) : le clavier iOS reste ouvert sur le titre.
import { Plus, TextCursorInput } from "lucide-react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

import { chipItemClass, chipTriggerClass } from "./chip-styles";
import type { QuickSyntaxMenuModel, SyntaxItem } from "./use-quick-syntax";

// Séparateur typographique, pas un texte traduisible.
export const DETAIL_SEPARATOR = "\u00B7";

const ICONS = { create: Plus, keep: TextCursorInput } as const;

export const syntaxOptionId = (menuId: string, key: string) =>
  `${menuId}-${key}`;

export function QuickSyntaxMenu({ menu }: { menu: QuickSyntaxMenuModel }) {
  const { step, message, status } = menu;
  const open = menu.label !== null || step !== null;
  if (!open && message === null) return null;
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15, ease: "easeOut" }}
      onMouseDown={(event) => event.preventDefault()}
      className="flex flex-col gap-1"
    >
      {message !== null && (
        <p
          role="alert"
          data-testid="quick-syntax-message"
          className="text-small text-destructive"
        >
          {message}
        </p>
      )}
      {menu.keepAsText && <KeepAsTextButton {...menu.keepAsText} />}
      {open && (
        <div className="rounded-lg border border-border p-1">
          {status !== null && (
            <p className="px-3 py-2 text-small text-muted-foreground">
              {status}
            </p>
          )}
          {step ? (
            <CreateStep step={step} disabled={menu.creating} />
          ) : (
            <ul
              id={menu.id}
              role="listbox"
              aria-label={menu.label ?? undefined}
              className="max-h-64 overflow-y-auto overscroll-contain"
            >
              {menu.items.map((item) => (
                <Option
                  key={item.key}
                  id={syntaxOptionId(menu.id, item.key)}
                  item={item}
                  active={menu.activeKey === item.key}
                  disabled={menu.creating}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </motion.div>
  );
}

function Option({
  id,
  item,
  active,
  disabled,
}: {
  id: string;
  item: SyntaxItem;
  active: boolean;
  disabled: boolean;
}) {
  const Icon = item.kind === "match" ? null : ICONS[item.kind];
  return (
    <li role="presentation">
      <button
        id={id}
        type="button"
        role="option"
        aria-selected={active}
        tabIndex={-1}
        disabled={disabled}
        onClick={item.run}
        data-highlighted={active ? "" : undefined}
        className={cn(chipItemClass, item.kind === "keep" && "font-medium")}
      >
        {Icon && (
          <Icon
            aria-hidden="true"
            className="size-4 shrink-0 text-link"
            strokeWidth={2}
          />
        )}
        <span className="min-w-0 break-words">
          {item.label}
          {item.detail && (
            <>
              {" "}
              <span className="font-normal text-muted-foreground">
                {[DETAIL_SEPARATOR, item.detail].join(" ")}
              </span>
            </>
          )}
        </span>
      </button>
    </li>
  );
}

/** Sous le message de jeton non résolu : le geste d'Échap, au doigt. */
export function KeepAsTextButton({
  label,
  disabled,
  run,
}: NonNullable<QuickSyntaxMenuModel["keepAsText"]>) {
  return (
    <button
      type="button"
      // L'appui ne prend pas le focus : le clavier iOS reste sur le champ.
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
      disabled={disabled}
      className={cn(chipTriggerClass, "self-start text-left")}
    >
      <TextCursorInput
        aria-hidden="true"
        className="size-4 shrink-0 text-link"
        strokeWidth={2}
      />
      <span className="min-w-0 break-words">{label}</span>
    </button>
  );
}

export function CreateStep({
  step,
  disabled,
}: {
  step: NonNullable<QuickSyntaxMenuModel["step"]>;
  disabled: boolean;
}) {
  const t = useTranslations("tasks.quickAdd.syntax");
  return (
    <div data-testid="quick-syntax-step" className="flex flex-col gap-3 p-2">
      <p className="text-body font-semibold break-words">{step.title}</p>
      <Choices
        label={t("space")}
        options={step.spaces}
        value={step.spaceId}
        onChoose={(id) => id !== null && step.onSpace(id)}
        disabled={disabled}
      />
      {step.isClient && step.parents.length > 0 && (
        <Choices
          label={t("parent")}
          none={t("noParent")}
          options={step.parents}
          value={step.parentId}
          onChoose={step.onParent}
          disabled={disabled}
        />
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={step.onCancel}
          disabled={disabled}
          className={chipTriggerClass}
        >
          {t("cancel")}
        </button>
        <button
          type="button"
          onClick={step.onConfirm}
          disabled={disabled || step.spaceId === null}
          className="flex min-h-11 items-center rounded-full bg-primary px-5 text-small font-semibold text-primary-foreground hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60"
        >
          {t("confirm")}
        </button>
      </div>
    </div>
  );
}

/** Choix unique d'un tap (pas de `<select>` : il prendrait le focus du titre). */
function Choices({
  label,
  none,
  options,
  value,
  onChoose,
  disabled,
}: {
  label: string;
  none?: string;
  options: readonly { id: string; name: string }[];
  value: string | null;
  onChoose: (id: string | null) => void;
  disabled: boolean;
}) {
  const all = [
    ...(none === undefined ? [] : [{ id: null, name: none }]),
    ...options,
  ];
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1.5">
      <p className="text-small font-medium text-muted-foreground">{label}</p>
      {/* Marge interne : le défilement ne rogne pas l'anneau de sélection (`ring-2`). */}
      <div className="-m-1 flex max-h-32 flex-wrap gap-2 overflow-y-auto p-1">
        {all.map((option) => (
          <button
            key={option.id ?? "none"}
            type="button"
            aria-pressed={value === option.id}
            disabled={disabled}
            onClick={() => onChoose(option.id)}
            className={cn(
              chipTriggerClass,
              value === option.id
                ? "border-ring text-foreground ring-2 ring-ring"
                : "text-muted-foreground",
            )}
          >
            <span className="truncate">{option.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
