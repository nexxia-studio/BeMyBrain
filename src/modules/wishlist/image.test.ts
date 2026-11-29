// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { UserTx } from "@/db/client";

import { setItemImage } from "./image";

// Sans base : tx factice. L'UPDATE (filtré sur le lien) renvoie `updated`, le SELECT de contrôle `existing`.
const WS = "0b9c1a4e-6f6e-4c52-9a52-0a1b2c3d4e5f";
const ITEM = "1b9c1a4e-6f6e-4c52-9a52-0a1b2c3d4e5f";

function fakeTx(updated: unknown[], existing: unknown[]) {
  const calls = { set: [] as unknown[], selects: 0 };
  const tx = {
    update: () => ({
      set: (values: unknown) => {
        calls.set.push(values);
        return { where: () => ({ returning: async () => updated }) };
      },
    }),
    select: () => ({
      from: () => ({
        where: async () => {
          calls.selects += 1;
          return existing;
        },
      }),
    }),
  } as unknown as UserTx;
  return { tx, calls };
}

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (e as { code?: string }).code ?? "autre",
  );

describe("setItemImage : hôte d'image revérifié avant toute requête", () => {
  it.each([
    "https://127.0.0.1/x.png",
    "https://router.lan/x",
    "https://[::1]/x",
    "http://cdn.example/x.png",
    "https://0x7f.1/x.png",
  ])("%s est refusée sans requête", async (image) => {
    const { tx, calls } = fakeTx([{ id: ITEM }], []);
    const forUrl = "https://boutique.example/";

    expect(await codeOf(setItemImage(WS, ITEM, image, forUrl, tx))).toBe(
      "invalid_url",
    );
    expect(calls.set).toEqual([]);
    expect(calls.selects).toBe(0);
  });
});

describe("setItemImage", () => {
  it("lien inchangé : l'image est posée (applied: true), sans second contrôle", async () => {
    const { tx, calls } = fakeTx([{ id: ITEM }], []);

    const out = await setItemImage(
      WS,
      ITEM,
      "https://exemple.com/a.png",
      "https://exemple.com/a",
      tx,
    );

    expect(out).toEqual({ applied: true });
    expect(calls.set).toEqual([{ imageUrl: "https://exemple.com/a.png" }]);
    expect(calls.selects).toBe(0);
  });

  it("lien changé entre-temps : rien d'écrit, applied: false, aucune erreur", async () => {
    const { tx } = fakeTx([], [{ id: ITEM }]);

    const out = await setItemImage(
      WS,
      ITEM,
      "https://exemple.com/a.png",
      "https://exemple.com/a",
      tx,
    );

    expect(out).toEqual({ applied: false });
  });

  it("souhait inexistant ou étranger : item_not_found", async () => {
    const { tx } = fakeTx([], []);

    const code = await codeOf(
      setItemImage(
        WS,
        ITEM,
        "https://exemple.com/a.png",
        "https://exemple.com/a",
        tx,
      ),
    );

    expect(code).toBe("item_not_found");
  });

  it("refuse une image http:// ou un lien d'origine invalide avant toute requête", async () => {
    const { tx, calls } = fakeTx([{ id: ITEM }], []);

    const image = await codeOf(
      setItemImage(
        WS,
        ITEM,
        "http://exemple.com/a.png",
        "https://exemple.com/a",
        tx,
      ),
    );
    const origin = await codeOf(
      setItemImage(
        WS,
        ITEM,
        "https://exemple.com/a.png",
        "http://exemple.com/a",
        tx,
      ),
    );

    expect(image).toBe("invalid_url");
    expect(origin).toBe("invalid_url");
    expect(calls.set).toEqual([]);
  });
});
