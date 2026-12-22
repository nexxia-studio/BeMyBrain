// `test` de Playwright avec un résumé réseau des échecs (BRAIN-119). Aucune trace Playwright : la fixture écoute
// les événements du contexte (request, response, requestfailed) et les navigations du cadre principal de chaque page
// (framenavigated, document comme historique), chacun daté depuis le début du test, et n'écrit `reseau.txt` dans le
// dossier de sortie du test que si le test échoue. Active seulement si E2E_NETWORK_SUMMARY est posée (CI e2e). Ne couvre pas un contexte
// créé à la main par `browser.newContext()`.
import { type Page, test as base, type Request } from "@playwright/test";
import { writeFileSync } from "node:fs";

import { type NetEntry, summarize } from "./network-summary";

export * from "@playwright/test";

export const test = base.extend<{ networkSummary: undefined }>({
  networkSummary: [
    async ({ context }, use, testInfo) => {
      if (!process.env.E2E_NETWORK_SUMMARY) {
        await use(undefined);
        return;
      }
      const begin = Date.now();
      const started = new Map<Request, number>();
      const entries: NetEntry[] = [];
      const describe = (request: Request) => ({
        method: request.method(),
        url: request.url(),
        rsc: request.headers()["rsc"] !== undefined,
      });
      const watchNavigations = (page: Page) =>
        page.on("framenavigated", (frame) => {
          if (frame !== page.mainFrame()) return;
          entries.push({
            method: "",
            url: frame.url(),
            rsc: false,
            kind: "navigation",
            ms: 0,
            at: Date.now() - begin,
          });
        });
      context.pages().forEach(watchNavigations);
      context.on("page", watchNavigations);
      context.on("request", (request) => started.set(request, Date.now()));
      context.on("response", (response) => {
        const request = response.request();
        const t0 = started.get(request);
        started.delete(request);
        entries.push({
          ...describe(request),
          kind: "response",
          status: response.status(),
          ms: t0 === undefined ? 0 : Date.now() - t0,
          at: Date.now() - begin,
        });
      });
      context.on("requestfailed", (request) => {
        const t0 = started.get(request);
        started.delete(request);
        entries.push({
          ...describe(request),
          kind: "failed",
          failure: request.failure()?.errorText,
          ms: t0 === undefined ? 0 : Date.now() - t0,
          at: Date.now() - begin,
        });
      });
      await use(undefined);
      if (testInfo.status === testInfo.expectedStatus) return;
      const now = Date.now();
      for (const [request, t0] of started) {
        entries.push({
          ...describe(request),
          kind: "pending",
          ms: now - t0,
          at: t0 - begin,
        });
      }
      writeFileSync(testInfo.outputPath("reseau.txt"), summarize(entries));
    },
    { auto: true },
  ],
});
