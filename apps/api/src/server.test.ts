import { describe, it, expect } from "vitest";
import { buildServer } from "./server.js";
import { seed } from "./seed.js";
import { createTestDb } from "@gitatlas/db";

describe("api routes", () => {
  it("health", async () => {
    const { db } = await createTestDb();
    const app = await buildServer({ db });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true });
  });

  it("rankings returns seeded repos", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db });
    const res = await app.inject({ method: "GET", url: "/v1/rankings?limit=10" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.items.length).toBe(4);
    expect(body.items[0].rankScore).toBeGreaterThanOrEqual(body.items[1].rankScore);
  });

  it("repo detail + deepdive + diagrams", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db });

    const repo = await app.inject({ method: "GET", url: "/v1/repos/vllm-project/vllm" });
    expect(repo.statusCode).toBe(200);
    const repoId = repo.json().id;

    const dd = await app.inject({ method: "GET", url: `/v1/repos/${repoId}/deepdive` });
    expect(dd.statusCode).toBe(200);
    expect(dd.json().chapters.length).toBe(5);

    const chapter = await app.inject({
      method: "GET", url: `/v1/repos/${repoId}/deepdive/A4_abstractions`,
    });
    expect(chapter.statusCode).toBe(200);
    expect(chapter.json().doc.claims[0].evidence.length).toBeGreaterThan(0);

    const diagrams = await app.inject({ method: "GET", url: `/v1/repos/${repoId}/diagrams` });
    expect(diagrams.json().items[0].diagramType).toBe("module_dep");
  });

  it("terms filters by status", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db });
    const res = await app.inject({ method: "GET", url: "/v1/terms?status=locked" });
    const items = res.json().items;
    expect(items.length).toBe(2);
    expect(items.every((t: { status: string }) => t.status === "locked")).toBe(true);
  });
});
