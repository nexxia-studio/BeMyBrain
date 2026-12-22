"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Puces en tête du champ titre : client et catégorie posés. Un tap retire ; le champ garde le focus.
// Pas de couleur à eux (spec) : client à l'encre, catégorie en `muted-foreground`.
import { X } from "lucide-react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";

import { cn } from "@/lib/utils";

import { chipTriggerClass } from "./chip-styles";

type TokenChipsProps = {
  client: string | null;
  category: string | null;
  onRemoveClient: () => void;
  onRemoveCategory: () => void;
  disabled: boolean;
};

export function TokenChips({
  client,
  category,
  onRemoveClient,
  onRemoveCategory,
  disabled,
}: TokenChipsProps) {
  const t = useTranslations("tasks.quickAdd.syntax");
  const chips = [
    client !== null && {
      key: "client",
      name: client,
      label: t("removeClient", { name: client }),
      tone: "text-foreground",
      onRemove: onRemoveClient,
    },
    category !== null && {
      key: "category",
      name: category,
      label: t("removeCategory", { name: category }),
      tone: "text-muted-foreground",
      onRemove: onRemoveCategory,
    },
  ].filter((chip) => chip !== false);
  return chips.map((chip) => (
    <motion.button
      key={chip.key}
      type="button"
      aria-label={chip.label}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={chip.onRemove}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15, ease: "easeOut" }}
      className={cn(chipTriggerClass, chip.tone)}
    >
      <span className="truncate">{chip.name}</span>
      <X aria-hidden="true" className="size-4 shrink-0" strokeWidth={2} />
    </motion.button>
  ));
}
