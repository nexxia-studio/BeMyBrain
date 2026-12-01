import { expect, test } from "@playwright/test";

import fr from "../messages/fr.json";
import { signIn } from "./session";

// BRAIN-104 : à 390 px, les trois priorités du formulaire Wishlist tiennent sur leur ligne sans que « Moyenne »
// ne soit tronqué (« Moye… ») : les libellés se partagent la ligne selon leur largeur (`flex-auto`, pas trois tiers égaux), lisibles en entier (scrollWidth ≤ clientWidth).
test.use({ locale: "fr-FR", viewport: { width: 390, height: 844 } });

test("@mobile les priorités du formulaire Wishlist ne sont pas tronquées à 390 px", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/lists/wishlist");
  await expect(
    page.getByRole("radio", { name: fr.wishlist.priorities.medium }),
  ).toBeAttached();
  const measures = await page.evaluate((names) => {
    return names.map((name) => {
      const el = [
        ...document.querySelectorAll('[data-testid="wishlist-priority-label"]'),
      ].find((node) => node.textContent === name) as HTMLElement | undefined;
      return el
        ? { name, scroll: el.scrollWidth, client: el.clientWidth }
        : { name, scroll: -1, client: -1 };
    });
  }, Object.values(fr.wishlist.priorities));
  for (const m of measures) {
    expect(m.scroll, m.name).toBeGreaterThan(0);
    expect(m.scroll, m.name).toBeLessThanOrEqual(m.client);
  }
});
