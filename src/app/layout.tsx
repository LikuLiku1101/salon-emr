import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";
import { MainNav } from "@/components/main-nav";
import { createAdminClient } from "@/utils/supabase/server";
import { VERIFIED_USER_EMAIL_HEADER } from "@/utils/supabase/middleware";
import { Toaster } from "sonner";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL("https://salon-emr.vercel.app"),
  title: "SHINE管理",
  description: "脱毛サロン向け 電子カルテ＆店舗管理システム",
  icons: {
    icon: "/icon.jpg",
    apple: "/icon.jpg",
  },
  appleWebApp: {
    title: "SHINE",
    statusBarStyle: "black-translucent",
    capable: true,
  },
  manifest: "/manifest.webmanifest",
};

export const viewport = {
  themeColor: "#0D9488",
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // middleware.ts で検証済みのユーザーメールのみを参照する。
  // （Server Component 内で supabase.auth.getUser() を呼ばないことで、
  //   404 や並列リクエスト時にリフレッシュトークンを消費してログアウトする事故を完全に防ぐ）
  const headerList = await headers();
  const verifiedEmail = headerList.get(VERIFIED_USER_EMAIL_HEADER);

  let staffName = verifiedEmail || "";
  if (verifiedEmail) {
    const admin = createAdminClient();
    const { data: staff } = await admin
      .from("staff")
      .select("name")
      .eq("email", verifiedEmail)
      .maybeSingle();
    if (staff?.name) staffName = staff.name;
  }

  return (
    <html lang="ja">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-50 min-h-screen`}
      >
        {verifiedEmail && <MainNav staffName={staffName} />}
        <main>{children}</main>
        <Toaster position="top-center" richColors />
      </body>
    </html>
  );
}
