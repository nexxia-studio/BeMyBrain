"use client";

// Soulignement en pointillé des jetons désarmés (spec todo-pro) : calque transparent sous la saisie, même
// police et même défilement horizontal que le champ. Partagé par l'ajout rapide et la palette.
import { type Ref, type RefObject, useLayoutEffect, useRef } from "react";

import type { QuickToken } from "@/modules/tasks/quick-syntax";

/** Référence du calque, et recalage sur le défilement du champ (à chaque rendu, défilement et sélection). */
export function useDisarmedMirror(
  inputRef: RefObject<HTMLInputElement | null>,
) {
  const mirror = useRef<HTMLSpanElement>(null);
  function syncMirror() {
    if (mirror.current && inputRef.current) {
      mirror.current.scrollLeft = inputRef.current.scrollLeft;
    }
  }
  useLayoutEffect(syncMirror);
  return { mirror, syncMirror };
}

export function DisarmedUnderline({
  ref,
  text,
  tokens,
}: {
  ref: Ref<HTMLSpanElement>;
  text: string;
  tokens: readonly QuickToken[];
}) {
  if (tokens.length === 0) return null;
  return (
    <span
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center overflow-hidden text-base whitespace-pre text-transparent"
    >
      {tokens.map((token, index) => (
        <span key={token.start}>
          {text.slice(tokens[index - 1]?.end ?? 0, token.start)}
          <span
            data-testid="disarmed-token"
            className="underline decoration-muted-foreground decoration-dashed underline-offset-4"
          >
            {token.raw}
          </span>
        </span>
      ))}
      <span>{text.slice(tokens.at(-1)!.end)}</span>
    </span>
  );
}
