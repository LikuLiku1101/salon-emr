"use client";

import { useState, useEffect } from "react";
import { LoadingLink } from "@/components/loading-link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Users, CalendarDays, User, LogOut, TrendingUp, FileText, MessageCircle } from "lucide-react";
import { logout } from "@/app/login/actions";
import { PushNotificationButton } from "@/components/push-notification-button";
import { syncAppBadge, UNREAD_SYNC_EVENT } from "@/lib/app-badge";

const navItems = [
  { name: "ダッシュボード", href: "/", icon: LayoutDashboard },
  { name: "顧客・管理", href: "/customers", icon: Users },
  { name: "予約・カルテ", href: "/treatments", icon: CalendarDays },
  { name: "LINE", href: "/messages", icon: MessageCircle },
  { name: "施術明細", href: "/my-payroll", icon: FileText },
  { name: "経営者用", href: "/dashboard", icon: TrendingUp },
];

export function MainNav({ staffName }: { staffName?: string }) {
  const pathname = usePathname();
  const [lineUnread, setLineUnread] = useState(0);

  useEffect(() => {
    let active = true;
    const applyUnread = (count: number) => {
      if (!active) return;
      setLineUnread(count);
      syncAppBadge(count);
    };

    const fetchUnread = async () => {
      try {
        const res = await fetch("/api/line/messages?mode=unreadCount", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        if (typeof data?.unreadCount === "number") {
          applyUnread(data.unreadCount);
        }
      } catch {
        // サイレント無視
      }
    };

    const onUnreadSync = (event: Event) => {
      const custom = event as CustomEvent<{ count?: number }>;
      if (typeof custom.detail?.count === "number") {
        applyUnread(custom.detail.count);
      } else {
        fetchUnread();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchUnread();
      }
    };

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "SHINE_PUSH_RECEIVED") {
        if (typeof event.data.badgeCount === "number") {
          applyUnread(event.data.badgeCount);
        } else {
          fetchUnread();
        }
      }
    };

    fetchUnread();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchUnread();
      }
    }, 60000);

    window.addEventListener(UNREAD_SYNC_EVENT, onUnreadSync);
    document.addEventListener("visibilitychange", onVisibility);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }

    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener(UNREAD_SYNC_EVENT, onUnreadSync);
      document.removeEventListener("visibilitychange", onVisibility);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
    };
  }, [pathname]);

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
                  <span className="relative flex items-center">
                    <Icon className="h-4 w-4" />
                    {item.href === "/messages" && lineUnread > 0 && (
                      <span className="absolute -top-2 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-[#06C755] text-white text-[9px] font-black flex items-center justify-center shadow-xs">
                        {lineUnread > 99 ? "99+" : lineUnread}
                      </span>
                    )}
                  </span>
                  <span className="hidden sm:inline">{item.name}</span>
                </LoadingLink>
              );
            })}
          </div>
        </div>

        {/* ユーザー情報 & 通知設定 & ログアウト */}
        <div className="flex items-center gap-2 sm:gap-3">
          <PushNotificationButton />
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
