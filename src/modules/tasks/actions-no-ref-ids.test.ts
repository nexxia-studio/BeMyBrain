// @vitest-environment node
import { describe, expect, it } from "vitest";

import { toToolDefinitions } from "../actions/registry";
import { createTaskActionSchema, updateTaskActionSchema } from "./schemas";

// Tant que la tâche 10 (client et catégorie par NOM) n'est pas faite, le registre n'expose pas les uuid
// clientId / categoryId. Sans base.

const TASK = "3a1f5c2e-8b7d-4e6f-9a0b-1c2d3e4f5a6b";
const REF = "7c8d9e0f-1a2b-4c3d-9e4f-5a6b7c8d9e0f";

describe("registre : pas de clientId ni de categoryId", () => {
  it.each(["clientId", "categoryId"])("tasks.create refuse %s", (key) => {
    const result = createTaskActionSchema.safeParse({
      title: "Relancer",
      side: "pro",
      [key]: REF,
    });

    expect(result.success).toBe(false);
  });

  it.each(["clientId", "categoryId"])("tasks.update refuse %s", (key) => {
    const result = updateTaskActionSchema.safeParse({
      taskId: TASK,
      [key]: REF,
    });

    expect(result.success).toBe(false);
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

  it("le JSON Schema de tasks.create et tasks.update (assistant) ne contient aucune de ces clés", () => {
    const tools = toToolDefinitions("assistant").filter(
      (tool) => tool.name === "tasks.create" || tool.name === "tasks.update",
    );

    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "tasks.create",
      "tasks.update",
    ]);
    for (const tool of tools) {
      const json = JSON.stringify(tool.inputSchema);
      expect(json, tool.name).not.toContain("clientId");
      expect(json, tool.name).not.toContain("categoryId");
    }
  });

  it("le JSON Schema de tasks.list et tasks.listBoard (assistant) ne contient aucune de ces clés", () => {
    const tools = toToolDefinitions("assistant").filter(
      (tool) => tool.name === "tasks.list" || tool.name === "tasks.listBoard",
    );

    expect(tools.map((tool) => tool.name).sort()).toEqual([
      "tasks.list",
      "tasks.listBoard",
    ]);
    for (const tool of tools) {
      const json = JSON.stringify(tool.inputSchema);
      expect(json, tool.name).not.toContain("clientId");
      expect(json, tool.name).not.toContain("categoryId");
    }
  });
});
