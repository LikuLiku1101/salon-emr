-- ============================================================
-- Webプッシュ通知 端末購読テーブル (push_subscriptions)
-- Supabase Dashboard > SQL Editor に貼り付けて実行してください
-- ============================================================

CREATE TABLE IF NOT EXISTS push_subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    staff_id UUID NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
    staff_name TEXT,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_staff_id ON push_subscriptions(staff_id);

ALTER TABLE push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated access to push_subscriptions" ON push_subscriptions;
CREATE POLICY "Allow authenticated access to push_subscriptions" ON push_subscriptions
    FOR ALL TO authenticated USING (true) WITH CHECK (true);
