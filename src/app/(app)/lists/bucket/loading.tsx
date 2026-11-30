// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// Chargement de `/lists/bucket` (DESIGN.md § 5 « États de chargement — givre »), comme la Wishlist : le vrai
// en-tête, puis des tuiles de verre givrées dans une colonne bornée comme la liste (max-w-3xl). CSS pur, aucune
// boucle. Pas de pastille (`contextFilter: false`).
// raccourci: squelette générique (nombre d'éléments inconnu avant la lecture) — le calquer sur la vraie liste si le
// saut de mise en page gêne.
import { getTranslations } from "next-intl/server";

import { FrostTile } from "@/components/loading/FrostTile";
import { PageHeader } from "@/components/shell/PageHeader";

export default async function BucketLoading() {
  const t = await getTranslations("bucket");

  return (
    <main aria-busy="true" className="flex flex-1 flex-col gap-grid">
      <PageHeader title={t("title")} contextFilter={false} />
      <p role="status" className="sr-only">
        {t("loading")}
      </p>
      <div
        aria-hidden="true"
        data-testid="bucket-frost"
        className="flex w-full max-w-3xl flex-col gap-grid"
      >
        <FrostTile index={1} className="h-40" />
        <FrostTile index={2} className="h-32" />
        <FrostTile index={3} className="h-32" />
      </div>
    </main>
  );
}
