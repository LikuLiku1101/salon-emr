-- ============================================================
-- スタッフ操作履歴テーブル (staff_activity_logs)
-- オーナー（守屋）専用で「誰が何をしたか」を表示するためのログ
-- Supabase Dashboard > SQL Editor に貼り付けて実行してください
-- ============================================================

CREATE TABLE IF NOT EXISTS staff_activity_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    actor_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL,
    action_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    target_customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    target_customer_name TEXT,
    target_url TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_activity_logs_created_at
    ON staff_activity_logs (created_at DESC);

ALTER TABLE staff_activity_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated access to staff_activity_logs" ON staff_activity_logs;
CREATE POLICY "Allow authenticated access to staff_activity_logs" ON staff_activity_logs
    FOR ALL TO authenticated USING (true) WITH CHECK (true);
