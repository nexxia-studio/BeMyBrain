// @vitest-environment node
import { describe, expect, it } from "vitest";

import { toToolDefinitions } from "../actions/registry";
import { createTaskActionSchema, updateTaskActionSchema } from "./schemas";

// Le registre n'expose jamais d'uuid de client ou de catégorie en entrée : l'assistant les désigne par NOM
// (`client`, `category`), résolu dans l'action (tâche 10). Sans base.

const TASK = "3a1f5c2e-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
const REF = "7c8d9e0f-1a2b-4c3d-9e4f-5a6b7c8d9e0f";
const REF_UUID_KEYS = ["clientId", "categoryId"];

describe("registre : client et catégorie par nom, jamais par uuid", () => {
  it.each(REF_UUID_KEYS)("tasks.create refuse %s", (key) => {
    const result = createTaskActionSchema.safeParse({
      title: "Relancer",
      side: "pro",
      [key]: REF,
    });

    expect(result.success).toBe(false);
  });

  it.each(REF_UUID_KEYS)("tasks.update refuse %s", (key) => {
    const result = updateTaskActionSchema.safeParse({
      taskId: TASK,
      [key]: REF,
    });

    expect(result.success).toBe(false);
  });

  it("tasks.create et tasks.update acceptent client et category par nom", () => {
    expect(
      createTaskActionSchema.safeParse({
        title: "Relancer",
        client: "Gemology",
        category: "SEO",
      }).success,
    ).toBe(true);
    expect(
      updateTaskActionSchema.safeParse({
        taskId: TASK,
        client: null,
        category: "SEO",
      }).success,
    ).toBe(true);
  });

  it("les schémas acceptent toujours une entrée valide sans ces clés", () => {
    expect(
      createTaskActionSchema.safeParse({ title: "Relancer", side: "pro" })
        .success,
    ).toBe(true);
    expect(
      updateTaskActionSchema.safeParse({ taskId: TASK, title: "Titre" })
        .success,
    ).toBe(true);
  });

  it.each([
    ["tasks.create", ["client", "category"]],
    ["tasks.update", ["client", "category"]],
    ["tasks.list", ["client", "category"]],
    ["tasks.listBoard", ["client", "category"]],
  ])(
    "le JSON Schema de %s (assistant) a client et category, décrits, sans uuid",
    (name, keys) => {
      const tool = toToolDefinitions("assistant").find((t) => t.name === name)!;
      const properties = tool.inputSchema.properties as Record<
        string,
        { description?: string }
      >;

      for (const key of keys) {
        expect(typeof properties[key]?.description, `${name}.${key}`).toBe(
          "string",
        );
      }
      const json = JSON.stringify(tool.inputSchema);
      expect(json, name).not.toContain("clientId");
      expect(json, name).not.toContain("categoryId");
    },
  );
});
