// @vitest-environment node
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  TEST_TLS_CERT,
  TEST_TLS_KEY,
} from "../../../tests/fixtures/tls-test-cert";
import {
  classifyNetworkError,
  extractPreviewMeta,
  extractProductTitle,
  fetchLinkPreview,
} from "./link-preview";

// Espion : garde les options passées à `https.request` (pour éprouver `lookup`), le reste est le vrai module.
const requestOptions = vi.hoisted(() => [] as Record<string, unknown>[]);
vi.mock("node:https", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:https")>();
  const wrapped = ((...args: unknown[]) => {
    requestOptions.push(args[0] as Record<string, unknown>);
    return (actual.request as (...a: unknown[]) => unknown)(...args);
  }) as typeof actual.request;
  return { ...actual, default: actual, request: wrapped };
});

// Le certificat de test ne couvre que example.com : pour éprouver « l'hôte de la page finale décide des places
// de marché », on garde la vraie fonction et on note les hôtes reçus ; `asMarketplace` en force un.
const marketplace = vi.hoisted(() => ({
  seen: [] as string[],
  force: null as string | null,
}));
vi.mock("./product-fields", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./product-fields")>();
  return {
    ...actual,
    isMarketplaceHost: (hostname: string) => {
      marketplace.seen.push(hostname);
      return (
        hostname === marketplace.force || actual.isMarketplaceHost(hostname)
      );
    },
  };
});

// Serveur HTTPS local factice (certificat de test jetable) et résolveur factice : aucune requête réelle.
// `deps.connect` ramène l'adresse vérifiée vers le serveur local ; le nom d'hôte, lui, reste celui de l'URL
// (SNI et certificat vérifiés contre lui).

const PUBLIC_A = "93.184.216.34";
const PUBLIC_B = "93.184.216.35";
const PUBLIC_V6 = "2606:2800:220:1:248:1893:25c8:1946";

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
let handler: Handler = (_req, res) => res.end();
const seenRequests: IncomingMessage[] = [];
const seenServernames: unknown[] = [];
let port = 0;
let server: ReturnType<typeof createServer>;
const connected: string[] = [];
const resolved: string[] = [];

beforeAll(async () => {
  server = createServer(
    { cert: TEST_TLS_CERT, key: TEST_TLS_KEY },
    (req, res) => {
      seenRequests.push(req);
      seenServernames.push((req.socket as { servername?: unknown }).servername);
      res.on("error", () => {});
      handler(req, res);
    },
  );
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((ok) => server.close(() => ok()));
});

afterEach(() => {
  vi.useRealTimers();
  handler = (_req, res) => res.end();
  seenRequests.length = 0;
  seenServernames.length = 0;
  connected.length = 0;
  resolved.length = 0;
  requestOptions.length = 0;
  marketplace.seen.length = 0;
  marketplace.force = null;
});

function html(body: string, status = 200): Handler {
  return (_req, res) => {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
    res.end(body);
  };
}

function makeDeps(table: Record<string, string[]> = {}) {
  return {
    resolve: async (name: string) => {
      resolved.push(name);
      return table[name] ?? [PUBLIC_A];
    },
    connect: (ip: string) => {
      connected.push(ip);
      return { host: "127.0.0.1", port, ca: TEST_TLS_CERT };
    },
  };
}

const NO_FIELDS = { priceCents: null, brand: null, categoryHint: null };

const PAGE = `<!doctype html><html><head><title>x</title>
<meta property="og:title" content="Casque audio &amp; micro">
<meta content='/img/casque.jpg' property='og:image'>
</head><body>corps</body></html>`;

describe("fetchLinkPreview : lien public", () => {
  it("renvoie le titre et l'image d'un lien public", async () => {
    handler = html(PAGE);

    const result = await fetchLinkPreview(
      "https://shop.example.com/p/1",
      makeDeps(),
    );

    expect(result).toEqual({
      ok: true,
      title: "Casque audio & micro",
      imageUrl: "https://shop.example.com/img/casque.jpg",
      ...NO_FIELDS,
    });
  });

  it("accepte une IP littérale publique normalisée (1.2.3.04), sans résolution et sans SNI", async () => {
    handler = html(PAGE);
    const deps = makeDeps();

    const result = await fetchLinkPreview("https://1.2.3.04/", deps);

    expect(result.ok).toBe(true);
    expect(connected).toEqual(["1.2.3.4"]);
    expect(resolved).toEqual([]);
    expect(seenServernames[0] || undefined).toBeUndefined();
    expect(seenRequests[0].headers.host).toBe("1.2.3.4");
  });

  it("résout le nom avec un point final ; SNI et en-tête Host portent le nom sans point", async () => {
    handler = html(PAGE);

    await fetchLinkPreview("https://shop.example.com/", makeDeps());

    expect(resolved).toEqual(["shop.example.com."]);
    expect(seenRequests[0].headers.host).toBe("shop.example.com");
    expect(seenServernames[0]).toBe("shop.example.com");
  });

  it("préfère og:image à twitter:image", async () => {
    handler = html(
      `<head><meta name="twitter:image" content="https://cdn.example.com/t.jpg"><meta property="og:image" content="https://cdn.example.com/o.jpg"></head>`,
    );

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toMatchObject({ imageUrl: "https://cdn.example.com/o.jpg" });
  });

  it("n'envoie ni cookie ni en-tête de l'utilisateur, demande identity et text/html", async () => {
    handler = html(PAGE);

    await fetchLinkPreview("https://shop.example.com/a?b=1", makeDeps());

    const h = seenRequests[0].headers;
    expect(h["accept-encoding"]).toBe("identity");
    expect(h.accept).toMatch(/^text\/html/);
    expect(h.cookie).toBeUndefined();
    expect(h.authorization).toBeUndefined();
    expect(h.referer).toBeUndefined();
    expect(h["user-agent"]).toMatch(/^Mozilla\/5\.0 \(Macintosh/);
    expect(seenRequests[0].url).toBe("/a?b=1");
  });
});

describe("fetchLinkPreview : refus avant toute connexion", () => {
  it.each([
    ["http://", "http://shop.example.com/"],
    ["port différent de 443", "https://shop.example.com:8443/"],
    ["identifiants", "https://user:pass@shop.example.com/"],
    ["localhost", "https://localhost/"],
    ["sous-domaine localhost", "https://app.localhost/"],
    ["IPv4 trompeuse en hexadécimal", "https://0x7f.1/"],
    ["IPv4 mappée en IPv6", "https://[::ffff:7f00:1]/"],
    ["IP privée littérale", "https://10.0.0.1/"],
    ["bouclage littéral", "https://127.0.0.1/"],
    ["métadonnées cloud", "https://169.254.169.254/latest/meta-data/"],
    [
      "URL de plus de 2048 caractères",
      `https://shop.example.com/${"a".repeat(2100)}`,
    ],
    ["URL invalide", "pas une url"],
    ["entrée non textuelle", undefined as unknown as string],
  ])("refuse : %s", async (_nom, url) => {
    const deps = makeDeps();

    const result = await fetchLinkPreview(url, deps);

    expect(result).toEqual({ ok: false, reason: "url_refused" });
    expect(connected).toEqual([]);
    expect(resolved).toEqual([]);
  });

  it("refuse un nom qui résout vers une adresse privée", async () => {
    const deps = makeDeps({ "intranet.example.com.": ["10.1.2.3"] });

    const result = await fetchLinkPreview(
      "https://intranet.example.com/",
      deps,
    );

    expect(result).toEqual({ ok: false, reason: "dns" });
    expect(connected).toEqual([]);
  });

  it("refuse un nom à deux adresses dont une privée (A publique, AAAA privée)", async () => {
    const deps = makeDeps({ "mixte.example.com.": [PUBLIC_A, "fd00::1"] });

    const result = await fetchLinkPreview("https://mixte.example.com/", deps);

    expect(result).toEqual({ ok: false, reason: "dns" });
    expect(connected).toEqual([]);
  });

  it("refuse un nom sans aucune adresse ou dont la résolution échoue", async () => {
    const empty = { ...makeDeps(), resolve: async () => [] };
    const boom = {
      ...makeDeps(),
      resolve: async () => {
        throw new Error("ENOTFOUND 10.9.9.9");
      },
    };

    expect(await fetchLinkPreview("https://a.example.com/", empty)).toEqual({
      ok: false,
      reason: "dns",
    });
    expect(await fetchLinkPreview("https://a.example.com/", boom)).toEqual({
      ok: false,
      reason: "dns",
    });
    expect(connected).toEqual([]);
  });
});

describe("fetchLinkPreview : ordre des adresses", () => {
  it("hôte mixte (AAAA puis A) : l'IPv4 est contactée en premier", async () => {
    handler = html(PAGE);
    const deps = makeDeps({ "double.example.com.": [PUBLIC_V6, PUBLIC_B] });

    const result = await fetchLinkPreview("https://double.example.com/", deps);

    expect(result.ok).toBe(true);
    expect(connected[0]).toBe(PUBLIC_B);
  });

  it("hôte mixte dont l'IPv4 échoue : l'IPv6 est essayée ensuite", async () => {
    handler = html(PAGE);
    const deps = {
      ...makeDeps({ "double.example.com.": [PUBLIC_V6, PUBLIC_B] }),
      connect: (ip: string) => {
        connected.push(ip);
        // IPv4 : port fermé (échec), IPv6 : le serveur local.
        return ip === PUBLIC_B
          ? { host: "127.0.0.1", port: 1, ca: TEST_TLS_CERT }
          : { host: "127.0.0.1", port, ca: TEST_TLS_CERT };
      },
    };

    const result = await fetchLinkPreview("https://double.example.com/", deps);

    expect(result.ok).toBe(true);
    expect(connected).toEqual([PUBLIC_B, PUBLIC_V6]);
  });
});

describe("fetchLinkPreview : connexion qui échoue aussitôt", () => {
  // Cibles dont `connect()` échoue de façon synchrone sur macOS (EAFNOSUPPORT) ; sous Linux l'échec peut
  // être différé : le verrou « lookup jamais synchrone » ci-dessous couvre la cause sur toute plateforme.
  it.each(["ff02::1", "255.255.255.255"])(
    "cible %s : unreachable, aucune exception non rattrapée",
    async (host) => {
      const uncaught: unknown[] = [];
      const onUncaught = (error: unknown) => uncaught.push(error);
      // rawListeners : un écouteur posé par `once` revient tel quel.
      const listeners = process.rawListeners(
        "uncaughtException",
      ) as NodeJS.UncaughtExceptionListener[];
      process.removeAllListeners("uncaughtException");
      process.on("uncaughtException", onUncaught);
      try {
        const deps = {
          resolve: async () => [PUBLIC_V6],
          connect: () => ({ host, port: 443 }),
        };

        const result = await fetchLinkPreview("https://v6.example.com/", deps);
        for (let i = 0; i < 5; i++) {
          await new Promise((done) => setImmediate(done));
        }

        expect(result).toEqual({ ok: false, reason: "unreachable" });
        expect(uncaught.map((e) => (e as { code?: string }).code)).toEqual([]);
      } finally {
        process.removeListener("uncaughtException", onUncaught);
        for (const l of listeners) process.on("uncaughtException", l);
      }
    },
  );

  it("le callback de lookup n'est jamais appelé de façon synchrone", async () => {
    handler = html(PAGE);
    await fetchLinkPreview("https://shop.example.com/", makeDeps());
    const lookup = requestOptions[0].lookup as (
      name: string,
      opts: object,
      cb: (...args: unknown[]) => void,
    ) => void;

    const seen: string[] = [];
    const done = new Promise<void>((ok) => {
      lookup("shop.example.com", {}, (...simple: unknown[]) => {
        seen.push("simple");
        // Seule l'adresse vérifiée (ici la cible locale du test), jamais une résolution.
        expect(simple).toEqual([null, "127.0.0.1", 4]);
        lookup("shop.example.com", { all: true }, (...all: unknown[]) => {
          seen.push("all");
          expect(all).toEqual([null, [{ address: "127.0.0.1", family: 4 }]]);
          ok();
        });
        seen.push("après appel all");
      });
      seen.push("après appel simple");
    });
    await done;

    expect(seen).toEqual([
      "après appel simple",
      "simple",
      "après appel all",
      "all",
    ]);
  });
});

describe("fetchLinkPreview : anti DNS rebinding", () => {
  it("se connecte à l'adresse vérifiée et ne rappelle jamais le résolveur", async () => {
    handler = html(PAGE);
    let calls = 0;
    const deps = {
      ...makeDeps(),
      resolve: async (name: string) => {
        resolved.push(name);
        calls += 1;
        return calls === 1 ? [PUBLIC_A] : ["10.0.0.1"];
      },
    };

    const result = await fetchLinkPreview("https://shop.example.com/", deps);

    expect(result.ok).toBe(true);
    expect(connected).toEqual([PUBLIC_A]);
    expect(calls).toBe(1);
  });

  it("vérifie le certificat contre le nom d'hôte (nom absent du certificat refusé)", async () => {
    handler = html(PAGE);

    const result = await fetchLinkPreview(
      "https://autre-domaine.test/",
      makeDeps(),
    );

    expect(result).toEqual({ ok: false, reason: "tls" });
  });
});

describe("fetchLinkPreview : redirections", () => {
  function chain(n: number): Handler {
    return (req, res) => {
      const step = Number(/^\/r(\d+)$/.exec(req.url ?? "")?.[1] ?? 0);
      if (step < n) {
        res.writeHead(302, { location: `/r${step + 1}` });
        res.end();
        return;
      }
      html(PAGE)(req, res);
    };
  }

  it("suit 3 redirections relatives au plus", async () => {
    handler = chain(3);

    const result = await fetchLinkPreview(
      "https://shop.example.com/r0",
      makeDeps(),
    );

    expect(result.ok).toBe(true);
    expect(connected).toHaveLength(4);
    expect(resolved).toHaveLength(4);
  });

  it("refuse à la 4e redirection", async () => {
    handler = chain(4);

    const result = await fetchLinkPreview(
      "https://shop.example.com/r0",
      makeDeps(),
    );

    expect(result).toEqual({ ok: false, reason: "redirect" });
  });

  it("titre : JSON-LD avant og:title, nom du site de la page finale retiré", async () => {
    handler = (req, res) => {
      if (req.url === "/start") {
        res.writeHead(301, { location: "https://autre.example.com/p" });
        res.end();
        return;
      }
      html(
        `<head><meta property="og:title" content="Acheter un modèle OG - Autre"><script type="application/ld+json">{"@type":"Product","name":"AirPods Max 2 - Autre"}</script></head>`,
      )(req, res);
    };

    const result = await fetchLinkPreview(
      "https://shop.example.com/start",
      makeDeps(),
    );

    expect(result).toMatchObject({ ok: true, title: "AirPods Max 2" });
  });

  it("résout l'image contre l'URL finale après redirection", async () => {
    handler = (req, res) => {
      if (req.url === "/start") {
        res.writeHead(301, { location: "https://autre.example.com/page/x" });
        res.end();
        return;
      }
      html(`<meta property="og:image" content="../i.png">`)(req, res);
    };

    const result = await fetchLinkPreview(
      "https://shop.example.com/start",
      makeDeps(),
    );

    expect(result).toMatchObject({
      imageUrl: "https://autre.example.com/i.png",
    });
  });

  it.each([
    ["adresse privée littérale", "https://10.0.0.1/"],
    ["http://", "http://shop.example.com/"],
    ["port différent", "https://shop.example.com:8443/"],
    ["identifiants", "https://u:p@shop.example.com/"],
    ["localhost", "https://localhost/"],
  ])("refuse une redirection vers : %s", async (_nom, location) => {
    handler = (_req, res) => {
      res.writeHead(302, { location });
      res.end();
    };

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toEqual({ ok: false, reason: "url_refused" });
    expect(connected).toHaveLength(1);
  });

  it("refuse une redirection vers un nom qui résout en privé, sans s'y connecter", async () => {
    handler = (_req, res) => {
      res.writeHead(302, { location: "https://interne.example.com/" });
      res.end();
    };
    const deps = makeDeps({ "interne.example.com.": ["192.168.1.10"] });

    const result = await fetchLinkPreview("https://shop.example.com/", deps);

    expect(result).toEqual({ ok: false, reason: "dns" });
    expect(connected).toEqual([PUBLIC_A]);
  });

  it("refuse une redirection sans en-tête Location", async () => {
    handler = (_req, res) => {
      res.writeHead(302);
      res.end();
    };

    expect(
      await fetchLinkPreview("https://shop.example.com/", makeDeps()),
    ).toEqual({ ok: false, reason: "redirect" });
  });
});

describe("fetchLinkPreview : réponse", () => {
  it("refuse une réponse de plus de 512 Kio sans fin d'en-tête", async () => {
    handler = html(`<html><head>${"a".repeat(600 * 1024)}`);

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toEqual({ ok: false, reason: "too_large" });
  });

  it("abandonne la lecture après </head> même si la page est énorme", async () => {
    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.write(`<head><meta property="og:title" content="Court"></head>`);
      res.end("b".repeat(5 * 1024 * 1024));
    };

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toMatchObject({ ok: true, title: "Court" });
  });

  it("refuse un contenu qui n'est pas du HTML", async () => {
    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(PAGE);
    };

    expect(
      await fetchLinkPreview("https://shop.example.com/", makeDeps()),
    ).toEqual({ ok: false, reason: "not_html" });
  });

  it("refuse une réponse sans Content-Type", async () => {
    handler = (_req, res) => {
      res.writeHead(200);
      res.end(PAGE);
    };

    expect(
      await fetchLinkPreview("https://shop.example.com/", makeDeps()),
    ).toEqual({ ok: false, reason: "not_html" });
  });

  it("refuse un statut d'erreur", async () => {
    handler = html(PAGE, 404);

    expect(
      await fetchLinkPreview("https://shop.example.com/", makeDeps()),
    ).toEqual({ ok: false, reason: "status", status: 404 });
  });

  it("abandonne après 4 s au total quand le serveur ne répond pas", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    handler = () => {};

    const pending = fetchLinkPreview("https://shop.example.com/", makeDeps());
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(3900);
    await new Promise((ok) => setImmediate(ok));
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(200);

    expect(await pending).toEqual({ ok: false, reason: "timeout" });
  });

  it("le délai de 4 s couvre aussi une résolution qui ne rend jamais la main", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const deps = {
      ...makeDeps(),
      resolve: () => new Promise<string[]>(() => {}),
    };

    const pending = fetchLinkPreview("https://shop.example.com/", deps);
    await vi.advanceTimersByTimeAsync(4001);

    expect(await pending).toEqual({ ok: false, reason: "timeout" });
  });

  it("le délai de 4 s est un total : une réponse qui goutte-à-goutte est coupée", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    handler = (_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.write("<head>");
    };

    const pending = fetchLinkPreview("https://shop.example.com/", makeDeps());
    await new Promise((ok) => setImmediate(ok));
    await vi.advanceTimersByTimeAsync(4001);

    expect(await pending).toEqual({ ok: false, reason: "timeout" });
  });
});

describe("fetchLinkPreview : image et titre", () => {
  it.each([
    ["hôte interne littéral", "https://10.0.0.1/a.png"],
    ["localhost", "https://localhost/a.png"],
    ["identifiants", "https://u:p@cdn.example.com/a.png"],
    ["IPv4 trompeuse", "https://0x7f.1/a.png"],
    ["IPv6 mappée", "https://[::ffff:7f00:1]/a.png"],
    ["trop longue", `https://cdn.example.com/${"a".repeat(2100)}`],
    ["domaine de réseau privé", "https://router.lan/x.png"],
    ["schéma javascript", "javascript:alert(1)"],
    ["schéma data", "data:image/png;base64,AAAA"],
  ])(
    "image refusée (%s) : imageUrl null, titre conservé",
    async (_nom, image) => {
      handler = html(
        `<head><meta property="og:title" content="T"><meta property="og:image" content="${image}"></head>`,
      );

      const result = await fetchLinkPreview(
        "https://shop.example.com/",
        makeDeps(),
      );

      expect(result).toEqual({
        ok: true,
        title: "T",
        imageUrl: null,
        imageIssue: "refused",
        ...NO_FIELDS,
      });
    },
  );

  it("tronque un titre trop long à 120 caractères sans le refuser", async () => {
    handler = html(
      `<head><meta property="og:title" content="${"é".repeat(300)}"></head>`,
    );

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toMatchObject({ ok: true });
    expect([...(result as { title: string }).title]).toHaveLength(120);
  });

  const titleOf = async (content: string) => {
    handler = html(
      `<head><meta property="og:title" content="${content}"></head>`,
    );
    const r = await fetchLinkPreview("https://shop.example.com/", makeDeps());
    return r.ok ? r.title : "ÉCHEC";
  };

  it("rend un titre null avec un caractère de format réellement présent (U+202E)", async () => {
    expect(await titleOf("a\u202Eb")).toBeNull();
  });

  it("rend un titre null avec un caractère de format obtenu par entité numérique", async () => {
    expect(await titleOf("a&#8238;b")).toBeNull();
    expect(await titleOf("a&#x202E;b")).toBeNull();
    expect(await titleOf("a&#1;b")).toBeNull();
  });

  it("réduit les espaces et retours à la ligne du titre", async () => {
    expect(await titleOf("  Un\n\n  titre\t\tlong  ")).toBe("Un titre long");
  });

  it("tronque le titre à 120 points de code, sans casser un emoji composé", async () => {
    const title = (await titleOf("é".repeat(119) + "👨‍👩‍👧")) as string;

    expect([...title]).toHaveLength(119);
    expect(title.endsWith("é")).toBe(true);
  });

  it("tronque un titre de 130 caractères à exactement 120", async () => {
    expect([...((await titleOf("x".repeat(130))) as string)]).toHaveLength(120);
  });

  it.each([
    ["&#039;", "'"],
    ["&#233;", "é"],
    ["&#x2019;", "\u2019"],
    ["&nbsp;", " "],
    ["&eacute;&Eacute;&hellip;&euro;", "éÉ…€"],
  ])("décode l'entité %s", async (entity, expected) => {
    expect(await titleOf(`a${entity}b`)).toBe(`a${expected}b`);
  });

  it.each(["&#0;", "&#xD800;", "&#x110000;", "&inconnue;", "&#99999999;"])(
    "laisse telle quelle l'entité invalide %s",
    async (entity) => {
      expect(await titleOf(`a${entity}b`)).toBe(`a${entity}b`);
    },
  );
});

describe("fetchLinkPreview : image des boutiques Shopify (BRAIN-105)", () => {
  const page = (metas: string, extra = "") =>
    html(`<head><meta property="og:title" content="T">${metas}${extra}</head>`);
  const preview = () =>
    fetchLinkPreview("https://shop.example.com/products/p", makeDeps());

  it("préfère og:image:secure_url à un og:image en http://", async () => {
    handler = page(
      `<meta property="og:image" content="http://shop.example.com/cdn/a.png?v=1&amp;width=2048">` +
        `<meta property="og:image:secure_url" content="https://shop.example.com/cdn/a.png?v=1&amp;width=2048">`,
    );

    const result = await preview();

    expect(result).toEqual({
      ok: true,
      title: "T",
      imageUrl: "https://shop.example.com/cdn/a.png?v=1&width=2048",
      ...NO_FIELDS,
    });
  });

  it("passe un og:image en http:// seul en https:// (image seulement)", async () => {
    handler = page(
      `<meta property="og:image" content="http://cdn.example.com/a.png">`,
    );

    const result = await preview();

    expect(result).toMatchObject({ imageUrl: "https://cdn.example.com/a.png" });
  });

  it("résout un og:image sans schéma (//cdn…) en https://", async () => {
    handler = page(
      `<meta property="og:image" content="//cdn.example.com/s/files/a.jpg?v=2">`,
    );

    const result = await preview();

    expect(result).toMatchObject({
      imageUrl: "https://cdn.example.com/s/files/a.jpg?v=2",
    });
  });

  it.each([
    ["IP privée", "http://10.0.0.1/a.png"],
    ["localhost", "http://localhost/a.png"],
    ["réseau privé", "http://router.lan/a.png"],
    ["port explicite", "http://cdn.example.com:8080/a.png"],
    ["identifiants", "http://u:p@cdn.example.com/a.png"],
    ["IPv4 trompeuse", "http://0x7f.1/a.png"],
  ])(
    "une image http:// vers %s reste refusée après le passage en https",
    async (_nom, image) => {
      handler = page(`<meta property="og:image" content="${image}">`);

      const result = await preview();

      expect(result).toEqual({
        ok: true,
        title: "T",
        imageUrl: null,
        imageIssue: "refused",
        ...NO_FIELDS,
      });
    },
  );

  it("n'applique jamais le passage en https à la page lue (redirection vers http:// refusée)", async () => {
    handler = (_req, res) => {
      res.writeHead(302, { location: "http://shop.example.com/" });
      res.end();
    };

    const result = await preview();

    expect(result).toEqual({ ok: false, reason: "url_refused" });
  });

  it("passe à l'image suivante quand la première est refusée", async () => {
    handler = page(
      `<meta property="og:image" content="https://10.0.0.1/a.png">` +
        `<meta name="twitter:image" content="https://cdn.example.com/t.png">`,
    );

    const result = await preview();

    expect(result).toMatchObject({ imageUrl: "https://cdn.example.com/t.png" });
  });

  it.each([
    ["une chaîne", `"image": "https://cdn.example.com/p.jpg"`],
    ["un tableau", `"image": ["https://cdn.example.com/p.jpg", "x"]`],
    [
      "un ImageObject",
      `"image": {"@type": "ImageObject", "url": "https://cdn.example.com/p.jpg"}`,
    ],
    [
      "un tableau d'ImageObject",
      `"image": [{"@type": "ImageObject", "url": "https://cdn.example.com/p.jpg"}]`,
    ],
    [
      "un Product dans un @graph",
      `"@graph": [{"@type": "Product", "image": ["//cdn.example.com/p.jpg"]}]`,
    ],
  ])(
    "lit l'image du Product en JSON-LD quand aucune balise meta n'en donne (%s)",
    async (_nom, field) => {
      const type = field.startsWith('"@graph"') ? "" : `"@type": "Product",`;
      handler = page(
        "",
        `<script type="application/ld+json">{${type} "name": "N", ${field}}</script>`,
      );

      const result = await preview();

      expect(result).toMatchObject({
        imageUrl: "https://cdn.example.com/p.jpg",
      });
    },
  );

  it("garde l'image des balises meta avant celle du JSON-LD", async () => {
    handler = page(
      `<meta property="og:image" content="https://cdn.example.com/meta.png">`,
      `<script type="application/ld+json">{"@type":"Product","name":"N","image":"https://cdn.example.com/ld.png"}</script>`,
    );

    const result = await preview();

    expect(result).toMatchObject({
      imageUrl: "https://cdn.example.com/meta.png",
    });
  });

  it("ignore l'image d'un JSON-LD qui n'est pas un Product", async () => {
    handler = page(
      "",
      `<script type="application/ld+json">{"@type":"Organization","image":"https://cdn.example.com/logo.png"}</script>`,
    );

    const result = await preview();

    expect(result).toEqual({
      ok: true,
      title: "T",
      imageUrl: null,
      imageIssue: "absent",
      ...NO_FIELDS,
    });
  });
});

describe("fetchLinkPreview : raison de l'échec (code fixe)", () => {
  it.each([
    [401, "blocked"],
    [403, "blocked"],
    [429, "blocked"],
    [503, "blocked"],
    [404, "status"],
    [500, "status"],
  ])("un statut %i donne la raison « %s »", async (status, reason) => {
    handler = html(PAGE, status);

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toEqual({ ok: false, reason, status });
  });

  it("une page de contrôle anti-robot servie en 200 sans titre produit donne la raison « bot_page »", async () => {
    handler = html("<html><head><title>Robot Check</title></head></html>");

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toEqual({ ok: false, reason: "bot_page" });
  });
});

describe("fetchLinkPreview : codes d'échec précis (BRAIN-106)", () => {
  it("un port fermé donne « refused »", async () => {
    const result = await fetchLinkPreview("https://shop.example.com/", {
      ...makeDeps(),
      connect: () => ({ host: "127.0.0.1", port: 1, ca: TEST_TLS_CERT }),
    });

    expect(result).toEqual({ ok: false, reason: "refused" });
  });

  it("une socket détruite après les en-têtes donne « reset »", async () => {
    handler = (_req, res) => {
      res.writeHead(200, {
        "content-type": "text/html",
        "content-length": "5000",
      });
      res.write("<html><head><title>x</title>");
      setTimeout(() => res.destroy(), 30);
    };

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toEqual({ ok: false, reason: "reset" });
  });

  it("un certificat non reconnu donne « tls »", async () => {
    const result = await fetchLinkPreview("https://shop.example.com/", {
      ...makeDeps(),
      connect: () => ({ host: "127.0.0.1", port }),
    });

    expect(result).toEqual({ ok: false, reason: "tls" });
  });

  it("un 403 donne « blocked » avec son statut, un 404 « status » avec son statut", async () => {
    handler = html(PAGE, 403);
    const blocked = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );
    handler = html(PAGE, 404);
    const missing = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(blocked).toEqual({ ok: false, reason: "blocked", status: 403 });
    expect(missing).toEqual({ ok: false, reason: "status", status: 404 });
  });

  it("une page captcha sans titre produit donne « bot_page »", async () => {
    handler = html(
      "<html><head><title>Vérification CAPTCHA</title></head><body></body></html>",
    );

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toEqual({ ok: false, reason: "bot_page" });
  });

  it("une page Amazon de contrôle (formulaire validateCaptcha) donne « bot_page »", async () => {
    handler = html(
      `<html><head><title>Amazon.fr</title></head><body><form action="/errors/validateCaptcha"></form></body></html>`,
    );

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toEqual({ ok: false, reason: "bot_page" });
  });

  it("une boutique qui charge reCAPTCHA garde son aperçu et son titre", async () => {
    handler = html(
      `<html><head><title>Ma boutique</title><script src="https://www.google.com/recaptcha/api.js"></script></head><body></body></html>`,
    );

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toMatchObject({ ok: true, title: "Ma boutique" });
  });

  it("une page « Access Denied » sans titre produit donne « bot_page »", async () => {
    handler = html("<html><head><TITLE>Access Denied</TITLE></head></html>");

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toEqual({ ok: false, reason: "bot_page" });
  });

  it("une page avec og:title qui contient le mot captcha reste un aperçu", async () => {
    handler = html(
      `<html><head><meta property="og:title" content="Casque"></head><body>captcha</body></html>`,
    );

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toMatchObject({ ok: true, title: "Casque" });
  });

  it("une page sans marqueur ni titre reste un aperçu sans titre", async () => {
    handler = html("<html><head></head><body>rien</body></html>");

    const result = await fetchLinkPreview(
      "https://shop.example.com/",
      makeDeps(),
    );

    expect(result).toMatchObject({ ok: true, title: null });
  });

  it("envoie les en-têtes d'un navigateur, sans cookie", async () => {
    handler = html(PAGE);

    await fetchLinkPreview("https://shop.example.com/", makeDeps());

    const headers = seenRequests[0].headers;
    expect(headers["user-agent"]).toMatch(/^Mozilla\/5\.0 \(Macintosh.*Safari/);
    expect(headers["user-agent"]).not.toMatch(/BeMyBrain/);
    expect(headers["accept-language"]).toBe("fr-BE,fr;q=0.9,en;q=0.8");
    expect(headers.accept).toBe(
      "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    );
    expect(headers["accept-encoding"]).toBe("identity");
    expect(headers.cookie).toBeUndefined();
  });
});

describe("classifyNetworkError", () => {
  const withCode = (code: string) => Object.assign(new Error("x"), { code });

  it.each([
    ["ECONNREFUSED", "refused"],
    ["ECONNRESET", "reset"],
    ["EPIPE", "reset"],
    ["ENETUNREACH", "unreachable"],
    ["EHOSTUNREACH", "unreachable"],
    ["EADDRNOTAVAIL", "unreachable"],
    ["EAFNOSUPPORT", "unreachable"],
    ["ERR_TLS_CERT_ALTNAME_INVALID", "tls"],
    ["ERR_SSL_WRONG_VERSION_NUMBER", "tls"],
    ["CERT_HAS_EXPIRED", "tls"],
    ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "tls"],
    ["DEPTH_ZERO_SELF_SIGNED_CERT", "tls"],
    ["SELF_SIGNED_CERT_IN_CHAIN", "tls"],
    ["HOSTNAME_MISMATCH", "tls"],
    ["ETIMEDOUT", "network"],
    ["EAI_AGAIN", "network"],
  ])("le code %s donne « %s »", (code, reason) => {
    expect(classifyNetworkError(withCode(code), false)).toBe(reason);
  });

  it("un signal aborté donne « timeout » quel que soit le code", () => {
    expect(classifyNetworkError(withCode("ECONNREFUSED"), true)).toBe(
      "timeout",
    );
  });

  it("ne lit jamais le message : sans code, « network »", () => {
    expect(classifyNetworkError(new Error("ECONNREFUSED"), false)).toBe(
      "network",
    );
    expect(classifyNetworkError("ECONNREFUSED", false)).toBe("network");
    expect(classifyNetworkError(null, false)).toBe("network");
  });
});

describe("fetchLinkPreview : erreurs génériques", () => {
  it("ne renvoie que { ok: false, reason } (code fixe), sans adresse ni détail réseau, et ne journalise rien", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map(
      (m) => vi.spyOn(console, m).mockImplementation(() => {}),
    );
    const cas = [
      fetchLinkPreview(
        "https://intranet.example.com/",
        makeDeps({ "intranet.example.com.": ["10.1.2.3"] }),
      ),
      fetchLinkPreview("https://10.0.0.1/", makeDeps()),
      fetchLinkPreview("https://shop.example.com/", {
        ...makeDeps(),
        connect: () => ({ host: "127.0.0.1", port: 1, ca: TEST_TLS_CERT }),
      }),
    ];

    const results = await Promise.all(cas);

    for (const r of results) {
      expect(Object.keys(r)).toEqual(["ok", "reason"]);
      expect(JSON.stringify(r)).toMatch(/^\{"ok":false,"reason":"[a-z_]+"\}$/);
    }
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    spies.forEach((s) => s.mockRestore());
  });

  it("ne lève jamais, même si le résolveur ou le connecteur lèvent", async () => {
    const deps = {
      resolve: () => {
        throw new Error("boom");
      },
      connect: () => {
        throw new Error("boom");
      },
    };

    await expect(
      fetchLinkPreview("https://shop.example.com/", deps),
    ).resolves.toEqual({ ok: false, reason: "dns" });
    await expect(
      fetchLinkPreview("https://1.2.3.4/", {
        ...makeDeps(),
        connect: deps.connect,
      }),
    ).resolves.toEqual({ ok: false, reason: "network" });
  });
});

describe("extractPreviewMeta", () => {
  it("lit les attributs dans n'importe quel ordre, guillemets et casse variés, entités de base", () => {
    const meta = extractPreviewMeta(
      `<HEAD><META CONTENT="A &lt;b&gt; &quot;c&quot; &#39;d&#39; &amp;amp;" PROPERTY="OG:Title">` +
        `<meta name=twitter:image content=https://x.example.com/t.png/></HEAD>`,
    );

    expect(meta.title).toBe(`A <b> "c" 'd' &amp;`);
    expect(meta.image).toBe("https://x.example.com/t.png/");
  });

  it("range les images : secure_url, og:image, twitter:image, twitter:image:src", () => {
    const meta = extractPreviewMeta(
      `<meta name="twitter:image:src" content="d">` +
        `<meta name="twitter:image" content="c">` +
        `<meta property="og:image" content="b">` +
        `<meta property="og:image:secure_url" content="a">`,
    );

    expect(meta.images).toEqual(["a", "b", "c", "d"]);
    expect(meta.image).toBe("a");
  });

  it("garde un > dans une valeur entre guillemets", () => {
    const meta = extractPreviewMeta(
      `<meta property="og:title" content="a > b">`,
    );

    expect(meta.title).toBe("a > b");
  });

  it("ignore les balises meta après </head>", () => {
    const meta = extractPreviewMeta(
      `<head></head><meta property="og:title" content="tard">`,
    );

    expect(meta.title).toBeNull();
  });

  it("garde la première valeur de chaque propriété", () => {
    const meta = extractPreviewMeta(
      `<meta property="og:title" content="un"><meta property="og:title" content="deux">`,
    );

    expect(meta.title).toBe("un");
  });

  it("garde des indices justes quand « İ » précède la balise meta et </head", () => {
    const meta = extractPreviewMeta(
      `İİİİİİİİİİ<meta property="og:title" content="Ok"></head><meta property="og:image" content="/x.png">`,
    );

    expect(meta).toEqual({ title: "Ok", image: null, images: [] });
  });

  it.each([
    ["<meta ", "meta sans fin"],
    ['<meta a="', "meta à guillemet ouvert"],
    ["<meta <meta >", "meta imbriquées"],
    ['<meta property="og:title" content="', "titre sans fin"],
  ])("traite 512 Kio hostiles (%s) en temps borné", (unit) => {
    const hostile = unit.repeat(Math.ceil((512 * 1024) / unit.length));
    const start = performance.now();

    extractPreviewMeta(hostile);

    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("extractProductTitle", () => {
  const ld = (json: string) =>
    `<head><title>Titre de page - Site</title><meta property="og:title" content="Acheter un modèle OG - Site"><meta property="og:site_name" content="Site"><script type="application/ld+json">${json}</script></head>`;

  it("préfère le name du Product en JSON-LD", () => {
    expect(
      extractProductTitle(
        ld(
          `{"@context":"https://schema.org","@type":"Product","name":"AirPods Max 2"}`,
        ),
      ),
    ).toBe("AirPods Max 2");
  });

  it("trouve le Product dans un @graph ou une liste, @type en tableau compris", () => {
    expect(
      extractProductTitle(
        ld(
          `{"@graph":[{"@type":"WebSite","name":"Site"},{"@type":["Thing","Product"],"name":"Lampe - Site"}]}`,
        ),
      ),
    ).toBe("Lampe");
    expect(
      extractProductTitle(
        ld(
          `[{"@type":"Organization","name":"X"},{"@type":"Product","name":"Tapis"}]`,
        ),
      ),
    ).toBe("Tapis");
  });

  it("retombe sur og:title (nettoyé) si le JSON-LD est invalide ou sans Product", () => {
    expect(extractProductTitle(ld(`{pas du json`))).toBe("OG");
    expect(
      extractProductTitle(ld(`{"@type":"Organization","name":"Site"}`)),
    ).toBe("OG");
  });

  it("retombe sur <title> en dernier recours", () => {
    expect(
      extractProductTitle(
        `<head><title>Chaise &amp; table - Site</title></head>`,
        "www.site.be",
      ),
    ).toBe("Chaise & table");
  });

  it("ignore un JSON-LD trop gros ou profond sans planter", () => {
    const deep = "[".repeat(50) + "]".repeat(50);
    expect(extractProductTitle(ld(deep))).toBe("OG");
    const big = `{"@type":"Product","name":"${"x".repeat(150_000)}"}`;
    expect(extractProductTitle(ld(big))).toBe("OG");
  });

  it.each([
    ["<script ", "script sans fin"],
    ["<title ", "title sans fin"],
    ['<script type="application/ld+json">', "JSON-LD sans fin"],
    ['<script type="application/ld+json">{', "JSON-LD ouvert"],
  ])("traite 512 Kio hostiles (%s) en temps borné", (unit) => {
    const hostile = unit.repeat(Math.ceil((512 * 1024) / unit.length));
    const start = performance.now();

    extractProductTitle(hostile, "shop.example.com");

    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("garde un nom JSON-LD à plusieurs segments", () => {
    expect(
      extractProductTitle(
        ld(
          `{"@type":"Product","name":"Harry Potter - Tome 1 - L'école des sorciers"}`,
        ),
      ),
    ).toBe("Harry Potter - Tome 1 - L'école des sorciers");
  });

  it("retire le nom du domaine en tête (Amazon.fr :)", () => {
    expect(
      extractProductTitle(
        `<head><meta property="og:title" content="Amazon.fr : Sony WH-1000XM5"></head>`,
        "www.amazon.fr",
      ),
    ).toBe("Sony WH-1000XM5");
  });
});

describe("fetchLinkPreview : prix, marque et catégorie (BRAIN-106)", () => {
  it("lit prix, marque et catégorie du JSON-LD", async () => {
    handler = html(`<head><meta property="og:site_name" content="Boutique">
<script type="application/ld+json">${JSON.stringify({
      "@type": "Product",
      name: "AirPods Pro",
      brand: { "@type": "Brand", name: "Apple &amp; Co" },
      category: "Electronics > Headphones",
      offers: { "@type": "Offer", price: "279,00", priceCurrency: "EUR" },
    })}</script></head>`);

    const result = await fetchLinkPreview(
      "https://shop.example.com/p/1",
      makeDeps(),
    );

    expect(result).toMatchObject({
      ok: true,
      priceCents: 27900,
      brand: "Apple & Co",
      categoryHint: "Electronics > Headphones",
    });
  });

  it("sans JSON-LD : prix des balises product:price:*, marque og:site_name", async () => {
    handler = html(`<head><meta property="og:title" content="Casque">
<meta property="product:price:amount" content="19,90">
<meta property="product:price:currency" content="eur">
<meta property="og:site_name" content="Apple"></head>`);

    const result = await fetchLinkPreview(
      "https://shop.example.com/p",
      makeDeps(),
    );

    expect(result).toMatchObject({
      ok: true,
      priceCents: 1990,
      brand: "Apple",
      categoryHint: null,
    });
  });

  it("repli og:price:*, devise exigée", async () => {
    handler = html(`<head><meta property="og:price:amount" content="5.5">
<meta property="og:price:currency" content="EUR"></head>`);
    expect(
      await fetchLinkPreview("https://shop.example.com/a", makeDeps()),
    ).toMatchObject({ priceCents: 550 });

    handler = html(`<head><meta property="product:price:amount" content="5.5">
<meta property="product:price:currency" content="USD"></head>`);
    expect(
      await fetchLinkPreview("https://shop.example.com/b", makeDeps()),
    ).toMatchObject({ priceCents: null });

    handler = html(
      `<head><meta property="product:price:amount" content="5.5"></head>`,
    );
    expect(
      await fetchLinkPreview("https://shop.example.com/c", makeDeps()),
    ).toMatchObject({ priceCents: null });
  });

  it("place de marché (hôte de la page) : og:site_name ignoré", async () => {
    handler = html(
      `<head><meta property="og:title" content="Casque"><meta property="og:site_name" content="Amazon.fr"></head>`,
    );
    marketplace.force = "shop.example.com";
    const result = await fetchLinkPreview(
      "https://shop.example.com/dp/1",
      makeDeps(),
    );
    expect(result).toMatchObject({ ok: true, brand: null });
    // Hôte de la page lue, pas le texte de la balise.
    expect(marketplace.seen).toEqual(["shop.example.com"]);
  });

  it("une marque JSON-LD reste lue sur une place de marché", async () => {
    handler = html(
      `<head><script type="application/ld+json">${JSON.stringify({
        "@type": "Product",
        name: "x",
        brand: "Sony",
      })}</script></head>`,
    );
    marketplace.force = "shop.example.com";
    const result = await fetchLinkPreview(
      "https://shop.example.com/dp/1",
      makeDeps(),
    );
    expect(result).toMatchObject({ brand: "Sony" });
  });

  it("valeurs absurdes : aucune exception, champs null", async () => {
    handler = html(
      `<head><script type="application/ld+json">${JSON.stringify({
        "@type": "Product",
        name: "x",
        brand: { name: "a\u0007b" },
        category: "c".repeat(300),
        offers: { price: "1e3", priceCurrency: "EUR" },
      })}</script></head>`,
    );
    const result = await fetchLinkPreview(
      "https://shop.example.com/z",
      makeDeps(),
    );
    expect(result).toMatchObject({
      ok: true,
      priceCents: null,
      brand: null,
      categoryHint: null,
    });
  });

  const redirectTo =
    (page: string): Handler =>
    (req, res) => {
      if (req.url === "/start") {
        res.writeHead(301, { location: "https://autre.example.com/p" });
        res.end();
        return;
      }
      html(page)(req, res);
    };
  const SITE = `<head><meta property="og:site_name" content="Apple"></head>`;

  it("place de marché : l'hôte final décide (départ normal, arrivée place de marché)", async () => {
    handler = redirectTo(SITE);
    marketplace.force = "autre.example.com";
    const result = await fetchLinkPreview(
      "https://shop.example.com/start",
      makeDeps(),
    );
    expect(result).toMatchObject({ ok: true, brand: null });
    expect(marketplace.seen).toEqual(["autre.example.com"]);
  });

  it("place de marché : départ place de marché, page finale normale", async () => {
    handler = redirectTo(SITE);
    marketplace.force = "shop.example.com";
    const result = await fetchLinkPreview(
      "https://shop.example.com/start",
      makeDeps(),
    );
    expect(result).toMatchObject({ ok: true, brand: "Apple" });
    expect(marketplace.seen).toEqual(["autre.example.com"]);
  });

  const ldBrand = (brand: unknown) =>
    `<head><meta property="og:site_name" content="Boutique"><script type="application/ld+json">${JSON.stringify(
      { "@type": "Product", name: "x", brand },
    )}</script></head>`;

  it("marque JSON-LD vide : repli sur og:site_name", async () => {
    handler = html(ldBrand({ name: "" }));
    expect(
      await fetchLinkPreview("https://shop.example.com/a", makeDeps()),
    ).toMatchObject({ brand: "Boutique" });
  });

  it("marque JSON-LD déclarée mais refusée : pas de repli", async () => {
    handler = html(ldBrand("Ap\u0007ple"));
    expect(
      await fetchLinkPreview("https://shop.example.com/b", makeDeps()),
    ).toMatchObject({ brand: null });
  });
});
