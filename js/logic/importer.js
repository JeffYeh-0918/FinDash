// FinDash 純邏輯模組（不依賴畫面、Vue、瀏覽器），可直接用 Node 測試。
import { cleanSymbol } from './symbol.js';
import { isSavingIncome } from './datacheck.js';

// 匯入檔的日期：支援 Excel 日期序號、2026/10/3、2026-10-03；無法辨識回傳 null，空白回傳 ''
export const importDate = (v, ssf) => {
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number' && v > 20000 && v < 80000 && ssf && ssf.parse_date_code) {
        const p = ssf.parse_date_code(v);
        if (p) return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
    }
    const m = String(v).trim().match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
    return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
};
export const importExpKey = (e) => [e.date, e.category, e.item, String(e.content || ''), Number(e.amount || 0), e.paymentMethod].join('|');
export const importStockKey = (t) => [t.date, t.symbol, t.action, Number(t.shares || 0), Number(t.price || 0)].join('|');
// 匯入檔要讀哪個分頁：先依名稱（「日常收支紀錄」「ETF股票交易歷史」），找不到才依位置（第 1 個＝收支、第 2 個＝股票）；沒有就回空字串
export const pickSheet = (sheetNames, name, index) => ((sheetNames || []).includes(name) ? name : ((sheetNames || [])[index] || ''));
export const importNum = (v) => Number(v === undefined || v === null || v === '' ? 0 : v);
// 解析（不寫入）：標出無效、疑似重複、不符合類別對照表的列
export const buildImportPreview = (expRows, stockRows, existingExp, existingStocks, catItems, today, ssf, hiddenOptions = [], settings = null, defaults = {}) => {
    const expCount = {}, stCount = {}, stFirst = {};
    existingExp.forEach(e => { const k = importExpKey(e); expCount[k] = (expCount[k] || 0) + 1; });
    existingStocks.forEach(t => { const k = importStockKey({ ...t, symbol: cleanSymbol(t.symbol) }); stCount[k] = (stCount[k] || 0) + 1; if (!stFirst[k]) stFirst[k] = t.id; });
    const expenses = [], stocks = [];
    expRows.forEach((row, idx) => {
        if (!(row['金額'] || row['項目'])) return;
        const why = [];
        const typeRaw = String(row['收支類型'] || '支出').trim();
        const type = typeRaw === '收入' || typeRaw === '支出' ? typeRaw : null;
        if (!type) why.push('收支類型無法辨識');
        const date = (row['日期'] === undefined || row['日期'] === '') ? today : importDate(row['日期'], ssf);
        if (date === null) why.push('日期無法辨識');
        const amount = importNum(row['金額']), paidAmount = importNum(row['已付金額']);
        if (!isFinite(amount)) why.push('金額不是數字');
        if (!isFinite(paidAmount)) why.push('已付金額不是數字');
        const rec = {
            row: idx + 2, id: row['ID'] || '', stockId: row['關聯股票ID'] || '', type: type || '支出', date: date || '',
            category: String(row['類別'] || defaults.category || '變動支出'), item: String(row['項目'] || defaults.item || '其他'), content: row['內容'] === undefined ? '' : String(row['內容']),
            amount: isFinite(amount) ? amount : 0, paidAmount: isFinite(paidAmount) ? paidAmount : 0, paymentMethod: String(row['付款方式'] || defaults.payment || '付現'),
            paymentDate: importDate(row['付款日'], ssf) || '', settlementDate: importDate(row['結算日'], ssf) || '', note: row['備註'] === undefined ? '' : String(row['備註'])
        };
        rec.invalid = why.join('、');
        const allow = catItems[rec.category];
        rec.mismatch = !rec.invalid && !(allow === '*' || (Array.isArray(allow) && allow.includes(rec.item)));
        rec.payBad = !rec.invalid && hiddenOptions.includes(rec.paymentMethod);   // V27.7：付款方式已被刪除（仍會匯入，只提醒）
        rec.savingIncome = !rec.invalid && isSavingIncome(rec, settings);   // V27.7：收入記在儲蓄投資類別（仍會匯入，只提醒）
        const k = importExpKey(rec);
        rec.dup = !rec.invalid && (expCount[k] || 0) > 0;
        if (rec.dup) expCount[k]--;
        expenses.push(rec);
    });
    stockRows.forEach((row, idx) => {
        if (!(row['股票代碼'] || row['標的名稱'])) return;
        const why = [];
        const aRaw = String(row['交易類型'] || '買進').trim();
        const action = aRaw === '買進' || aRaw === '賣出' ? aRaw : null;
        if (!action) why.push('交易類型無法辨識');
        const date = (row['交易日期'] === undefined || row['交易日期'] === '') ? today : importDate(row['交易日期'], ssf);
        if (date === null) why.push('日期無法辨識');
        const symbol = cleanSymbol(row['股票代碼']);
        if (!symbol) why.push('缺少股票代碼');
        const price = importNum(row['成交單價']), shares = importNum(row['成交股數']), fee = importNum(row['手續費']), tax = importNum(row['交易稅']);
        if (![price, shares, fee, tax].every(isFinite)) why.push('單價、股數或費用不是數字');
        else if (!(shares > 0)) why.push('成交股數必須大於 0');
        const total = row['總金額'] ? Number(row['總金額']) : (action === '賣出' ? (price * shares) - fee - tax : (price * shares) + fee);
        const rec = { row: idx + 2, id: row['ID'] || '', action: action || '買進', date: date || '', symbol, name: String(row['標的名稱'] || 'ETF標的'), price, shares, fee, tax, totalAmount: isFinite(total) ? total : 0 };
        rec.invalid = why.join('、');
        const k = importStockKey(rec);
        rec.dup = !rec.invalid && (stCount[k] || 0) > 0;
        if (rec.dup) { stCount[k]--; rec.dupOfId = stFirst[k]; }
        stocks.push(rec);
    });
    return { expenses, stocks };
};

// 階段五：匯入時「一併新增缺少的類別、項目與對照」。只看會匯入的紀錄（不是無效、也不是被略過的重複）裡「不在對照表」的組合：
// 每個類別只允許「檔案裡實際出現過的項目」；使用者已刪除過的名稱（hiddenOptions）不補；已是「允許全部項目」的類別不用處理。
// 回傳 { map: { 類別: [項目…] }, newCats: [新類別], newItems: [清單裡原本沒有的項目], pairs: 對照組合數 }
export const importAdditions = (records, catItems, hiddenOptions = [], skipDup = true) => {
    const map = {};
    (records || []).forEach(r => {
        if (!r || r.invalid || (skipDup && r.dup) || !r.mismatch) return;
        if (hiddenOptions.includes(r.category) || hiddenOptions.includes(r.item)) return;
        const cur = catItems && catItems[r.category];
        if (cur === '*') return;
        if (Array.isArray(cur) && cur.includes(r.item)) return;
        (map[r.category] = map[r.category] || []);
        if (!map[r.category].includes(r.item)) map[r.category].push(r.item);
    });
    const known = new Set();
    Object.values(catItems || {}).forEach(a => { if (Array.isArray(a)) a.forEach(x => known.add(x)); });
    const newCats = Object.keys(map).filter(c => !(catItems && Object.prototype.hasOwnProperty.call(catItems, c)));
    const newItems = [];
    Object.values(map).forEach(a => a.forEach(x => { if (!known.has(x) && !newItems.includes(x)) newItems.push(x); }));
    return { map, newCats, newItems, pairs: Object.values(map).reduce((n, a) => n + a.length, 0) };
};
