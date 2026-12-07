-- ============================================================
-- LINEトーク履歴テーブル (line_messages) ＋ 画像保存用バケット (line-media)
-- Supabase Dashboard > SQL Editor に貼り付けて実行してください
-- ============================================================

CREATE TABLE IF NOT EXISTS line_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    line_user_id TEXT NOT NULL,
    customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
    direction TEXT NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
    message_type TEXT NOT NULL DEFAULT 'text',
    content TEXT,
    media_url TEXT,
    line_message_id TEXT UNIQUE,
    sender_name TEXT,
    sender_staff_id UUID REFERENCES staff(id) ON DELETE SET NULL,
    is_read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_line_messages_line_user_created
    ON line_messages (line_user_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_line_messages_customer_created
    ON line_messages (customer_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_line_messages_unread
    ON line_messages (is_read)
    WHERE direction = 'incoming' AND is_read = false;

ALTER TABLE line_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated access to line_messages" ON line_messages;
CREATE POLICY "Allow authenticated access to line_messages" ON line_messages
    FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- LINE送受信画像用の公開Storageバケット
INSERT INTO storage.buckets (id, name, public)
VALUES ('line-media', 'line-media', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read line-media" ON storage.objects;
CREATE POLICY "Public read line-media" ON storage.objects
    FOR SELECT USING (bucket_id = 'line-media');

DROP POLICY IF EXISTS "Authenticated upload line-media" ON storage.objects;
CREATE POLICY "Authenticated upload line-media" ON storage.objects
    FOR INSERT TO authenticated WITH CHECK (bucket_id = 'line-media');
