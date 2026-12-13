import { describe, expect, it } from "vitest";
import { createTestDb } from "@gitatlas/db";
import { RANKING_BOARDS } from "@gitatlas/shared";
import {
  computeBoard,
  loadBoardData,
  readBoardSnapshot,
  recomputeAllBoards,
} from "@gitatlas/rankings";
import { seed } from "./seed.js";

describe("demo 数据上的榜单重算", () => {
  it("重算 6 个榜后快照快路径生效，条数与 live 一致", async () => {
    const { db } = await createTestDb();
    await seed(db);
    const now = new Date();

    const outcome = await recomputeAllBoards(db, { now });
    expect(outcome.failed).toEqual([]);
    expect(outcome.boards).toHaveLength(6);

    let hit = 0;
    for (const board of RANKING_BOARDS) {
      const live = computeBoard(board, await loadBoardData(db, { now }), {
        now,
        limit: 20,
      });
      const snapshot = await readBoardSnapshot(db, board, { now, limit: 20 });

      if (live.items.length === 0) {
        // 空榜不会留下快照行：读不到不是错误
        expect(snapshot).toBeNull();
        continue;
      }
      expect(snapshot?.source).toBe("snapshot");
      expect(snapshot?.items.map((i) => i.repoId)).toEqual(live.items.map((i) => i.repoId));
      hit += 1;
    }

    // demo 数据下至少 trend/fastest/new/active 有真实快照
    expect(hit).toBeGreaterThanOrEqual(4);
  });
});
