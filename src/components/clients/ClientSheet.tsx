"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 3 · DENSITY 6.
// Feuille de création et d'édition d'un client : la coque `ListSheet` des listes (opaque, tiroir bas sur
// mobile, focus piégé, Échap) autour de `ClientForm`. Le contenu est remonté à chaque ouverture (`key`), donc
// jamais d'état d'une feuille précédente.
// raccourci: le focus de départ va au champ Nom (`initialFocus`) — sur iPhone il n'ouvre pas le clavier (focus
// hors geste, gotchas) ; un tap sur le champ l'ouvre. Relais synchrone si Antoine le juge gênant.
import { useTranslations } from "next-intl";
import { type RefObject, useRef } from "react";

import type { ClientRow } from "@/modules/clients/screen";

import { ListSheet } from "../shopping/ListSheet";
import { ClientForm, type ClientActions, type SheetTarget } from "./ClientForm";

export type { SheetTarget } from "./ClientForm";

type ClientSheetProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: SheetTarget | null;
  clients: ClientRow[];
  actions: ClientActions;
  onDone: () => void;
  finalFocus: RefObject<HTMLElement | null>;
};

export function ClientSheet({
  open,
  onOpenChange,
  target,
  clients,
  actions,
  onDone,
  finalFocus,
}: ClientSheetProps) {
  const t = useTranslations("clients.sheet");
  const nameRef = useRef<HTMLInputElement>(null);
  if (target === null) return null;

  return (
    <ListSheet
      open={open}
      onOpenChange={onOpenChange}
      title={target.mode === "create" ? t("createTitle") : t("editTitle")}
      description={t("inSpace", { space: target.space.name })}
      initialFocus={nameRef}
      finalFocus={finalFocus}
    >
      <ClientForm
        key={target.mode === "edit" ? target.client.id : "create"}
        target={target}
        clients={clients}
        actions={actions}
        onDone={onDone}
        nameRef={nameRef}
      />
    </ListSheet>
  );
}
