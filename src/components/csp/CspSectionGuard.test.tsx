import { cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const pathname = vi.hoisted(() => ({ value: "/dashboard" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));

import {
  CspSectionGuard,
  resetCspSectionGuardForTests,
} from "./CspSectionGuard";

const reload = vi.fn();

function setDocumentSection(value: string | null) {
  if (value === null) delete document.documentElement.dataset.cspSection;
  else document.documentElement.dataset.cspSection = value;
}

describe("<CspSectionGuard />", () => {
  beforeEach(() => {
    reload.mockReset();
    resetCspSectionGuardForTests();
    pathname.value = "/dashboard";
    vi.stubGlobal("location", { ...window.location, reload });
  });
  afterEach(() => {
    cleanup();
    setDocumentSection(null);
    vi.unstubAllGlobals();
  });

  it("ne recharge pas quand la section du document est celle du chemin", () => {
    setDocumentSection("default");

    render(<CspSectionGuard />);

    expect(reload).not.toHaveBeenCalled();
  });

  it("recharge une fois quand le chemin change de section", () => {
    setDocumentSection("default");
    const { rerender } = render(<CspSectionGuard />);

    pathname.value = "/lists/shopping";
    rerender(<CspSectionGuard />);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([null, "", "autre"])(
    "recharge quand le marqueur du document est %s",
    (value) => {
      setDocumentSection(value);

      render(<CspSectionGuard />);

      expect(reload).toHaveBeenCalledTimes(1);
    },
  );

  it("garde la valeur relevée au premier montage même si l'attribut change ensuite", () => {
    setDocumentSection("default");
    const { rerender } = render(<CspSectionGuard />);

    setDocumentSection("lists");
    pathname.value = "/lists/shopping";
    rerender(<CspSectionGuard />);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("garde la valeur relevée après un remontage du composant", () => {
    setDocumentSection("default");
    const first = render(<CspSectionGuard />);
    first.unmount();

    setDocumentSection("lists");
    pathname.value = "/lists/shopping";
    render(<CspSectionGuard />);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("ne recharge qu'une fois pour des rendus répétés sur le même chemin", () => {
    setDocumentSection("default");
    pathname.value = "/lists/shopping";
    const { rerender } = render(<CspSectionGuard />);

    rerender(<CspSectionGuard />);
    rerender(<CspSectionGuard />);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("relance un rechargement annulé quand le chemin change à nouveau", () => {
    setDocumentSection("default");
    const { rerender } = render(<CspSectionGuard />);

    pathname.value = "/lists/shopping";
    rerender(<CspSectionGuard />);
    pathname.value = "/lists/bucket";
    rerender(<CspSectionGuard />);

    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("relance un rechargement annulé quand on revient sur le même chemin après un chemin compatible", () => {
    setDocumentSection("default");
    const { rerender } = render(<CspSectionGuard />);

    pathname.value = "/lists/shopping";
    rerender(<CspSectionGuard />);
    pathname.value = "/dashboard";
    rerender(<CspSectionGuard />);
    pathname.value = "/lists/shopping";
    rerender(<CspSectionGuard />);

    expect(reload).toHaveBeenCalledTimes(2);
  });

  it("ne recharge qu'une fois sous StrictMode pour un même chemin", () => {
    setDocumentSection("default");
    pathname.value = "/lists/shopping";

    render(<CspSectionGuard />, { wrapper: StrictMode });

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each(["/lists/x.y", "/lists/%2e", "/lists/a%2Fb", "/lists//x"])(
    "chemin non canonique %s : document en default, aucun rechargement",
    (path) => {
      setDocumentSection("default");
      pathname.value = path;

      render(<CspSectionGuard />);

      expect(reload).not.toHaveBeenCalled();
    },
  );
});
