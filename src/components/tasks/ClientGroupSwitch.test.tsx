import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BOARD_OPTION_COOKIES } from "@/lib/board-option-cookie";

import messages from "../../../messages/fr.json";

const setBoardOption = vi.hoisted(() => vi.fn());
vi.mock("@/lib/preferences-actions", () => ({ setBoardOption }));

import { ClientGroupSwitch } from "./ClientGroupSwitch";

function renderSwitch(checked: boolean) {
  return render(
    <NextIntlClientProvider locale="fr" messages={messages}>
      <ClientGroupSwitch checked={checked} />
    </NextIntlClientProvider>,
  );
}

const cookieValue = () =>
  document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${BOARD_OPTION_COOKIES.groupByClient}=`))
    ?.split("=")[1];

beforeEach(() => {
  setBoardOption.mockResolvedValue(undefined);
});

afterEach(() => {
  setBoardOption.mockReset();
  document.cookie = `${BOARD_OPTION_COOKIES.groupByClient}=; Max-Age=0; Path=/`;
});

describe("interrupteur « Par client »", () => {
  it("rechargement garde l'état : le cookie est posé au geste, avant la fin de l'action", async () => {
    let finish = () => {};
    setBoardOption.mockReturnValue(
      new Promise<void>((resolve) => (finish = resolve)),
    );
    renderSwitch(false);

    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: "Par client" }));
    });

    expect(cookieValue()).toBe("1");
    expect(setBoardOption).toHaveBeenCalledExactlyOnceWith(
      "groupByClient",
      true,
    );
    // Une action laissée en attente retiendrait les transitions des tests suivants.
    await act(async () => finish());
  });

  it("éteint depuis l'état allumé", async () => {
    renderSwitch(true);

    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: "Par client" }));
    });

    expect(cookieValue()).toBe("0");
  });

  it("échec : le cookie retrouve sa valeur et un message s'affiche", async () => {
    setBoardOption.mockRejectedValue(new Error("panne"));
    renderSwitch(false);

    await act(async () => {
      fireEvent.click(screen.getByRole("switch", { name: "Par client" }));
    });

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        messages.shell.preferenceError,
      ),
    );
    await waitFor(() =>
      expect(
        screen
          .getByRole("switch", { name: "Par client" })
          .getAttribute("aria-checked"),
      ).toBe("false"),
    );
    expect(cookieValue()).toBe("0");
  });
});
