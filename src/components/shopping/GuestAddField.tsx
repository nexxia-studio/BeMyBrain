"use client";

// Curseurs nexxia-design : VARIANCE 2 · MOTION 1 · DENSITY 5 (comme la page invitée).
// Champ d'ajout de l'invité : même comportement que `QuickAddField` (Entrée ajoute, le champ se vide et garde le
// focus pour enchaîner, lecture seule pendant l'appel, jamais `disabled`, jamais remonté), sans dépendre des
// Server Actions du propriétaire : l'appelant fournit `onSubmit`, qui renvoie le message d'échec ou null.
// Focus rendu au champ de façon synchrone dans le geste (iOS n'ouvre ou ne garde le clavier que pour un focus
// donné dans le geste), `preventScroll` contre le saut de page. Police `text-base` (16 px : sinon iOS zoome),
// zones tactiles de 44 px, 80 caractères (`maxLength`, même borne que cleanLabel côté serveur).
// Collant en bas de la fenêtre ; la page invitée n'a pas de barre d'onglets. `useKeyboardInset` ne change que le
// `bottom` du <form> (iOS recouvre la page sans la redimensionner), jamais l'arbre.
// Après un `await`, la mise à jour est remise dans `startTransition` (gotcha : sinon le champ se vide trop tard).
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState, useTransition } from "react";

import { useKeyboardInset } from "@/lib/use-keyboard-inset";
import { SHOPPING_LABEL_MAX } from "@/modules/shopping/limits";

import { leavesForm } from "./QuickAddField";
import { SavingStatus } from "./SavingStatus";

type GuestAddFieldProps = {
  /** Ajoute l'article ; renvoie le message d'échec à afficher, ou null si c'est enregistré. */
  onSubmit: (label: string) => Promise<string | null>;
};

export function GuestAddField({ onSubmit }: GuestAddFieldProps) {
  const t = useTranslations("shopping.quickAdd");
  const errorId = useId();
  const inputId = useId();
  const [focused, setFocused] = useState(false);
  const keyboardInset = useKeyboardInset(focused);
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);

  function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Synchrone, dans le geste (Entrée ou bouton) : garde le clavier d'iOS ouvert.
    inputRef.current?.focus({ preventScroll: true });
    if (label.trim() === "" || pending) return;
    setError(null);
    startTransition(async () => {
      const failure = await onSubmit(label);
      startTransition(() => {
        if (failure === null) setLabel("");
        else setError(failure);
      });
    });
  }

  return (
    <form
      onSubmit={add}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (leavesForm(event.currentTarget, event.relatedTarget))
          setFocused(false);
      }}
      style={
        keyboardInset > 0
          ? { bottom: `calc(${keyboardInset}px + var(--space-grid))` }
          : undefined
      }
      className="glass sticky bottom-page z-(--z-sticky) mt-auto flex flex-col gap-1.5 rounded-tile p-3"
    >
      <div className="flex min-h-5 items-baseline justify-between gap-2">
        <label
          htmlFor={inputId}
          className="text-small font-medium text-muted-foreground"
        >
          {t("label")}
        </label>
        <SavingStatus pending={pending} />
      </div>
      <div className="flex min-h-11 items-center rounded-lg border border-input bg-row has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-[input:read-only]:opacity-60">
        <label
          htmlFor={inputId}
          aria-hidden="true"
          className="flex size-11 shrink-0 cursor-text items-center justify-center text-muted-foreground"
        >
          <Plus className="size-4.5" strokeWidth={2} />
        </label>
        <input
          id={inputId}
          ref={inputRef}
          type="text"
          value={label}
          readOnly={pending}
          maxLength={SHOPPING_LABEL_MAX}
          autoComplete="off"
          enterKeyHint="send"
          placeholder={t("placeholder")}
          aria-describedby={error !== null ? errorId : undefined}
          onChange={(event) => setLabel(event.target.value)}
          className="min-h-11 min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
        />
        <button
          type="submit"
          className="min-h-11 shrink-0 rounded-lg px-4 text-body font-medium text-link outline-none focus-visible:outline-2 focus-visible:outline-ring"
        >
          {t("submit")}
        </button>
      </div>
      {error !== null && (
        <p id={errorId} role="alert" className="text-caption text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
