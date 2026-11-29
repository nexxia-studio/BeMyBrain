// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// `/lists/bucket` : titre, formulaire d'ajout en ligne, puis les envies de vie (à faire, faites repliées). Lecture
// côté serveur uniquement, avec la session (jeton et `workspaceId` de la session, jamais d'un paramètre) ; le côté
// Privé est gardé par le layout de `/lists`. Ne dépend pas du filtre d'espace : pas de pastille.
// Catégories : la page pose d'abord le jeu de base (`bootstrapListCategories`, idempotent, sa propre transaction
// d'écriture : la lecture n'écrit rien), puis lit ; le libellé d'une catégorie de base suit la langue, une
// catégorie renommée garde son texte (`resolveCategoryLabel`). CSP de base : aucune image dans cet écran.
import { getTranslations } from "next-intl/server";

import { BucketList } from "@/components/bucket/BucketList";
import { PageHeader } from "@/components/shell/PageHeader";
import { loadBucket } from "@/modules/bucket/load";
import { OTHER_KEY } from "@/modules/categories/base";
import { resolveCategoryLabel } from "@/modules/categories/label";
import { bootstrapListCategories } from "@/modules/categories/load";
import { requireSessionWithToken } from "@/lib/session";

export default async function BucketPage() {
  const [{ session, token }, t, tCategories] = await Promise.all([
    requireSessionWithToken(),
    getTranslations("bucket"),
    getTranslations("categories"),
  ]);
  await bootstrapListCategories(token, session.workspaceId, "bucket");
  const screen = await loadBucket(token, session.workspaceId);
  const categories = screen.categories.map((category) => ({
    id: category.id,
    label: resolveCategoryLabel(category, (path) => tCategories(path as never)),
    isOther: category.key === OTHER_KEY,
  }));

  return (
    <main className="flex flex-1 flex-col gap-grid">
      <PageHeader title={t("title")} contextFilter={false} />
      <BucketList
        open={screen.open}
        done={screen.done}
        categories={categories}
      />
    </main>
  );
}
