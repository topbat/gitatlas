import type { Metadata } from "next";
import { WatchList } from "@/components/watch-list";

/**
 * /watch 关注与订阅（M1 尾巴）：
 * 匿名 + localStorage（docs/PRODUCT-PLAN-v2.md §13 第 3 条），不做登录、不请求 /v1/subscriptions。
 * 页面骨架在服务端渲染，订阅读取与逐仓库取数都在客户端完成（WatchList）。
 */
export const metadata: Metadata = {
  title: "关注与订阅 · GitAtlas 码图志",
  description: "本机订阅的仓库清单：健康 / 可学 / 可信度与 7 日增量；订阅只存在这台设备，跨设备同步与通知在 M3。",
};

export default function WatchPage() {
  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">关注与订阅</h1>
        <p className="page-sub">
          订阅只存在这台设备（匿名，写在浏览器 localStorage）；不需要登录，也不会上传。
          跨设备同步与通知投递在 M3 提供，本页不发任何通知。
        </p>
      </div>

      <WatchList />
    </div>
  );
}
