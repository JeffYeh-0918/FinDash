// FinDash 純邏輯（V27.6）：主角區與 KPI 列用到的計算——近 N 個月結餘趨勢、較上月變化、淨儲蓄率、ETF 持股報酬率
// 不依賴 Vue、不碰 DOM，可以直接用 node --test 測試。

// 淨儲蓄率：結餘 ÷ 收入（四捨五入成整數）。V27.6 起不再夾在 0：入不敷出時顯示負值，才看得出超支
export const savingsRate = (income, net) => (Number(income) > 0 ? Math.round((Number(net) / Number(income)) * 100) : 0);

// 'YYYY-MM' 往前／往後推 delta 個月
export const shiftMonthKey = (key, delta) => {
    const [y, m] = String(key).split('-').map(Number);
    const t = y * 12 + (m - 1) + delta;
    return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

// 較上月：回傳 { pct, dir }。上月為 0（或沒有資料）→ pct = null（畫面不顯示，避免除以零與誤導）
export const changeVsPrev = (cur, prev) => {
    const c = Number(cur) || 0, p = Number(prev) || 0;
    if (p === 0) return { pct: null, dir: 'flat' };
    const pct = Math.round(((c - p) / Math.abs(p)) * 1000) / 10;   // 一位小數
    return { pct, dir: pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat' };
};

// 近 count 個月（含 endKey）的結餘序列，舊→新。months 是 ledger.months（key 為 'YYYY-MM'，值有 income／consume）。
// 最早有資料的月份之前不補空月（資料不足 6 個月時只畫有資料的）；中間沒有記錄的月份結餘算 0
export const balanceSeries = (months, endKey, count = 6) => {
    const have = Object.keys(months || {}).filter(k => /^\d{4}-\d{2}$/.test(k)).sort();
    if (!have.length) return [];
    const out = [];
    for (let i = count - 1; i >= 0; i--) {
        const key = shiftMonthKey(endKey, -i);
        if (key < have[0]) continue;
        const b = months[key];
        out.push({ key, label: `${Number(key.slice(5))}月`, value: b ? (Number(b.income) || 0) - (Number(b.consume) || 0) : 0 });
    }
    return out;
};

// 圖上的短金額：≥ 10,000 顯示 40.7K，其餘顯示整數（負號保留）
export const kLabel = (v) => {
    const n = Math.round(Number(v) || 0), a = Math.abs(n);
    const s = a >= 10000 ? (Math.round(a / 100) / 10).toFixed(1) + 'K' : a.toLocaleString('en-US');
    return (n < 0 ? '−' : '') + s;
};

// 趨勢圖的座標：viewBox 為 w×h；上方留 top 放數字、下方留 bottom 放月份。
// 所有值相同或只有 1 點時畫在中間；範圍跨過 0 時回傳 zeroY（畫一條零基準線）
export const trendGeometry = (series, w = 440, h = 120, padX = 22, top = 28, bottom = 24) => {
    if (!series.length) return { points: '', dots: [], zeroY: null };
    const vals = series.map(s => s.value), min = Math.min(...vals), max = Math.max(...vals);
    const span = max - min, innerH = h - top - bottom, innerW = w - padX * 2;
    const yOf = (v) => (span === 0 ? top + innerH / 2 : top + innerH - ((v - min) / span) * innerH);
    const dots = series.map((s, i) => {
        const x = series.length === 1 ? w / 2 : padX + (innerW * i) / (series.length - 1);
        return { x: Math.round(x * 10) / 10, y: Math.round(yOf(s.value) * 10) / 10, key: s.key, label: s.label, value: s.value, text: kLabel(s.value), last: i === series.length - 1 };
    });
    const zeroY = min < 0 && max > 0 ? Math.round(yOf(0) * 10) / 10 : null;
    return { points: dots.map(d => `${d.x},${d.y}`).join(' '), dots, zeroY };
};

// ETF 持股報酬率的顯示切換（9-5 C 方案）：含息／不含息。回傳目前模式要顯示的損益與報酬率，以及「另一種」的數字（小字用）
export const etfView = (sum, incDiv) => (incDiv
    ? { inc: true, label: '含息', pl: sum.incAmount, rate: sum.rateInc, otherLabel: '不含息', otherPl: sum.unrealized, otherRate: sum.rateEx }
    : { inc: false, label: '不含息', pl: sum.unrealized, rate: sum.rateEx, otherLabel: '含息', otherPl: sum.incAmount, otherRate: sum.rateInc });
// ETF 持股報酬率（以「目前仍持有」的成本為分母，與持股卡同一套定義）
// 含息 = 未實現損益 + 仍持有標的的股息；已賣光標的的股息不算進分子（分母沒有它們的成本）
export const etfReturn = (holdings) => {
    const cost = holdings.reduce((s, h) => s + (Number(h.totalCost) || 0), 0);
    const unrealized = holdings.reduce((s, h) => s + (Number(h.unrealizedPL) || 0), 0);
    const dividends = holdings.reduce((s, h) => s + (Number(h.dividends) || 0), 0);
    const rate = (n) => (cost > 0 ? ((n / cost) * 100).toFixed(2) : '0.00');
    return {
        cost: Math.round(cost * 100) / 100,
        unrealized: Math.round(unrealized * 100) / 100,
        dividends: Math.round(dividends * 100) / 100,
        incAmount: Math.round((unrealized + dividends) * 100) / 100,
        rateEx: rate(unrealized),
        rateInc: rate(unrealized + dividends)
    };
};
