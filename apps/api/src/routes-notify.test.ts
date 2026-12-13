import { describe, expect, it } from "vitest";
import { desc, eq } from "drizzle-orm";
import { createTestDb, notifications, repoEvents, repos, subscriptions } from "@gitatlas/db";
import type { Db } from "@gitatlas/db";
import { buildServer } from "./server.js";
import { seed } from "./seed.js";
import { fanoutNotifications } from "./notify-service.js";

const DAY = 86_400_000;

async function repo(db: Db, githubId: number, fullName: string) {
  const [row] = await db
    .insert(repos)
    .values({ githubId, fullName, stars: 10 })
    .returning();
  return row!;
}

function event(repoId: number, tag: string, daysAgo: number): typeof repoEvents.$inferInsert {
  return {
    repoId,
    type: "release",
    payload: { tag, summary: `${tag} 摘要`, url: `https://example.test/${tag}` },
    occurredAt: new Date(Date.now() - daysAgo * DAY),
    dedupeKey: `${repoId}:release:${tag}`,
  };
}

describe("fanoutNotifications", () => {
  it("projects subscribed repo events once and is idempotent", async () => {
    const { db } = await createTestDb();
    const r = await repo(db, 1001, "demo/notify");
    await db.insert(subscriptions).values({ userId: "u1", repoId: r.id });
    await db.insert(repoEvents).values([
      event(r.id, "v1.0.1", 1),
      event(r.id, "v1.0.2", 2),
      event(r.id, "v1.0.3", 3),
    ]);

    expect(await fanoutNotifications(db, { userId: "u1" })).toBe(3);
    expect(await fanoutNotifications(db, { userId: "u1" })).toBe(0);

    const rows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, "u1"))
      .orderBy(desc(notifications.occurredAt));
    expect(rows).toHaveLength(3);
    expect(rows[0]!.title).toContain("demo/notify 发布了 v1.0.1");
    expect(rows[0]!.body).toBe("v1.0.1 摘要");

    // 没订阅的用户不产生通知
    expect(await fanoutNotifications(db, { userId: "u2" })).toBe(0);
  });

  it("is idempotent when the same seed runs twice", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const before = await db.select().from(notifications);
    expect(before.length).toBeGreaterThan(0);

    await seed(db);
    const after = await db.select().from(notifications);
    expect(after.length).toBe(before.length);
    // 通知 id 集合完全一致（没有先删后插的“假幂等”）
    expect(after.map((n) => n.id).sort()).toEqual(before.map((n) => n.id).sort());
  });
});

describe("GET /v1/me/notifications", () => {
  it("returns seeded notifications, unread independent of limit, occurredAt desc", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db, oauthProvider: null });

    const all = await app.inject({ method: "GET", url: "/v1/me/notifications" });
    expect(all.statusCode).toBe(200);
    const full = all.json();
    expect(full.items.length).toBeGreaterThan(0);
    expect(full.unread).toBe(full.items.length);
    expect(full.notes).toEqual([]);
    for (let i = 1; i < full.items.length; i += 1) {
      expect(Date.parse(full.items[i - 1].occurredAt)).toBeGreaterThanOrEqual(
        Date.parse(full.items[i].occurredAt),
      );
    }
    const latest = Math.max(...full.items.map((n: { occurredAt: string }) => Date.parse(n.occurredAt)));
    expect(Date.parse(full.asOf)).toBe(latest);

    const page = await app.inject({ method: "GET", url: "/v1/me/notifications?limit=2" });
    expect(page.json().items).toHaveLength(2);
    // 未读数不受分页影响
    expect(page.json().unread).toBe(full.unread);

    const before = page.json().items[1].occurredAt;
    const older = await app.inject({
      method: "GET",
      url: `/v1/me/notifications?before=${encodeURIComponent(before)}&limit=10`,
    });
    expect(older.json().items.some((n: { id: number }) => n.id === page.json().items[0].id)).toBe(false);
  });

  it("explains an empty notifications list and uses now as asOf (never fakes an event time)", async () => {
    const { db } = await createTestDb();
    const app = await buildServer({ db, oauthProvider: null });

    const res = await app.inject({
      method: "GET",
      url: "/v1/me/notifications",
      headers: { "x-user-id": "nobody" },
    });
    const body = res.json();
    expect(body.items).toEqual([]);
    expect(body.unread).toBe(0);
    expect(body.notes).toContain("还没有订阅任何仓库：订阅后，仓库的 release / 安全公告才会出现在这里。");
    expect(body.notes).toContain("暂无通知");
    expect(Math.abs(Date.parse(body.asOf) - Date.now())).toBeLessThan(10_000);
  });

  it("distinguishes 'subscribed but no events' from 'no subscriptions'", async () => {
    const { db } = await createTestDb();
    const r = await repo(db, 1002, "demo/quiet");
    await db.insert(subscriptions).values({ userId: "quiet", repoId: r.id });
    const app = await buildServer({ db, oauthProvider: null });

    const res = await app.inject({
      method: "GET",
      url: "/v1/me/notifications",
      headers: { "x-user-id": "quiet" },
    });
    const body = res.json();
    expect(body.items).toEqual([]);
    expect(body.notes[0]).toContain("已订阅仓库，但这些仓库还没有事件");
    expect(body.notes).toContain("暂无通知");
  });

  it("notes that the page is empty while history remains", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db, oauthProvider: null });

    const res = await app.inject({
      method: "GET",
      url: "/v1/me/notifications?before=2000-01-01T00:00:00.000Z",
    });
    const body = res.json();
    expect(body.items).toEqual([]);
    expect(body.unread).toBeGreaterThan(0);
    expect(body.notes).toContain("本页为空：这一时间点之前没有更早的通知，历史通知仍可向前翻页。");
  });

  it("400 on invalid limit / before", async () => {
    const { db } = await createTestDb();
    const app = await buildServer({ db, oauthProvider: null });
    expect((await app.inject({ method: "GET", url: "/v1/me/notifications?limit=0" })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/v1/me/notifications?before=not-a-date" })).statusCode).toBe(400);
  });
});

describe("POST /v1/me/notifications/read", () => {
  it("marks ids, is idempotent, then marks all", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db, oauthProvider: null });
    const list = await app.inject({ method: "GET", url: "/v1/me/notifications" });
    const ids = list.json().items.map((n: { id: number }) => n.id) as number[];
    expect(ids.length).toBeGreaterThanOrEqual(2);

    const first = await app.inject({
      method: "POST",
      url: "/v1/me/notifications/read",
      payload: { ids: ids.slice(0, 2) },
    });
    expect(first.json()).toEqual({ ok: true, updated: 2, unread: ids.length - 2 });

    const again = await app.inject({
      method: "POST",
      url: "/v1/me/notifications/read",
      payload: { ids: ids.slice(0, 2) },
    });
    expect(again.json()).toEqual({ ok: true, updated: 0, unread: ids.length - 2 });

    const all = await app.inject({
      method: "POST",
      url: "/v1/me/notifications/read",
      payload: { all: true },
    });
    expect(all.json()).toEqual({ ok: true, updated: ids.length - 2, unread: 0 });
  });

  it("cannot mark another user's notifications", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db, oauthProvider: null });
    const list = await app.inject({ method: "GET", url: "/v1/me/notifications" });
    const id = list.json().items[0].id as number;

    const res = await app.inject({
      method: "POST",
      url: "/v1/me/notifications/read",
      headers: { "x-user-id": "intruder" },
      payload: { ids: [id] },
    });
    expect(res.json()).toEqual({ ok: true, updated: 0, unread: 0 });
  });

  it("all only affects the current userId, never another user's inbox", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const app = await buildServer({ db, oauthProvider: null });
    const before = await app.inject({ method: "GET", url: "/v1/me/notifications" });
    const unreadBefore = before.json().unread as number;
    expect(unreadBefore).toBeGreaterThan(0);

    const other = await app.inject({
      method: "POST",
      url: "/v1/me/notifications/read",
      headers: { "x-user-id": "other-user" },
      payload: { all: true },
    });
    expect(other.json()).toEqual({ ok: true, updated: 0, unread: 0 });

    const after = await app.inject({ method: "GET", url: "/v1/me/notifications" });
    expect(after.json().unread).toBe(unreadBefore);
    expect(after.json().items.every((n: { readAt: string | null }) => n.readAt === null)).toBe(true);
  });

  it("400 when neither ids nor all is provided", async () => {
    const { db } = await createTestDb();
    const app = await buildServer({ db, oauthProvider: null });
    const res = await app.inject({
      method: "POST",
      url: "/v1/me/notifications/read",
      payload: { ids: [] },
    });
    expect(res.statusCode).toBe(400);
  });
});
