"use client";

// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Puces des filtres Client et Catégorie actifs, sous l'en-tête, sur mobile seulement (sous 768 px, ADR-008) :
// chaque puce a son × qui retire le filtre de l'adresse (routeur, jamais les cookies). Cible de 44 px.
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { listQueryWith } from "./list-query";

export type ActiveFilter = {
  param: string;
  /** Nom saisi par l'utilisateur, ou « Sans client » traduit. */
  label: string;
};

export function ActiveFilterChips({ filters }: { filters: ActiveFilter[] }) {
  const t = useTranslations("tasks.filters");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  if (filters.length === 0) return null;

  function remove(param: string) {
    router.replace(
      `${pathname}${listQueryWith(Object.fromEntries(searchParams.entries()), param, null)}`,
    );
  }

  return (
    <ul aria-label={t("active")} className="flex flex-wrap gap-2 md:hidden">
      {filters.map((filter) => (
        <li key={filter.param}>
          <button
            type="button"
            onClick={() => remove(filter.param)}
            aria-label={t("remove", { name: filter.label })}
            className="glass flex min-h-11 max-w-full items-center gap-1.5 rounded-full pr-3 pl-4 text-small font-semibold text-foreground"
          >
            <span className="truncate">{filter.label}</span>
            <X aria-hidden="true" className="size-4 shrink-0" strokeWidth={2} />
          </button>
        </li>
      ))}
    </ul>
  );
}
