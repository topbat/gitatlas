export const metadata = {
  title: "GitAtlas · 码图志",
  description: "读懂 GitHub：从发现到跑起来的学习闭环",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body style={{ fontFamily: "Inter, 'Noto Sans SC', system-ui, sans-serif", margin: 0 }}>
        {children}
      </body>
    </html>
  );
}
