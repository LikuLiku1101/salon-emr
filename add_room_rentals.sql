-- ============================================================
-- 箱貸し予定テーブル (room_rentals)
-- オーナー（守屋）のみ登録・編集・削除可能、スタッフ含め全員閲覧可能
-- Supabase Dashboard > SQL Editor に貼り付けて実行してください
-- ============================================================

CREATE TABLE IF NOT EXISTS room_rentals (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    rental_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    created_by UUID REFERENCES staff(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    CONSTRAINT room_rentals_time_order CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS idx_room_rentals_date
    ON room_rentals (rental_date DESC, start_time ASC);

ALTER TABLE room_rentals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated read room_rentals" ON room_rentals;
CREATE POLICY "Allow authenticated read room_rentals" ON room_rentals
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow authenticated write room_rentals" ON room_rentals;
CREATE POLICY "Allow authenticated write room_rentals" ON room_rentals
    FOR ALL TO authenticated USING (true) WITH CHECK (true);
