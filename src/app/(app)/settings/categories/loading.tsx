// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Chargement de `/settings/categories` (DESIGN.md § 5 « États de chargement — givre ») : le vrai en-tête, puis des
// tuiles givrées dans une colonne bornée comme la liste (max-w-3xl). CSS pur. Pas de pastille.
// raccourci: squelette générique (nombre d'espaces et de catégories inconnu avant la lecture) — le calquer sur la
// vraie liste si le saut de mise en page gêne.
import { getTranslations } from "next-intl/server";

import { FrostTile } from "@/components/loading/FrostTile";
import { PageHeader } from "@/components/shell/PageHeader";

export default async function CategoriesLoading() {
  const t = await getTranslations("taskCategories");

  return (
    <main aria-busy="true" className="flex flex-1 flex-col gap-grid">
      <PageHeader title={t("title")} contextFilter={false} />
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      <div
        aria-hidden="true"
        data-testid="categories-frost"
        className="flex w-full max-w-3xl flex-col gap-grid"
      >
        <FrostTile index={1} className="h-48" />
        <FrostTile index={2} className="h-32" />
      </div>
    </main>
  );
}
