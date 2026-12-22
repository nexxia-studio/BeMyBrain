// Curseurs nexxia-design (spec todo-pro, UI) : VARIANCE 3 · MOTION 4 · DENSITY 6.
// `/settings/clients` : titre, puis une tuile par espace Pro. Lecture côté serveur uniquement, avec la session
// (jeton et `workspaceId` de la session, jamais d'un paramètre). Ne dépend pas du filtre d'espace : pas de pastille.
import { getTranslations } from "next-intl/server";

import { ClientList } from "@/components/clients/ClientList";
import { PageHeader } from "@/components/shell/PageHeader";
import { requireSessionWithToken } from "@/lib/session";
import { loadClientsScreen } from "@/modules/clients/load";

import {
  archiveClient,
  createClient,
  unarchiveClient,
  updateClient,
} from "./actions";

export default async function ClientsPage() {
  const [{ session, token }, t] = await Promise.all([
    requireSessionWithToken(),
    getTranslations("clients"),
  ]);
  const spaces = await loadClientsScreen(token, session.workspaceId);

  return (
    <main className="flex flex-1 flex-col gap-grid">
      <PageHeader title={t("title")} contextFilter={false} />
      <ClientList
        spaces={spaces}
        actions={{
          create: createClient,
          update: updateClient,
          archive: archiveClient,
          unarchive: unarchiveClient,
        }}
      />
    </main>
  );
}
