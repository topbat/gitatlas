/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  /*
   * dev 模式下默认只信任 localhost；用 127.0.0.1 打开时 HMR 会被判为跨源、
   * 整页不 hydrate（按钮点了没反应）。本地验证常用 127.0.0.1，这里显式放行。
   */
  allowedDevOrigins: ["127.0.0.1", "localhost"],
};

export default nextConfig;
