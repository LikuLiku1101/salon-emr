import { NextResponse } from 'next/server';
import { google } from 'googleapis';
import { createClient } from '@/utils/supabase/server';

export async function POST() {
  try {
    const supabase = await createClient();
    
    // 1. Google Sheets APIの認証設定
    const auth = new google.auth.GoogleAuth({
      credentials: {
        client_email: process.env.GOOGLE_CLIENT_EMAIL,
        private_key: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
      },
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });

    const sheets = google.sheets({ version: 'v4', auth });
    const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;

    // 2. シートの情報を取得（1つ目のシートの名前を取得）
    const meta = await sheets.spreadsheets.get({ spreadsheetId });
    const sheetTitle = meta.data.sheets?.[0].properties?.title || 'シート1';

    // 3. すでに同期済みのシステムID（K列）を取得して重複を防ぐ
    const existingIdsRes = await sheets.spreadsheets.values.get({
      spreadsheetId,
      range: `${sheetTitle}!K:K`,
    });
    // K列にあるIDを配列にする（空の場合は空配列）
    const existingIds = existingIdsRes.data.values?.flat().filter(id => id) || [];

    // 4. Supabaseから必要なデータを全て取得 (カルテと全契約情報)
    const [{ data: treatments, error: treatmentsError }, { data: allContracts }] = await Promise.all([
      supabase
        .from('treatments')
        .select(`
          id,
          customer_id,
          contract_id,
          visit_date,
          visit_count,
          payment_amount,
          payment_status,
          payment_method,
          reserved_content,
          customers ( name ),
          contracts ( id, course_name, installments, total_amount ),
          staff ( name )
        `)
        .not('payment_status', 'is', null)
        .gte('visit_date', '2026-05-01')
        .order('visit_date', { ascending: true }),
      supabase
        .from('contracts')
        .select('id, customer_id, course_name, installments, total_amount, created_at')
        .order('created_at', { ascending: false })
    ]);

    if (treatmentsError) throw treatmentsError;

    // 顧客ごとの最新契約マップ（contract_id未紐付け時のフォールバック用）
    const latestContractByCustomer: Record<string, any> = {};
    allContracts?.forEach(c => {
      if (!latestContractByCustomer[c.customer_id]) {
        latestContractByCustomer[c.customer_id] = c;
      }
    });

    // 5. まだ同期されていない新しい支払いデータだけを抽出
    const newPayments = (treatments || []).filter(t => !existingIds.includes(t.id));

    if (newPayments.length === 0) {
      return NextResponse.json({ success: true, count: 0, message: '新しいデータはありませんでした。' });
    }

    // 6. スプレッドシート用にデータを整形（実際のシートのフォーマットに合わせる）
    const rows = newPayments.map(t => {
      // @ts-ignore
      const staffName = Array.isArray(t.staff) ? t.staff[0]?.name : (t.staff as any)?.name || '';
      // @ts-ignore
      const customerName = t.customers?.name || '';
      const isBulk = (t.payment_status || '').includes('一括');
      const linkedContract = Array.isArray(t.contracts) ? t.contracts[0] : (t.contracts as any);
      const activeContract = linkedContract || (isBulk ? latestContractByCustomer[t.customer_id] : null);

      const courseName = activeContract?.course_name || t.reserved_content || '';
      const installments = activeContract?.installments || 1;
      const totalAmount = isBulk
        ? (activeContract?.total_amount || t.payment_amount || 0)
        : (t.payment_amount || 0);
      const perVisitAmount = isBulk && installments > 1
        ? Math.floor(totalAmount / installments)
        : (t.payment_amount || totalAmount || 0);
      
      // 日付と曜日をフォーマット（例: 4月24日 金）
      const dateObj = new Date(t.visit_date);
      const days = ['日', '月', '火', '水', '木', '金', '土'];
      const dayOfWeek = days[dateObj.getDay()];
      const formattedDate = `${dateObj.getMonth() + 1}月${dateObj.getDate()}日 ${dayOfWeek}`;
      
      return [
        formattedDate,                  // A: 日付
        customerName,                   // B: 氏名
        courseName,                     // C: 内容
        isBulk ? '一括' : '都度',       // D: 支払い形式 (一括 / 都度)
        t.payment_method || '',         // E: 支払い方法 (現金/カード/せたぺい)
        t.visit_count || 1,             // F: 〇回目
        totalAmount,                    // G: 支払い額 (コース総額 or 都度支払い額)
        staffName,                      // H: 施術者
        perVisitAmount,                 // I: 支払い/1回 (一括の1回あたり金額 or 都度支払い額)
        isBulk && installments > 1 ? installments : '', // J: 分割回数 (一括コース回数、都度は空白)
        t.id                            // K: システム用ID（重複防止のため、画面外に記録）
      ];
    });

    // 7. 新しいデータを既存データの下に追記（append）する
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `${sheetTitle}!A:K`, // A列〜K列の末尾に追加
      valueInputOption: 'USER_ENTERED',
      insertDataOption: 'INSERT_ROWS',
      requestBody: {
        values: rows,
      },
    });

    return NextResponse.json({ success: true, count: rows.length });

  } catch (error: any) {
    console.error('Spreadsheet sync error:', error);
    return NextResponse.json(
      { success: false, error: error.message || '同期に失敗しました' },
      { status: 500 }
    );
  }
}
