// @vitest-environment node
import { describe, expect, it } from "vitest";

import { errorTag } from "./error-tag";
import {
  GRANT_REFUSAL,
  OTHER_REFUSAL,
  refusalTag,
  RLS_REFUSAL,
} from "./refusal";

function refusal(message: string) {
  return Object.assign(new Error(message), { code: "42501" });
}

describe("refusalTag", () => {
  it("étiquette « rls » un refus de policy", () => {
    const error = refusal(
      'new row violates row-level security policy for table "tasks"',
    );

    expect(refusalTag(error)).toBe(RLS_REFUSAL);
  });

  it("étiquette « droit » un droit absent", () => {
    expect(refusalTag(refusal("permission denied for table tasks"))).toBe(
      GRANT_REFUSAL,
    );
  });

  it("n'étiquette plus « rls » un 42501 d'une autre cause (must be owner)", () => {
    const tag = refusalTag(refusal("must be owner of table tasks"));

    expect(tag).toBe(OTHER_REFUSAL);
    expect(tag).not.toBe(RLS_REFUSAL);
  });

  it("rend le SQLSTATE seul pour un autre code", () => {
    const error = Object.assign(new Error("boom"), { code: "23505" });

    expect(refusalTag(error)).toBe(errorTag(error));
  });
});
