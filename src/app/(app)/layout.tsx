// Curseurs nexxia-design (DESIGN.md § 1, coque) : VARIANCE 4 · MOTION 5 · DENSITY 5.
// Coque de l'app (DESIGN.md § 5–6, § 9). Repli : sous 1024 px, nom + pilule en haut et barre d'onglets
// flottante en bas (le contenu réserve sa hauteur) ; à partir de 1024 px, en-tête en verre + barre
// latérale + contenu, ≤ 1400 px centré. Côtés écartés des zones sûres iOS (paysage).
import { SignOutButton } from "@/components/auth/SignOutButton";
import { ContextFilter } from "@/components/shell/ContextFilter";
import { MotionRoot } from "@/components/shell/MotionRoot";
import { ShellHeader } from "@/components/shell/ShellHeader";
import { ShellScopeProvider } from "@/components/shell/ShellScopeProvider";
import { Sidebar } from "@/components/shell/Sidebar";
import { TabBar } from "@/components/shell/TabBar";
import { TabBarVisibilityProvider } from "@/components/shell/TabBarVisibility";
import { signOut } from "@/lib/auth/actions";
import { loadContextFilter, loadShellScope } from "@/lib/context-filter";
import { readSide } from "@/lib/preferences";
import { requireSession } from "@/lib/session";

export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Second verrou après le proxy. Pas suffisant seul (non réexécuté en navigation client, ignoré par
  // les Server Actions) : chaque page et chaque action non publique appelle aussi requireSession.
  await requireSession();
  // Filtre d'espace du côté actif (Privé ou Pro) : mémoïsé, l'en-tête de page (PageHeader) le relit
  // sans seconde requête. L'ajout rapide et la palette en tirent le côté et l'espace affichés (même lecture,
  // les deux côtés : ShellScopeProvider suit la bascule et le filtre optimistes).
  const [side, filter, shell] = await Promise.all([
    readSide(),
    loadContextFilter(),
    loadShellScope(),
  ]);

  return (
    <MotionRoot>
      <ShellScopeProvider shell={shell}>
        <TabBarVisibilityProvider>
          <div className="flex min-h-dvh flex-col pr-safe-right pl-safe-left">
            <div className="mx-auto flex w-full max-w-content flex-1 flex-col gap-grid px-page pt-page-top pb-tabbar-reserve lg:pb-page">
              <ShellHeader side={side} />
              <div className="flex flex-1 items-start gap-grid">
                <Sidebar
                  side={side}
                  filter={
                    filter ? (
                      <ContextFilter
                        key={filter.side}
                        side={filter.side}
                        contexts={filter.contexts}
                        selected={filter.selected}
                      />
                    ) : null
                  }
                  // Sur ordinateur seulement ; sous 1024 px, la déconnexion est dans les Réglages.
                  footer={
                    <form action={signOut}>
                      <SignOutButton />
                    </form>
                  }
                  className="hidden lg:flex"
                />
                {/* `self-stretch` est vital : sans lui (`items-start`), le contenu ne remplit pas la hauteur et le champ
                  collant des listes (`mt-auto`) ne descend pas au bas de l'écran. Verrouillé par layout.test.tsx. */}
                <div className="flex min-w-0 flex-1 flex-col gap-grid self-stretch">
                  {children}
                </div>
              </div>
            </div>
            <TabBar side={side} className="lg:hidden" />
          </div>
        </TabBarVisibilityProvider>
      </ShellScopeProvider>
    </MotionRoot>
  );
}
