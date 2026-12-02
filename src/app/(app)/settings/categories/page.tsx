// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// `/settings/categories` : titre, puis un segment par espace Pro et la tuile de l'espace choisi. Lecture côté serveur uniquement, avec la session
// (jeton et `workspaceId` de la session, jamais d'un paramètre). Ne dépend pas du filtre d'espace : pas de pastille.
import { getTranslations } from "next-intl/server";

import { CategoryList } from "@/components/clients/CategoryList";
import { PageHeader } from "@/components/shell/PageHeader";
import { requireSessionWithToken } from "@/lib/session";
import { loadCategoriesScreen } from "@/modules/tasks/categories-load";

import {
  archiveCategory,
  createStarterCategories,
  moveCategory,
  saveCategory,
  unarchiveCategory,
} from "./actions";

export default async function CategoriesPage() {
  const [{ session, token }, t] = await Promise.all([
    requireSessionWithToken(),
    getTranslations("taskCategories"),
  ]);
  const spaces = await loadCategoriesScreen(token, session.workspaceId);

  return (
    <main className="flex flex-1 flex-col gap-grid">
      <PageHeader title={t("title")} contextFilter={false} />
      <CategoryList
        spaces={spaces}
        actions={{
          save: saveCategory,
          move: moveCategory,
          archive: archiveCategory,
          unarchive: unarchiveCategory,
          createStarter: createStarterCategories,
        }}
      />
    </main>
  );
}
