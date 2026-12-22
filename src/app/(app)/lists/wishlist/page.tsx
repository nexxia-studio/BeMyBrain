// Curseurs nexxia-design (spec listes, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// `/lists/wishlist` : titre, formulaire d'ajout en ligne, puis les envies (à acheter, achetées repliées). Lecture
// côté serveur uniquement, avec la session (jeton et `workspaceId` de la session, jamais d'un paramètre) ; le côté
// Privé est gardé par le layout de `/lists`. Ne dépend pas du filtre d'espace : pas de pastille.
// Catégories : la page pose d'abord le jeu de base (`bootstrapListCategories`, idempotent, sa propre transaction
// d'écriture : la lecture n'écrit rien), puis lit ; le libellé d'une catégorie de base suit la langue, une
// catégorie renommée garde son texte (`resolveCategoryLabel`).
// CSP : `img-src https:` est posé par le proxy sur cette route seulement (tâche 44) ; l'entrée dans la page se
// fait par un rechargement complet (tâche 48).
import { getTranslations } from "next-intl/server";

import { PageHeader } from "@/components/shell/PageHeader";
import { WishlistList } from "@/components/wishlist/WishlistList";
import { requireSessionWithToken } from "@/lib/session";
import { resolveCategoryLabel } from "@/modules/categories/label";
import { bootstrapListCategories } from "@/modules/categories/load";
import { OTHER_KEY } from "@/modules/categories/base";
import { loadWishlist } from "@/modules/wishlist/load";

export default async function WishlistPage() {
  const [{ session, token }, t, tCategories] = await Promise.all([
    requireSessionWithToken(),
    getTranslations("wishlist"),
    getTranslations("categories"),
  ]);
  await bootstrapListCategories(token, session.workspaceId, "wishlist");
  const screen = await loadWishlist(token, session.workspaceId);
  const categories = screen.categories.map((category) => ({
    id: category.id,
    label: resolveCategoryLabel(category, (path) => tCategories(path as never)),
    key: category.key,
    isOther: category.key === OTHER_KEY,
  }));

  return (
    <main className="flex flex-1 flex-col gap-grid">
      <PageHeader title={t("title")} contextFilter={false} />
      <WishlistList
        open={screen.open}
        purchased={screen.purchased}
        categories={categories}
      />
    </main>
  );
}
