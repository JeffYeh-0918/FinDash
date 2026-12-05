// FinDash 純邏輯（V27.7）：資料檢查——付款方式對不上，以及匯入預覽／儲存明細共用的單筆檢查。
// 類別／項目對不上的既有邏輯在 ledger.js（findCategoryMismatches）；這裡補付款方式，並提供單筆紀錄的檢查。
import { normName } from './roles.js';
import { classifyRecord } from './ledger.js';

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
// 收入記在「儲蓄投資」類別（不含 ETF 賣出）＝領回，抵減儲蓄淨存入（存入／領回都是正常用法）；這則提醒只是怕把股息、利息誤記在這裡。
// 若是股息、利息，應該改記在一般消費屬性的收入類別；若是儲蓄項目（例如定存解約領回）則維持在這裡。
export const isSavingIncome = (rec, st) => !!st && rec.type === '收入' && classifyRecord(rec, st) === 'saving';
export const savingIncomeNote = () => '股息、利息請移到類別屬性為一般消費的類別；儲蓄項目則可歸納於此。';
export const findSavingIncome = (list, st) => {
    const rows = (list || []).filter(e => isSavingIncome(e, st));
    return { count: rows.length, total: rows.reduce((a, e) => a + Number(e.amount || 0), 0), ids: rows.map(e => e.id) };
};
// 單筆紀錄的檢查（匯入預覽、儲存明細共用）：回傳要提醒的文字（空陣列＝沒問題）
export const checkRecord = (rec, { categoryItems, hidden, settings }) => {
    const out = [];
    if (rec.category && rec.item) {
        const allow = (categoryItems || {})[rec.category];
        if (!(allow === '*' || (Array.isArray(allow) && allow.includes(rec.item)))) out.push(`「${rec.category} ／ ${rec.item}」不在類別對照表內`);
    }
    if (rec.paymentMethod && (hidden || []).includes(rec.paymentMethod)) out.push(`付款方式「${rec.paymentMethod}」已被刪除`);
    if (isSavingIncome(rec, settings)) out.push(savingIncomeNote());
    return out;
};
