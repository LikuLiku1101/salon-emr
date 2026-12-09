'use client';

import { useRouter, useSearchParams } from 'next/navigation';

export function MonthSelector({ currentYear, currentMonth }: { currentYear: number, currentMonth: number }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const today = new Date();
  const maxDate = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const maxYearMonth = maxDate.getFullYear() * 12 + maxDate.getMonth();

  // 直近（2ヶ月前〜翌月まで）のオプションを作成
  const recentOptions: Array<{ year: number; month: number }> = [];
  for (let i = -2; i <= 1; i++) {
    const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
    recentOptions.push({ year: d.getFullYear(), month: d.getMonth() + 1 });
  }

  // それ以外の過去の月オプションを作成（2年前〜翌月まで、recentに含まれる月を除外・新しい順）
  const otherOptions: Array<{ year: number; month: number }> = [];
  for (let y = maxDate.getFullYear(); y >= today.getFullYear() - 2; y--) {
    for (let m = 12; m >= 1; m--) {
      const ym = y * 12 + (m - 1);
      if (ym > maxYearMonth) continue;
      if (!recentOptions.find(o => o.year === y && o.month === m)) {
        otherOptions.push({ year: y, month: m });
      }
    }
  }

  const selectedValue = `${currentYear}-${currentMonth}`;
  const isRecentSelected = recentOptions.some(o => `${o.year}-${o.month}` === selectedValue);

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (!val) return;
    const [y, m] = val.split('-');
    const params = new URLSearchParams(searchParams.toString());
    params.set('year', y);
    params.set('month', m);
    router.push(`?${params.toString()}`);
  };

  return (
    <div className="flex items-center gap-2">
      {/* 直近の月プルダウン（2ヶ月前〜翌月まで） */}
      <select 
        className="h-10 bg-white border border-gray-200 rounded-lg px-4 font-bold text-sm focus:ring-2 focus:ring-[var(--salon-purple)]/20 outline-none text-gray-700 shadow-sm"
        value={isRecentSelected ? selectedValue : ""}
        onChange={handleChange}
      >
        {!isRecentSelected && (
          <option value="" disabled>過去の月を表示中</option>
        )}
        {recentOptions.map(o => (
          <option key={`${o.year}-${o.month}`} value={`${o.year}-${o.month}`}>
            {o.year}年{o.month}月
          </option>
        ))}
      </select>

      {/* それ以外の過去の月プルダウン */}
      <select 
        className="h-10 bg-white border border-gray-200 rounded-lg px-3 font-bold text-sm focus:ring-2 focus:ring-[var(--salon-purple)]/20 outline-none text-gray-500 shadow-sm"
        value={!isRecentSelected ? selectedValue : ""}
        onChange={handleChange}
      >
        <option value="" disabled>その他の月...</option>
        {otherOptions.map(o => (
          <option key={`${o.year}-${o.month}`} value={`${o.year}-${o.month}`}>
            {o.year}年{o.month}月
          </option>
        ))}
      </select>
    </div>
  );
}
