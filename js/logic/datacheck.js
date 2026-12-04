// FinDash 純邏輯（V27.7）：資料檢查——付款方式對不上，以及匯入預覽／儲存明細共用的單筆檢查。
// 類別／項目對不上的既有邏輯在 ledger.js（findCategoryMismatches）；這裡補付款方式，並提供單筆紀錄的檢查。
import { normName } from './roles.js';

// 付款方式「對不上」＝紀錄用的付款方式已被使用者刪除（在已刪除清單內）。沒刪除的付款方式即使清單裡沒有，也會自動補進選單，不算對不上。
export const findPaymentMismatches = (list, hidden) => {
    const h = new Set(hidden || []);
    const groups = {};
    list.forEach(e => {
        const pm = e.paymentMethod;
        if (!pm || !h.has(pm)) return;
        const g = groups[pm] || (groups[pm] = { key: pm, payment: pm, count: 0, ids: [] });
        g.count++; g.ids.push(e.id);
    });
    return Object.values(groups).sort((a, b) => b.count - a.count);
};
// 建議改成哪個付款方式：名稱正規化後相同的現有選項（例如全形／空白／大小寫差異），沒有就不建議
export const suggestPaymentFor = (name, options) => options.find(o => o !== name && normName(o) === normName(name)) || '';
// 要改成 choice：必須是現有選項、且和原本不同才能套用
export const resolvePaymentFix = (g, options, choice) => {
    const payment = choice || '';
    return { payment, valid: !!payment && payment !== g.payment && options.includes(payment), changed: !!payment && payment !== g.payment };
};
// 單筆紀錄的檢查（匯入預覽、儲存明細共用）：回傳要提醒的文字（空陣列＝沒問題）
export const checkRecord = (rec, { categoryItems, hidden }) => {
    const out = [];
    if (rec.category && rec.item) {
        const allow = (categoryItems || {})[rec.category];
        if (!(allow === '*' || (Array.isArray(allow) && allow.includes(rec.item)))) out.push(`「${rec.category} ／ ${rec.item}」不在類別對照表內`);
    }
    if (rec.paymentMethod && (hidden || []).includes(rec.paymentMethod)) out.push(`付款方式「${rec.paymentMethod}」已被刪除`);
    return out;
};
