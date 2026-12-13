import { describe, expect, it } from "vitest";
import { etagCoordinates } from "../src/etag.js";

describe("ETag 账本坐标", () => {
  it("元数据与子资源分开记账", () => {
    expect(etagCoordinates("https://api.github.com/repos/vllm-project/vllm")).toEqual({
      repoFullName: "vllm-project/vllm",
      resource: "repo",
    });
    expect(
      etagCoordinates("https://api.github.com/repos/vllm-project/vllm/releases?per_page=100"),
    ).toEqual({ repoFullName: "vllm-project/vllm", resource: "releases" });
    expect(
      etagCoordinates("https://api.github.com/repos/vllm-project/vllm/stargazers/history?page=1"),
    ).toEqual({ repoFullName: "vllm-project/vllm", resource: "stargazers-history:p1" });
  });

  it("页码进键，避免多页互相覆盖；其余查询参数不进键", () => {
    const page2 = etagCoordinates(
      "https://api.github.com/repos/o/r/stargazers/history?per_page=30&page=2",
    );
    const page3 = etagCoordinates(
      "https://api.github.com/repos/o/r/stargazers/history?per_page=30&page=3",
    );
    expect(page2?.resource).toBe("stargazers-history:p2");
    expect(page3?.resource).toBe("stargazers-history:p3");
    // since/until 每小时都变，若进键账本会无限膨胀
    expect(
      etagCoordinates("https://api.github.com/repos/o/r/commits?since=2026-12-01&until=2026-12-13")
        ?.resource,
    ).toBe("commits");
  });

  it("非仓库路径（search / 用户）不落账本", () => {
    expect(etagCoordinates("https://api.github.com/search/repositories?q=llm")).toBeNull();
    expect(etagCoordinates("https://api.github.com/users/torvalds")).toBeNull();
  });
});
