import { describe, expect, it } from "vitest";

import { centsToEuros } from "./cents-to-euros";

describe("centsToEuros", () => {
  it("convertit par arithmétique entière", () => {
    expect(centsToEuros(57900)).toBe("579.00");
    expect(centsToEuros(5)).toBe("0.05");
    expect(centsToEuros(0)).toBe("0.00");
    expect(centsToEuros(123456)).toBe("1234.56");
  });
});
