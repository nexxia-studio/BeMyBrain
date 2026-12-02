"use client";

// Retire de l'adresse un filtre client ou catégorie que la page a ignoré (identifiant introuvable, archivé, ou
// devenu incompatible après un changement du filtre d'espace). Routeur seulement : aucun cookie. Ne rend rien.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

import {
  CATEGORY_PARAM,
  CLIENT_PARAM,
  listQuery,
  type RefFilters,
} from "./list-query";

export function FilterUrlSync({ filters }: { filters: RefFilters }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    const stale = [
      [CLIENT_PARAM, filters.client],
      [CATEGORY_PARAM, filters.category],
    ].filter(([param, effective]) => searchParams.has(param!) && !effective);
    if (stale.length === 0) return;
    const search: Record<string, string> = Object.fromEntries(
      searchParams.entries(),
    );
    for (const [param] of stale) delete search[param!];
    router.replace(`${pathname}${listQuery(search)}`);
  }, [filters, pathname, router, searchParams]);

  return null;
}
