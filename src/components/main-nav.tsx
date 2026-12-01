"use client";

import { LoadingLink } from "@/components/loading-link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { LayoutDashboard, Users, CalendarDays, User, LogOut, TrendingUp, FileText } from "lucide-react";
import { logout } from "@/app/login/actions";
import { createClient } from "@/utils/supabase/client";

const navItems = [
  { name: "ダッシュボード", href: "/", icon: LayoutDashboard },
  { name: "顧客・管理", href: "/customers", icon: Users },
  { name: "予約・カルテ", href: "/treatments", icon: CalendarDays },
  { name: "施術明細", href: "/my-payroll", icon: FileText },
  { name: "経営者用", href: "/dashboard", icon: TrendingUp },
];

export function MainNav({ staffName }: { staffName?: string }) {
  const pathname = usePathname();
  const router = useRouter();

  // バックグラウンド復帰時や定期操作時にセッション（トークン）を自動更新して30日間ログインを維持
  useEffect(() => {
    const supabase = createClient();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        router.push("/login");
      }
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        supabase.auth.getSession();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [router]);

  return (
    <nav className="border-b bg-white dark:bg-zinc-950 px-4 sm:px-6 py-3 sm:py-4 shadow-sm">
      <div className="flex items-center justify-between w-full max-w-[1920px] mx-auto">
        <div className="flex items-center gap-4 sm:gap-8">
          <LoadingLink href="/" className="flex items-center">
            <img 
              src="https://menzu-datsumou.com/wp-content/uploads/2022/06/cropped-favicon.png" 
              alt="SHINE Logo" 
              className="h-7 sm:h-8 w-auto object-contain"
            />
          </LoadingLink>
          <div className="flex gap-4 sm:gap-6">
            {navItems.map((item) => {
              if (item.name === "経営者用" && !staffName?.includes("守屋")) {
                return null;
              }
              if (item.name === "施術明細" && staffName?.includes("守屋")) {
                return null;
              }
              const Icon = item.icon;
              const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
              return (
                <LoadingLink
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-1.5 sm:gap-2 text-[11px] sm:text-sm font-bold transition-all hover:text-[var(--salon-purple)] ${
                    isActive ? "text-[var(--salon-purple)]" : "text-zinc-500"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="hidden sm:inline">{item.name}</span>
                </LoadingLink>
              );
            })}
          </div>
        </div>

        {/* ユーザー情報 & ログアウト */}
        <div className="flex items-center gap-3">
          <div className="hidden sm:flex flex-col items-end mr-1">
            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest leading-none">Logged in as</span>
            <span className="text-sm font-black text-gray-800">{staffName || "Staff"}</span>
          </div>
          <div className="flex items-center gap-1.5 bg-gray-50 border rounded-full pl-1 pr-3 py-1 scale-95 sm:scale-100">
            <div className="h-7 w-7 rounded-full bg-[var(--salon-purple)] text-white flex items-center justify-center text-[10px] font-black shadow-sm">
               {staffName?.charAt(0) || <User className="w-4 h-4" />}
            </div>
            <button 
              onClick={() => logout()}
              className="text-gray-400 hover:text-red-500 p-1 rounded-full transition-colors"
              title="ログアウト"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
}
