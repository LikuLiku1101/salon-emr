-- ============================================================
-- スタッフ専用 施術明細確認・承認・自動請求書PDF発行機能 マイグレーションSQL
-- Supabase Dashboard > SQL Editor に貼り付けて実行してください
-- ============================================================

-- 1. staff テーブルに請求元情報（個人事業主プロフィール・振込先）カラムを追加
ALTER TABLE staff ADD COLUMN IF NOT EXISTS invoice_full_name TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS invoice_postal_code TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS invoice_address TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS invoice_phone TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS invoice_registration_number TEXT; -- T番号（任意）
ALTER TABLE staff ADD COLUMN IF NOT EXISTS bank_name TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS bank_branch TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS bank_account_type TEXT DEFAULT '普通';
ALTER TABLE staff ADD COLUMN IF NOT EXISTS bank_account_number TEXT;
ALTER TABLE staff ADD COLUMN IF NOT EXISTS bank_account_holder TEXT;

-- 2. 月次 施術明細・請求書管理テーブル (staff_invoices)
CREATE TABLE IF NOT EXISTS staff_invoices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    staff_id UUID NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
    staff_name TEXT NOT NULL,
    year INTEGER NOT NULL,
    month INTEGER NOT NULL,
    invoice_number TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'requested', -- 'requested' | 'revision_requested' | 'approved' | 'paid'
    commission_rate DECIMAL(5, 2) NOT NULL DEFAULT 0,
    transport_fee_per_day INTEGER NOT NULL DEFAULT 0,
    work_days INTEGER NOT NULL DEFAULT 0,
    total_sales INTEGER NOT NULL DEFAULT 0,
    payroll_amount INTEGER NOT NULL DEFAULT 0,
    transport_amount INTEGER NOT NULL DEFAULT 0,
    adjustment_amount INTEGER NOT NULL DEFAULT 0,
    adjustment_memo TEXT DEFAULT '',
    grand_total INTEGER NOT NULL DEFAULT 0,
    items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    issuer_snapshot JSONB,
    staff_comment TEXT,
    pdf_path TEXT,
    pdf_url TEXT,
    image_url TEXT,
    requested_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    approved_at TIMESTAMP WITH TIME ZONE,
    paid_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE (staff_id, year, month)
);

-- 3. RLS 有効化と認証済みユーザー向けポリシー
ALTER TABLE staff_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated access to staff_invoices" ON staff_invoices;
CREATE POLICY "Allow authenticated access to staff_invoices" ON staff_invoices
    FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- 4. 請求書PDF・画像保存用 Storage バケット (invoices) を作成
INSERT INTO storage.buckets (id, name, public, allowed_mime_types)
VALUES (
    'invoices',
    'invoices',
    true,
    ARRAY['application/pdf', 'image/png', 'image/jpeg']
)
ON CONFLICT (id) DO UPDATE SET
    public = true,
    allowed_mime_types = ARRAY['application/pdf', 'image/png', 'image/jpeg'];

-- Storage オブジェクトへのポリシー
DROP POLICY IF EXISTS "Public read invoices bucket" ON storage.objects;
CREATE POLICY "Public read invoices bucket" ON storage.objects
    FOR SELECT TO public USING (bucket_id = 'invoices');

DROP POLICY IF EXISTS "Authenticated upload invoices bucket" ON storage.objects;
CREATE POLICY "Authenticated upload invoices bucket" ON storage.objects
    FOR INSERT TO authenticated WITH CHECK (bucket_id = 'invoices');

DROP POLICY IF EXISTS "Authenticated update invoices bucket" ON storage.objects;
CREATE POLICY "Authenticated update invoices bucket" ON storage.objects
    FOR UPDATE TO authenticated USING (bucket_id = 'invoices') WITH CHECK (bucket_id = 'invoices');
