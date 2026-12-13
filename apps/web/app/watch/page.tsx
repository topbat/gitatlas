import type { Metadata } from "next";
import { WatchList } from "@/components/watch-list";

/**
 * /watch 关注与订阅（M1 尾巴）：
 * 匿名 + localStorage（docs/PRODUCT-PLAN-v2.md §13 第 3 条），不做登录、不请求 /v1/subscriptions。
 * 页面骨架在服务端渲染，订阅读取与逐仓库取数都在客户端完成（WatchList）。
 */
export const metadata: Metadata = {
  title: "关注与订阅 · GitAtlas 码图志",
  description: "本机订阅的仓库清单：健康 / 可学 / 可信度与 7 日增量；订阅只存在这台设备；版本与公告事件会出现在通知页，跨设备同步待接入。",
};

export default function WatchPage() {
  return (
    <div className="container">
      <div className="page-head">
        <h1 className="page-h1">关注与订阅</h1>
        <p className="page-sub">
          订阅以本机浏览器 localStorage 为准，不需要登录；同时会匿名同步一份到服务端，
          用来生成 /notifications 的站内通知。跨设备同步待接入。
        </p>
      </div>

      <WatchList />
    </div>
  );
}
