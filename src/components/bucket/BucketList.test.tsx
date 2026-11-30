import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BucketItem } from "@/modules/bucket/queries";
import { splitAndSort } from "@/modules/bucket/order";

import messagesEn from "../../../messages/en.json";
import messages from "../../../messages/fr.json";

const actions = vi.hoisted(() => ({
  addBucketItem: vi.fn(),
  updateBucketItem: vi.fn(),
  markBucketDone: vi.fn(),
  removeBucketItem: vi.fn(),
}));
vi.mock("@/app/(app)/lists/bucket/actions", () => actions);
vi.mock("@/app/(app)/lists/bucket/category-actions", () => ({
  saveBucketCategory: vi.fn(),
  removeBucketCategory: vi.fn(),
}));

import { BucketList } from "./BucketList";

const CATEGORIES = [
  { id: "c-trip", label: "Voyages", isOther: false },
  { id: "c-other", label: "Autre", isOther: true },
];

function goal(id: string, title: string, over: Partial<BucketItem> = {}) {
  return {
    id,
    title,
    categoryId: "c-trip",
    dueOn: null,
    doneAt: null,
    createdAt: new Date("2026-11-20T10:00:00Z"),
    ...over,
  } satisfies BucketItem;
}

function renderList(
  open: BucketItem[],
  done: BucketItem[] = [],
  locale: "fr" | "en" = "fr",
) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "fr" ? messages : messagesEn}
    >
      <BucketList open={open} done={done} categories={CATEGORIES} />
    </NextIntlClientProvider>,
  );
}

// Appel en attente, résolu en fin de test (docs/gotchas.md : une action laissée pendante retient les transitions).
let release: Array<() => void> = [];
function pendingCall(mock: ReturnType<typeof vi.fn>) {
  mock.mockReturnValue(
    new Promise((resolve) => release.push(() => resolve({ ok: true }))),
  );
}

const checked = (name: string) =>
  screen.getByRole("checkbox", { name }).getAttribute("aria-checked");

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => {
    for (const r of release) r();
  });
  release = [];
  vi.clearAllMocks();
});

describe("BucketList", () => {
  it("un tap sur le texte de la ligne ne coche rien ; seul le rond coche", () => {
    pendingCall(actions.markBucketDone);
    renderList([goal("b", "Marathon")]);

    fireEvent.click(screen.getByText("Marathon"));
    expect(actions.markBucketDone).not.toHaveBeenCalled();

    const box = screen.getByRole("checkbox", { name: "Marathon" });
    expect(box.className).toContain("size-11");
    fireEvent.click(box);
    expect(actions.markBucketDone).toHaveBeenCalledTimes(1);
  });

  it("un tap coche sur place, puis l'envie passe dans « Faits » (repliée) après 600 ms", () => {
    vi.useFakeTimers();
    pendingCall(actions.markBucketDone);
    renderList([goal("a", "Aurores boréales"), goal("b", "Marathon")]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Aurores boréales" }));

    // Aucun await : coché tout de suite, toujours à sa place.
    expect(actions.markBucketDone).toHaveBeenCalledWith("a", true);
    expect(checked("Aurores boréales")).toBe("true");
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(
      screen.queryByRole("checkbox", { name: "Aurores boréales" }),
    ).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Marathon" })).toBeTruthy();
    const toggle = screen.getByRole("button", { name: /Faits/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("1 envie réalisée")).toBeTruthy();

    fireEvent.click(toggle);
    expect(checked("Aurores boréales")).toBe("true");
  });

  it("« Faits » est repliée par défaut", () => {
    renderList(
      [goal("a", "Marathon")],
      [goal("c", "Plongée", { doneAt: new Date("2026-11-21T10:00:00Z") })],
    );

    expect(screen.queryByRole("checkbox", { name: "Plongée" })).toBeNull();
    expect(
      screen
        .getByRole("button", { name: /Faits/ })
        .getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("un tap sur une envie faite la décoche", () => {
    vi.useFakeTimers();
    pendingCall(actions.markBucketDone);
    renderList([], [goal("c", "Plongée", { doneAt: new Date() })]);
    fireEvent.click(screen.getByRole("button", { name: /Faits/ }));

    fireEvent.click(screen.getByRole("checkbox", { name: "Plongée" }));

    expect(actions.markBucketDone).toHaveBeenCalledWith("c", false);
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(checked("Plongée")).toBe("false");
  });

  it("l'échec d'une action restaure l'état et affiche « Pas enregistré »", async () => {
    actions.markBucketDone.mockResolvedValue({ ok: false });
    renderList([goal("a", "Marathon")]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Marathon" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Pas enregistré, réessaie.",
    );
    await waitFor(() => expect(checked("Marathon")).toBe("false"));
  });

  it("un appel qui lève (panne, pare-feu) donne le même retour à l'état d'avant", async () => {
    actions.markBucketDone.mockRejectedValue(new Error("réseau"));
    renderList([goal("a", "Marathon")]);

    fireEvent.click(screen.getByRole("checkbox", { name: "Marathon" }));

    expect(await screen.findByRole("alert")).toBeTruthy();
    await waitFor(() => expect(checked("Marathon")).toBe("false"));
  });

  it("garde l'ordre reçu du tri : date croissante, sans date en dernier (tri du module)", () => {
    const items = [
      goal("1", "Sans date"),
      goal("2", "Tard", { dueOn: "2030-01-01" }),
      goal("3", "Tôt", { dueOn: "2027-06-01" }),
    ];
    const { open } = splitAndSort(items);

    renderList(open);

    const titles = within(screen.getAllByRole("list")[0]!)
      .getAllByRole("checkbox")
      .map((c) =>
        document
          .getElementById(c.getAttribute("aria-labelledby") ?? "")
          ?.textContent?.slice(0, 8),
      );
    expect(titles.map((t) => t?.trim())).toEqual([
      expect.stringContaining("Tôt"),
      expect.stringContaining("Tard"),
      expect.stringContaining("Sans dat"),
    ]);
  });

  it("une date passée est acceptée et signalée sobrement, sans couleur d'alerte", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
    const { container } = renderList([
      goal("a", "Vieux rêve", { dueOn: "2020-05-04" }),
      goal("b", "Futur rêve", { dueOn: "2030-05-04" }),
    ]);

    const overdue = container.querySelectorAll("[data-overdue='true']");
    expect(overdue).toHaveLength(1);
    expect(overdue[0]!.textContent).toContain("4 mai 2020");
    expect(overdue[0]!.textContent).toContain("date dépassée");
    expect(overdue[0]!.className).not.toMatch(/destructive|red|orange|amber/);
  });

  it("une envie faite n'est jamais signalée en retard", () => {
    const { container } = renderList(
      [],
      [goal("a", "Fait", { dueOn: "2020-05-04", doneAt: new Date() })],
    );
    fireEvent.click(screen.getByRole("button", { name: /Faits/ }));

    expect(container.querySelector("[data-overdue='true']")).toBeNull();
  });

  it("une date AAAA-MM-JJ s'affiche le bon jour même avec un fuseau négatif", () => {
    const tz = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      const { container } = renderList([
        goal("a", "Aurores", { dueOn: "2031-03-12" }),
      ]);
      expect(container.textContent).toContain("12 mars 2031");
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });

  it("montre catégorie et date, en fr et en en", () => {
    const item = goal("a", "Aurores", { dueOn: "2031-03-12" });
    const fr = renderList([item]);
    expect(fr.container.textContent).toContain("Voyages");
    expect(fr.container.textContent).toContain("12 mars 2031");
    fr.unmount();

    const en = renderList([item], [], "en");
    expect(en.container.textContent).toContain("Mar 12, 2031");
    expect(en.container.textContent).toContain("To do");
  });

  it("ouvre le gestionnaire de catégories avec le nombre d'éléments reclassés", () => {
    renderList(
      [goal("a", "Aurores")],
      [goal("c", "Plongée", { doneAt: new Date() })],
    );

    fireEvent.click(
      screen.getByRole("button", { name: messages.categories.manager.open }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: messages.categories.manager.remove.replace("{name}", "Voyages"),
      }),
    );

    expect(
      within(screen.getByRole("dialog")).getByText(
        /2 éléments passeront en « Autre »/,
      ),
    ).toBeTruthy();
  });

  it("affiche l'état vide", () => {
    renderList([]);
    expect(screen.getByText(/Ta bucket list est vide/)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("n'a ni bouton d'ajout flottant ni bouton rond : le formulaire d'ajout est en tête de liste", () => {
    const { container } = renderList([goal("a", "Aurores")]);
    const form = container.querySelector("form[data-bucket-form='add']")!;
    expect(form).not.toBeNull();
    expect(container.querySelector(".fixed")).toBeNull();
    const roundAdd = screen
      .getAllByRole("button")
      .filter(
        (b) =>
          /rounded-full/.test(b.className) &&
          /Ajouter/.test(b.textContent ?? ""),
      );
    expect(roundAdd).toHaveLength(0);
    expect(
      form.compareDocumentPosition(
        screen.getByRole("checkbox", { name: "Aurores" }),
      ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("ajoute par le formulaire : action d'ajout, message du module traduit en cas de refus", async () => {
    actions.addBucketItem.mockResolvedValue({
      ok: false,
      code: "title_too_long",
    });
    renderList([]);
    fireEvent.change(screen.getByLabelText("Intitulé"), {
      target: { value: "Aurores" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));

    await waitFor(() =>
      expect(actions.addBucketItem).toHaveBeenCalledWith({
        title: "Aurores",
        categoryId: "c-other",
      }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "limité à 120 caractères",
    );
  });

  it("supprime après confirmation, jamais au simple choix du menu", async () => {
    actions.removeBucketItem.mockResolvedValue({ ok: true });
    renderList([goal("a", "Aurores")]);

    fireEvent.click(
      screen.getByRole("button", { name: "Actions pour « Aurores »" }),
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Supprimer" }));
    expect(actions.removeBucketItem).not.toHaveBeenCalled();

    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Supprimer" });
    expect(confirm.className).toContain("bg-destructive");
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(actions.removeBucketItem).toHaveBeenCalledWith("a"),
    );
  });

  it("modifie par la feuille : formulaire prérempli, date effaçable", async () => {
    actions.updateBucketItem.mockResolvedValue({ ok: true });
    renderList([goal("a", "Aurores", { dueOn: "2031-03-12" })]);

    fireEvent.click(
      screen.getByRole("button", { name: "Actions pour « Aurores »" }),
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: "Modifier" }));
    const dialog = await screen.findByRole("dialog");
    const due = within(dialog).getByLabelText(
      "Date (facultative)",
    ) as HTMLInputElement;
    expect(due.value).toBe("2031-03-12");
    fireEvent.change(due, { target: { value: "" } });
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Enregistrer" }),
    );

    await waitFor(() =>
      expect(actions.updateBucketItem).toHaveBeenCalledWith("a", {
        title: "Aurores",
        categoryId: "c-trip",
        dueOn: null,
      }),
    );
  });
});
