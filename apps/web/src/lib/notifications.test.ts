import { test } from "node:test";
import assert from "node:assert/strict";

import {
  emptyStateCopy,
  groupNotifications,
  isUnread,
  markAllRead,
  normalizeNotificationList,
  sortByOccurredDesc,
  unreadCount,
  type NotificationItem,
} from "./notifications";

function item(over: Partial<NotificationItem> = {}): NotificationItem {
  return {
    id: 1,
    repoId: 1,
    repoFullName: "vllm-project/vllm",
    type: "release",
    title: "vllm-project/vllm 发布了 v0.9.0",
    body: null,
    url: "https://github.com/vllm-project/vllm/releases/tag/v0.9.0",
    occurredAt: "2026-12-13T09:30:00.000Z",
    createdAt: "2026-12-13T09:31:00.000Z",
    readAt: null,
    ...over,
  };
}

test("normalizeNotificationList：保留合法条目，丢弃缺必填字段的条目，unread 缺失时按 readAt 推算", () => {
  const raw = {
    items: [
      item({ id: 1 }),
      item({ id: 2, type: "advisory", readAt: "2026-12-13T10:00:00.000Z" }),
      { id: 3, repoId: 1, type: "star", title: "缺 repoFullName", occurredAt: "2026-12-13T09:00:00.000Z" },
      { id: 4, repoId: 1, repoFullName: "a/b", type: "nope", title: "非法类型", occurredAt: "2026-12-13T09:00:00.000Z" },
      null,
    ],
    notes: ["你还没有订阅任何仓库", 42, "  "],
    asOf: "2026-12-13T12:00:00.000Z",
  };
  const list = normalizeNotificationList(raw);
  assert.ok(list);
  assert.equal(list.items.length, 2);
  assert.equal(list.items[1].type, "advisory");
  assert.equal(list.unread, 1);
  assert.deepEqual(list.notes, ["你还没有订阅任何仓库"]);
  assert.equal(list.asOf, "2026-12-13T12:00:00.000Z");
});

test("normalizeNotificationList：形状不可用返回 null（页面渲染错误卡）", () => {
  assert.equal(normalizeNotificationList(null), null);
  assert.equal(normalizeNotificationList("[]"), null);
  assert.equal(normalizeNotificationList({}), null);
  assert.equal(normalizeNotificationList({ items: {} }), null);
});

test("sortByOccurredDesc：时间倒序、不可解析置底、同一时间保持原顺序，且不改入参", () => {
  const list = [
    item({ id: 1, occurredAt: "2026-12-10T00:00:00.000Z" }),
    item({ id: 2, occurredAt: "2026-12-12T00:00:00.000Z" }),
    item({ id: 3, occurredAt: "not-a-date" }),
    item({ id: 4, occurredAt: "2026-12-11T00:00:00.000Z" }),
    item({ id: 5, occurredAt: "2026-12-12T00:00:00.000Z" }),
  ];
  assert.deepEqual(
    sortByOccurredDesc(list).map((entry) => entry.id),
    [2, 5, 4, 1, 3],
  );
  assert.deepEqual(
    list.map((entry) => entry.id),
    [1, 2, 3, 4, 5],
  );
});

test("unreadCount / markAllRead：只改未读条目，读过的保留原 readAt，无变化时返回原引用", () => {
  const readAt = "2026-12-13T10:00:00.000Z";
  const list = [item({ id: 1 }), item({ id: 2, readAt }), item({ id: 3 })];
  assert.equal(unreadCount(list), 2);
  assert.equal(isUnread(list[1]), false);

  const marked = markAllRead(list, "2026-12-13T11:00:00.000Z");
  assert.equal(unreadCount(marked), 0);
  assert.equal(marked[1].readAt, readAt);
  assert.equal(marked[0].readAt, "2026-12-13T11:00:00.000Z");
  assert.equal(list[0].readAt, null); // 纯函数，不改入参

  const allRead = [item({ id: 1, readAt })];
  assert.equal(markAllRead(allRead, readAt), allRead); // 无变化 → 原引用
});

test("groupNotifications：只按真实日期分组，首组标 latest，时间未知单独成组", () => {
  const items = [
    item({ id: 1, occurredAt: "2026-12-13T09:30:00.000Z" }),
    item({ id: 2, occurredAt: "2026-12-12T23:00:00.000Z" }),
    item({ id: 3, occurredAt: "2026-12-05T08:00:00.000Z" }),
    item({ id: 4, occurredAt: "bad" }),
  ];
  const groups = groupNotifications(items, "2026-12-13T12:00:00.000Z");
  assert.deepEqual(
    groups.map((group) => [group.key, group.label, group.latest]),
    [
      ["2026-12-13", "12-13", true],
      ["2026-12-12", "12-12", false],
      ["2026-12-05", "12-05", false],
      ["unknown", "时间未知", false],
    ],
  );
  assert.deepEqual(
    groups.map((group) => group.items.map((entry) => entry.id)),
    [[1], [2], [3], [4]],
  );
});

test("groupNotifications：跨年日期带年份，避免「12-05」歧义", () => {
  const groups = groupNotifications([item({ id: 9, occurredAt: "2025-12-31T10:00:00.000Z" })], "2026-01-02T00:00:00.000Z");
  assert.deepEqual(groups.map((group) => group.label), ["2025-12-31"]);
});

test("emptyStateCopy：没有订阅 → 提示去订阅，notes 原样保留", () => {
  const copy = emptyStateCopy(["你还没有订阅任何仓库，因此没有事件可推送。"]);
  assert.equal(copy.kind, "no-subscriptions");
  assert.equal(copy.title, "还没有订阅任何仓库");
  assert.match(copy.hint, /订阅/);
  assert.deepEqual(copy.notes, ["你还没有订阅任何仓库，因此没有事件可推送。"]);
});

test("emptyStateCopy：有订阅但没有事件 → 不误报「没有订阅」", () => {
  const copy = emptyStateCopy(["已订阅 3 个仓库，暂无新事件。"]);
  assert.equal(copy.kind, "no-events");
  assert.equal(copy.title, "已订阅，暂无新事件");
});

test("emptyStateCopy：全部已读 / 无说明时给中性文案，不猜原因", () => {
  const allRead = emptyStateCopy(["没有未读通知，全部已读。"]);
  assert.equal(allRead.kind, "all-read");

  const unknown = emptyStateCopy([]);
  assert.equal(unknown.kind, "unknown");
  assert.equal(unknown.title, "暂无通知");
  assert.match(unknown.hint, /没有返回任何条目/);
});
