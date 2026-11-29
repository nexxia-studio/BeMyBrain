import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";

import messages from "../../../messages/fr.json";

import { RemovedToast } from "./RemovedToast";

describe("RemovedToast", () => {
  it("sous 1024 px, se pose au-dessus du bouton rond ; dès 1024 px, au-dessus du champ collant", () => {
    const { container } = render(
      <NextIntlClientProvider locale="fr" messages={messages}>
        <RemovedToast item={null} onUndo={() => {}} />
      </NextIntlClientProvider>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("bottom-toast-above-fab");
    expect(root.className).not.toMatch(/(^|\s)bottom-toast-above-field(\s|$)/);
    expect(root.className).toContain("lg:bottom-toast-above-field-lg");
    expect(root.className).not.toContain("bottom-tabbar-reserve");
    expect(root.className).toContain("z-(--z-toast)");
  });
});
