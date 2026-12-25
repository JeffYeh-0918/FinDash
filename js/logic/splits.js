// 股票分割／合併（純邏輯）。原始交易不改，換算即時算；生效日當天起的交易視為分割後。
import { cleanSymbol } from './symbol.js';
export const normalizeSplits = (v) => (Array.isArray(v) ? v : []).map(s => ({
    id: String((s && s.id) || ''), symbol: cleanSymbol(s && s.symbol), date: String((s && s.date) || ''),
    type: s && s.type === 'merge' ? 'merge' : 'split', n: Number(s && s.n) || 0,
    ...(s && s.type === 'merge' && String(s.cash ?? '').trim() !== '' && Number(s.cash) >= 0 ? { cash: Number(s.cash) } : {})   // 合併零股的返還現金（選填）
})).filter(s => s.symbol && /^\d{4}-\d{2}-\d{2}$/.test(s.date) && s.n > 1);
export const splitLabel = (s) => s.type === 'merge' ? '合併' : '分割';
export const activeSplits = (splits, today) => normalizeSplits(splits).filter(s => s.date <= today).sort((a, b) => a.date.localeCompare(b.date));
export const applySplit = (shares, s) => s.type === 'merge' ? Math.floor(shares / s.n + 1e-9) : shares * s.n;
export const tradeAfterSplit = (t, splits, today) => {
    const list = activeSplits(splits, today).filter(s => s.symbol === cleanSymbol(t.symbol) && s.date > t.date);
    if (!list.length) return null;
    let shares = Number(t.shares || 0), price = Number(t.price || 0);
    list.forEach(s => { const f = s.type === 'merge' ? 1 / s.n : s.n; shares *= f; price /= f; });
    return { shares: +shares.toFixed(2), price, label: splitLabel(list[list.length - 1]) };
};
// 報價日期早於已生效的分割：舊價換算成分割後的價格
export const priceAfterSplit = (price, quoteDate, symbol, splits, today) => {
    const d = String(quoteDate || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return price;
    return activeSplits(splits, today).filter(s => s.symbol === symbol && s.date > d)
        .reduce((p, s) => s.type === 'merge' ? p * s.n : p / s.n, price);
};

// 返還現金自動記收支（比照股票賣出）。以 stockId＝分割設定 ID 連動；付款方式與付款日等由使用者維護，這裡不覆蓋。
// 回傳 null＝不需要紀錄
export const mergeCashFields = (s, roles, frac) => (s.type === 'merge' && Number(s.cash) > 0 ? {
    type: '收入', date: s.date, category: roles.stockCategory, item: roles.etfSell,
    content: s.symbol, amount: Number(s.cash), note: `合併零股 ${frac} 股`
} : null);
