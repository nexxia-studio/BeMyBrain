"use client";

import { useEffect } from "react";

type FullReloadProps = {
  to: string;
};

// Navigation complète vers une page dont la CSP est propre à la route (Wishlist) : une redirection côté
// serveur depuis /login serait une navigation douce, qui garde la CSP du document de départ.
export function FullReload({ to }: FullReloadProps) {
  useEffect(() => {
    window.location.assign(to);
  }, [to]);
  return null;
}
