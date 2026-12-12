import Link from "next/link";

/** 顶部品牌：GitAtlas · 码图志 */
export function Brand({ subtitle }: { subtitle?: string }) {
  return (
    <header className="brand">
      <h1>
        <Link href="/">GitAtlas</Link>
        <span className="zh">码图志</span>
      </h1>
      <span className="tagline">{subtitle ?? "读懂 GitHub：从「发现」到「跑起来」的学习闭环"}</span>
    </header>
  );
}
