import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addEntry,
  isValidRepoName,
  normalizeRepoName,
  parseWatchlist,
  removeEntry,
  sortByAddedDesc,
  toggleEntry,
  type WatchEntry,
} from "./watchlist";

const at = (iso: string) => new Date(iso).toISOString();

test("isValidRepoName：只接受 owner/repo 一段斜杠", () => {
  assert.equal(isValidRepoName("vllm-project/vllm"), true);
  assert.equal(isValidRepoName("openai/codex"), true);
  assert.equal(isValidRepoName("a/b"), true);
  assert.equal(isValidRepoName("My_Org/repo.name-1"), true);

  assert.equal(isValidRepoName(""), false);
  assert.equal(isValidRepoName("   "), false);
  assert.equal(isValidRepoName("vllm"), false);
  assert.equal(isValidRepoName("a/b/c"), false);
  assert.equal(isValidRepoName("a/"), false);
  assert.equal(isValidRepoName("/b"), false);
  assert.equal(isValidRepoName("a/.."), false);
  assert.equal(isValidRepoName("a b/c"), false);
  assert.equal(isValidRepoName("a/b c"), false);
});

test("normalizeRepoName：容忍粘贴 GitHub URL / 结尾 .git / 尾随斜杠", () => {
  assert.equal(normalizeRepoName("  vllm-project/vllm  "), "vllm-project/vllm");
  assert.equal(normalizeRepoName("https://github.com/vllm-project/vllm"), "vllm-project/vllm");
  assert.equal(normalizeRepoName("https://github.com/vllm-project/vllm.git"), "vllm-project/vllm");
  assert.equal(normalizeRepoName("vllm-project/vllm/"), "vllm-project/vllm");
  assert.equal(isValidRepoName("https://github.com/openai/codex"), true);
});

test("parseWatchlist：损坏 JSON → 空数组，不抛错", () => {
  assert.deepEqual(parseWatchlist("{not json"), []);
  assert.deepEqual(parseWatchlist(""), []);
  assert.deepEqual(parseWatchlist(null), []);
  assert.deepEqual(parseWatchlist(undefined), []);
  assert.deepEqual(parseWatchlist("null"), []);
});

test("parseWatchlist：非数组（对象 / 字符串 / 数字）→ 空数组", () => {
  assert.deepEqual(parseWatchlist('{"fullName":"a/b"}'), []);
  assert.deepEqual(parseWatchlist({ fullName: "a/b" }), []);
  assert.deepEqual(parseWatchlist(42), []);
});

test("parseWatchlist：丢弃非法 fullName，保留合法项", () => {
  const out = parseWatchlist(
    JSON.stringify([
      { fullName: "a/b", addedAt: "2026-12-01T00:00:00.000Z" },
      { fullName: "not-a-repo", addedAt: "2026-12-02T00:00:00.000Z" },
      { fullName: "x/y/z", addedAt: "2026-12-03T00:00:00.000Z" },
      { fullName: "", addedAt: "2026-12-04T00:00:00.000Z" },
      null,
      "a/b",
      { addedAt: "2026-12-05T00:00:00.000Z" },
    ]),
  );
  assert.deepEqual(out, [{ fullName: "a/b", addedAt: at("2026-12-01T00:00:00.000Z") }]);
});

test("parseWatchlist：重复项（忽略大小写）只留一条，后出现的有效时间补空", () => {
  const out = parseWatchlist(
    JSON.stringify([
      { fullName: "OpenAI/Codex" },
      { fullName: "openai/codex", addedAt: "2026-12-02T00:00:00.000Z" },
      { fullName: "openai/CODEX", addedAt: "2026-12-03T00:00:00.000Z" },
    ]),
  );
  assert.equal(out.length, 1);
  assert.equal(out[0].fullName, "OpenAI/Codex"); // 保留最初的大小写
  assert.equal(out[0].addedAt, at("2026-12-02T00:00:00.000Z")); // 不为空时不被后来的覆盖
});

test("parseWatchlist：addedAt 不可解析 → 空串（未知时间），条目仍保留", () => {
  const out = parseWatchlist(JSON.stringify([{ fullName: "a/b", addedAt: "昨天" }, { fullName: "c/d" }]));
  assert.deepEqual(out, [
    { fullName: "a/b", addedAt: "" },
    { fullName: "c/d", addedAt: "" },
  ]);
});

test("parseWatchlist：合法 JSON 正常还原（含 note）", () => {
  const raw = JSON.stringify([{ fullName: "a/b", addedAt: at("2026-12-01T08:30:00.000Z"), note: "  先看这个  " }]);
  assert.deepEqual(parseWatchlist(raw), [
    { fullName: "a/b", addedAt: at("2026-12-01T08:30:00.000Z"), note: "先看这个" },
  ]);
});

test("addEntry：重复添加不改列表（大小写不敏感）", () => {
  const list: WatchEntry[] = [{ fullName: "a/b", addedAt: at("2026-12-01T00:00:00.000Z") }];
  assert.deepEqual(addEntry(list, "a/b", at("2026-12-05T00:00:00.000Z")), list);
  assert.deepEqual(addEntry(list, "A/B", at("2026-12-05T00:00:00.000Z")), list);
  assert.equal(addEntry(list, "a/b"), list); // 未变化时返回原引用，便于判断
});

test("addEntry：非法名直接返回原列表", () => {
  const list: WatchEntry[] = [];
  assert.equal(addEntry(list, "not-a-repo"), list);
  assert.equal(addEntry(list, "a/b/c"), list);
  assert.deepEqual(addEntry(list, "a/b", at("2026-12-01T00:00:00.000Z")), [
    { fullName: "a/b", addedAt: at("2026-12-01T00:00:00.000Z") },
  ]);
});

test("removeEntry：删掉目标项且不修改入参", () => {
  const list: WatchEntry[] = [
    { fullName: "a/b", addedAt: at("2026-12-02T00:00:00.000Z") },
    { fullName: "c/d", addedAt: at("2026-12-01T00:00:00.000Z") },
  ];
  const next = removeEntry(list, "A/B");
  assert.deepEqual(next, [{ fullName: "c/d", addedAt: at("2026-12-01T00:00:00.000Z") }]);
  assert.equal(list.length, 2);

  assert.equal(removeEntry(list, "x/y"), list); // 不存在时原引用返回
  assert.equal(removeEntry(list, "bad name"), list);
});

test("toggleEntry：加入 / 取消，非法名不动列表", () => {
  const empty: WatchEntry[] = [];
  const added = toggleEntry(empty, "a/b", at("2026-12-01T00:00:00.000Z"));
  assert.deepEqual(added, [{ fullName: "a/b", addedAt: at("2026-12-01T00:00:00.000Z") }]);
  assert.deepEqual(empty, []); // 纯函数，不改入参

  const removed = toggleEntry(added, "a/b");
  assert.deepEqual(removed, []);

  assert.equal(toggleEntry(added, "nope"), added);
});

test("sortByAddedDesc：倒序、未知时间置底、同一时间保持原顺序", () => {
  const list: WatchEntry[] = [
    { fullName: "old/one", addedAt: at("2026-12-01T00:00:00.000Z") },
    { fullName: "unknown/one", addedAt: "" },
    { fullName: "new/one", addedAt: at("2026-12-10T00:00:00.000Z") },
    { fullName: "same/first", addedAt: at("2026-12-05T00:00:00.000Z") },
    { fullName: "same/second", addedAt: at("2026-12-05T00:00:00.000Z") },
  ];
  assert.deepEqual(
    sortByAddedDesc(list).map((e) => e.fullName),
    ["new/one", "same/first", "same/second", "old/one", "unknown/one"],
  );
  assert.equal(list[0].fullName, "old/one"); // 不改入参
});

test("sortByAddedDesc：空列表安全", () => {
  assert.deepEqual(sortByAddedDesc([]), []);
});
