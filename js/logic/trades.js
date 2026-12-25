// FinDash 純邏輯模組（不依賴畫面、Vue、瀏覽器），可直接用 Node 測試。
import { cleanSymbol } from './symbol.js';
import { DEFAULT_SYSTEM_ROLES } from './roles.js';
import { activeSplits, applySplit } from './splits.js';

export const sortTrades = (list) => [...list].sort((a, b) => {
    const d = String(a.date || '').localeCompare(String(b.date || ''));
    if (d !== 0) return d;
    return (a.action === '賣出' ? 1 : 0) - (b.action === '賣出' ? 1 : 0);  // 同一天先算買進、再算賣出
});
// 已實現損益（移動平均成本法）：賣出淨收入 −（賣出當下平均成本 × 賣出股數）
export const calcRealized = (trades, splits = [], today = '9999-12-31') => {
    const pending = activeSplits(splits, today);
    const pos = {}; const by = {}; const rows = []; const ignored = []; let total = 0; const names = {};
    const splitUntil = (date) => {
        while (pending.length && pending[0].date <= date) {
            const s = pending.shift(), p = pos[s.symbol];
            if (!p || !(p.shares > 0)) continue;
            const after = applySplit(p.shares, s);
            const frac = s.type === 'merge' ? p.shares - after * s.n : 0;   // 湊不成 1 股的舊股數
            // 有填返還現金：零股成本移出，差額算已實現；全部湊不成 1 股時，沒填就當返還 0
            if (frac > 0 && (s.cash !== undefined || !after)) {
                const cost = p.cost * frac / p.shares, proceeds = s.cash || 0, gain = proceeds - cost;
                rows.push({ date: s.date, symbol: s.symbol, name: names[s.symbol] || '', merge: true, shares: frac, avgCost: p.cost / p.shares, proceeds, cost, gain });
                p.cost -= cost; by[s.symbol] = (by[s.symbol] || 0) + gain; total += gain;
            }
            p.shares = after; if (!after) p.cost = 0;
        }
    };
    sortTrades(trades).forEach(t => {
        const sym = cleanSymbol(t.symbol);
        if (!sym) return;
        splitUntil(t.date);
        if (t.name) names[sym] = t.name;
        const p = pos[sym] || (pos[sym] = { shares: 0, cost: 0 });
        const shares = Number(t.shares || 0), amt = Number(t.totalAmount || 0);
        if (t.action === '買進') { p.shares += shares; p.cost += amt; }
        else if (t.action === '賣出' && shares > 0) {
            if (p.shares <= 0) { ignored.push({ date: t.date, symbol: sym, shares, reason: '沒有對應的買進紀錄' }); return; }
            const sell = Math.min(shares, p.shares);
            if (sell < shares) ignored.push({ date: t.date, symbol: sym, shares: shares - sell, reason: '賣出股數超過持有，超出部分未計入' });
            const avg = p.cost / p.shares;
            const proceeds = amt * (sell / shares);
            const gain = proceeds - avg * sell;
            rows.push({ date: t.date, symbol: sym, name: t.name || '', shares: sell, avgCost: avg, proceeds, cost: avg * sell, gain });
            p.shares -= sell; p.cost -= avg * sell;
            if (p.shares <= 0) { p.shares = 0; p.cost = 0; }
            by[sym] = (by[sym] || 0) + gain; total += gain;
        }
    });
    splitUntil(today);
    return { total, by, rows, ignored, pos };
};
// 已實現損益「依標的」：每檔一組（合計、筆數、交易由新到舊），依損益金額大小（不分正負）排序
export const groupRealized = (rows) => {
    const m = new Map();
    (rows || []).forEach(r => {
        const g = m.get(r.symbol) || { symbol: r.symbol, name: '', gain: 0, rows: [] };
        g.gain += r.gain; g.name = r.name || g.name; g.rows.unshift(r); m.set(r.symbol, g);
    });
    return [...m.values()].sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain));
};
// 目前還持有的股票代碼（買進加、賣出減，與持股卡同一套算法）；已全數賣出的不算——抓報價只需要這些
export const heldSymbols = (trades, splits, today) => {
    const { pos } = calcRealized(trades, splits, today);
    return Object.keys(pos).filter(k => pos[k].shares > 0);
};

// 股息：項目（或類別）為「股息用途」綁定的名稱，內容為股票代碼；roles 由設定帶入，沒帶就用預設「股息」；未指定＝不計
export const calcDividends = (list, roles = DEFAULT_SYSTEM_ROLES) => {
    const m = {};
    const div = roles && roles.dividend;
    if (!div) return m;
    list.forEach(e => {
        if (e.item !== div && e.category !== div) return;  // 項目或類別符合皆可
        const sym = cleanSymbol(e.content);
        if (!sym) return;
        const amt = Number(e.amount || 0);
        m[sym] = (m[sym] || 0) + (e.type === '支出' ? -amt : amt);
    });
    return m;
};
// 信用卡帳期：k=0 為包含今天的那一期，k=1 為上一期…；結帳日 29~31 遇短月自動取月底
export const lastDayOf = (y, m) => new Date(y, m + 1, 0).getDate();
export const closingOf = (y, m, day) => new Date(y, m, Math.min(day, lastDayOf(y, m)));
export const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const cardPeriod = (closingDay, k, today) => {
    const y = today.getFullYear();
    let m = today.getMonth();
    if (today.getDate() > Math.min(closingDay, lastDayOf(y, m))) m += 1;
    m -= k;
    const end = closingOf(y, m, closingDay);
    const prevEnd = closingOf(y, m - 1, closingDay);
    const start = new Date(prevEnd.getFullYear(), prevEnd.getMonth(), prevEnd.getDate() + 1);
    return { start: ymd(start), end: ymd(end) };
};
