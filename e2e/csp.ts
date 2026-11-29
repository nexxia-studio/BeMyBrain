import type { Page } from "@playwright/test";

/**
 * Relève toute violation de la CSP sur la page (événement du navigateur et message de console).
 * À appeler avant la première navigation ; lire le tableau renvoyé en fin de test.
 */
export async function watchCspViolations(page: Page): Promise<string[]> {
  const violations: string[] = [];
  await page.exposeFunction("__reportCspViolation", (message: string) => {
    violations.push(message);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (
        window as unknown as { __reportCspViolation: (m: string) => void }
      ).__reportCspViolation(
        `${event.violatedDirective} ${event.blockedURI || "inline"}`,
      );
    });
  });
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) {
      violations.push(message.text());
    }
  });
  return violations;
}

// PNG de 1 × 1 pixel, servi de mémoire par l'interception : aucune requête réseau réelle, aucun accès internet.
const PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
// Hôte factice (TLD réservé `.test`) : jamais résolu, la route répond avant le réseau.
const FAKE_IMAGE_URL = "https://images.e2e-envies.test/pixel.png";

export type ImageProbe = {
  /** L'image distante s'est chargée (naturalWidth > 0). */
  loaded: boolean;
  /** Le navigateur a signalé une violation de `img-src`. */
  violated: boolean;
  /** Requêtes qui ont atteint l'interception (une image refusée par la CSP n'en produit aucune). */
  requests: number;
  /** En-têtes `Referer` vus par l'interception (doit rester vide : Referrer-Policy: no-referrer). */
  referers: string[];
};

/**
 * Ajoute un `<img>` vers un hôte https factice dans la page courante et dit s'il a pu se charger.
 * La requête est interceptée (`page.route`) et reçoit un PNG minuscule : on observe la CSP du document, pas
 * le réseau. Une page dont `img-src` n'admet pas `https:` refuse l'image avant toute requête.
 */
export async function probeRemoteImage(
  page: Page,
  options: { referrerPolicy?: ReferrerPolicy } = {},
): Promise<ImageProbe> {
  const referers: string[] = [];
  let requests = 0;
  await page.route(FAKE_IMAGE_URL, async (route) => {
    requests += 1;
    const referer = await route.request().headerValue("referer");
    if (referer !== null) referers.push(referer);
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      body: PIXEL_PNG,
    });
  });
  try {
    const result = await page.evaluate(
      async ({ url, referrerPolicy }) => {
        let violated = false;
        let onViolated: () => void = () => {};
        const violationSeen = new Promise<void>((resolve) => {
          onViolated = resolve;
        });
        const onViolation = (event: SecurityPolicyViolationEvent) => {
          if (event.violatedDirective.startsWith("img-src")) {
            violated = true;
            onViolated();
          }
        };
        document.addEventListener("securitypolicyviolation", onViolation);
        const img = document.createElement("img");
        img.alt = "";
        if (referrerPolicy) img.referrerPolicy = referrerPolicy;
        await new Promise<void>((resolve) => {
          img.onload = () => resolve();
          img.onerror = () => resolve();
          img.src = url;
          document.body.appendChild(img);
        });
        // `error` peut précéder `securitypolicyviolation` : attendre l'événement, borné à 250 ms.
        await Promise.race([
          violationSeen,
          new Promise((resolve) => setTimeout(resolve, 250)),
        ]);
        document.removeEventListener("securitypolicyviolation", onViolation);
        img.remove();
        return { loaded: img.naturalWidth > 0, violated };
      },
      { url: FAKE_IMAGE_URL, referrerPolicy: options.referrerPolicy },
    );
    return { ...result, requests, referers };
  } finally {
    await page.unroute(FAKE_IMAGE_URL);
  }
}
