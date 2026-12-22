"use client";

import { useEffect } from "react";

type FullReloadProps = {
  to: string;
};

// Navigation complète vers une page dont la CSP est propre à la section (/lists/*) : une redirection côté
// serveur depuis /login serait une navigation douce, qui garde la CSP du document de départ.
// `replace` : /login ne reste pas dans l'historique, le retour arrière ne renvoie pas sur la page de la section.
export function FullReload({ to }: FullReloadProps) {
  useEffect(() => {
    window.location.replace(to);
  }, [to]);
  return null;
}
