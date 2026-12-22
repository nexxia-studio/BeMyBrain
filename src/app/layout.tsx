import type { Metadata, Viewport } from "next";
import { Inter, Space_Grotesk } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { cookies, headers } from "next/headers";

import { CspSectionGuard } from "@/components/csp/CspSectionGuard";
import { SignaturePrehideScript } from "@/components/signature/SignaturePrehideScript";
import { CSP_SECTION_HEADER, parseCspSection } from "@/lib/csp-section";
import {
  dataThemeFor,
  parseThemePreference,
  THEME_COOKIE,
  themeColorFor,
} from "@/lib/theme-preference";

import "./globals.css";

// Polices de DESIGN.md : Inter (texte), Space Grotesk (titres, chiffres). Variables lues par @theme.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  display: "swap",
});

// viewportFit "cover" : en standalone iOS, la page s'étend sous la barre d'accueil et, en paysage,
// sous l'encoche ; la barre d'état reste opaque (statusBarStyle "default", --safe-top = 0 en portrait).
// La coque (tâche 14) s'en écarte avec --safe-bottom et les côtés (globals.css, DESIGN.md § 9).
// interactiveWidget "resizes-content" : sur Android, le clavier réduit la page, le tiroir d'ajout rapide
// remonte avec elle (iOS l'ignore : src/lib/use-keyboard-inset.ts).
// Thème (BRAIN-77) : theme-color et color-scheme suivent le cookie NEXT_THEME (par media en mode système).
export async function generateViewport(): Promise<Viewport> {
  const pref = await readThemePreference();
  return {
    themeColor: themeColorFor(pref),
    colorScheme: pref === "system" ? "light dark" : pref,
    viewportFit: "cover",
    interactiveWidget: "resizes-content",
  };
}

async function readThemePreference() {
  const cookieStore = await cookies();
  return parseThemePreference(cookieStore.get(THEME_COOKIE)?.value);
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app");

  return {
    title: t("name"),
    description: t("description"),
    // PWA iOS (ADR-008) : barre d'état « default » = iOS l'adapte au thème du système (texte sombre sur
    // fond clair, clair sur fond sombre) ; « black-translucent » forcerait un texte blanc en thème clair.
    // Un thème forcé différent du système n'est pas suivi par la barre (limite assumée, à valider sur iPhone).
    appleWebApp: {
      capable: true,
      title: t("name"),
      statusBarStyle: "default",
    },
    icons: {
      apple: { url: "/icons/apple-touch-icon.png", sizes: "180x180" },
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [locale, pref, requestHeaders] = await Promise.all([
    getLocale(),
    readThemePreference(),
    headers(),
  ]);
  // Section de CSP posée par le proxy (jamais par le client) ; absente ou inconnue : aucun attribut.
  const cspSection = parseCspSection(requestHeaders.get(CSP_SECTION_HEADER));

  return (
    // suppressHydrationWarning : le script de masquage pose data-signature-pending sur <html> avant
    // l'hydratation (attributs de cet élément seulement, pas de ses enfants).
    <html
      suppressHydrationWarning
      lang={locale}
      data-theme={dataThemeFor(pref)}
      data-csp-section={cspSection}
      className={`${inter.variable} ${spaceGrotesk.variable} h-full antialiased`}
    >
      <head>
        {/* Avant toute peinture : masque les cibles des moments signature encore à jouer (ADR-006). */}
        <SignaturePrehideScript />
      </head>
      <body className="min-h-full flex flex-col">
        {/* Sans section valide (page invitée, requête hors proxy) : aucun garde-fou. */}
        {cspSection !== undefined && <CspSectionGuard />}
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
