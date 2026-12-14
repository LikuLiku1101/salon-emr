import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "脱毛SHINE専用",
  description: "脱毛サロンSHINE店舗管理システム",
  openGraph: {
    title: "脱毛SHINE専用",
    description: "脱毛サロンSHINE店舗管理システム",
    images: ["/icon.jpg"],
    type: "website",
  },
};

export default function JoinLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
