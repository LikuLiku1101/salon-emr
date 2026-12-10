import { MessagesClient } from "./messages-client";
import { getLineThreadsData } from "@/lib/line-threads";

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ lineUserId?: string }>;
}) {
  const [sp, initialData] = await Promise.all([
    searchParams,
    getLineThreadsData().catch(() => ({
      threads: [],
      blockedUsers: [],
      totalUnread: 0,
      tableMissing: false,
    })),
  ]);

  return (
    <MessagesClient
      initialLineUserId={sp.lineUserId || null}
      initialThreads={initialData.threads}
      initialBlockedUsers={initialData.blockedUsers}
      initialTableMissing={initialData.tableMissing}
    />
  );
}
