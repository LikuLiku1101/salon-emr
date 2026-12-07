import { MessagesClient } from "./messages-client";

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ lineUserId?: string }>;
}) {
  const sp = await searchParams;
  return <MessagesClient initialLineUserId={sp.lineUserId || null} />;
}
