// FinDash 功能模組：Excel 匯入／匯出
// 由 index.html 的 setup() 原文搬出；ctx 是共用環境（其他模組提供的成員）。
import { cleanSymbol } from '../logic/symbol.js';
import { buildImportPreview, importAdditions, pickSheet, importDate } from '../logic/importer.js';
import { normalizeSplits, tradeAfterSplit } from '../logic/splits.js';
import { assignCategoryColors } from '../logic/ledger.js';
import { savingIncomeNote } from '../logic/datacheck.js';
import { insertAtDayStart, fromSheetOrder } from '../logic/order.js';
import { assignImportIds, linkedExpenseId, makeId, getDeviceTag } from '../logic/ids.js';

const { ref, computed, nextTick } = Vue;

export const useImportExport = (ctx) => {
    // 取用前面模組已建立的成員
    const {
        showToast, expenses, stockTrades, todayStr, appSettings, captureUndo,
        refreshDynamicOptions, pushToCloud, armUndo, renderCharts
    } = ctx;
    // 股票模組比本模組晚建立：呼叫當下才去 ctx 找（與 ui.js、sync-ui.js 相同做法）
    const fetchStockPrices = (...args) => ctx.fetchStockPrices(...args);

    // 取用「較晚建立」的模組成員（模組之間互相呼叫）：用到的當下才去 ctx 找
    const stockExpenseFields = (...args) => ctx.stockExpenseFields(...args);

    const exportToExcel = () => {
        if (typeof XLSX === 'undefined') {
            showToast('Excel 套件還在載入，請稍後再試。', 'error');
            return;
        }
        const wb = XLSX.utils.book_new();
        
        const formatSlashDate = (dateStr) => {
            if (!dateStr) return '';
            return String(dateStr).replace(/-/g, '/');
        };
        const reversedExpenses = [...expenses.value].reverse();
        const expData = reversedExpenses.map(e => ({
            'ID': e.id,
            '收支類型': e.type, 
            '日期': formatSlashDate(e.date), 
            '類別': e.category, 
            '項目': e.item,
            '內容': e.content, 
            '金額': e.amount, 
            '已付金額': e.paidAmount, 
            '付款方式': e.paymentMethod,
            '付款日': formatSlashDate(e.paymentDate), 
            '結算日': formatSlashDate(e.settlementDate),
            '備註': e.note,
            '關聯股票ID': e.stockId || ''
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expData), '日常收支紀錄');

        const reversedStockTrades = [...stockTrades.value].reverse();
        const stockData = reversedStockTrades.map(s => ({
            'ID': s.id,
            '交易類型': s.action, 
            '交易日期': formatSlashDate(s.date), 
            '股票代碼': cleanSymbol(s.symbol), 
            '標的名稱': s.name,
            '成交單價': s.price, 
            '成交股數': s.shares, 
            '手續費': s.fee, 
            '交易稅': s.tax, 
            '總金額': s.totalAmount,
            ...(a => ({ '分割後單價': a ? +a.price.toFixed(2) : '', '分割後股數': a ? a.shares : '' }))(tradeAfterSplit(s, appSettings.value.stockSplits, todayStr()))
        }));
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(stockData), 'ETF股票交易歷史');
        const splitData = normalizeSplits(appSettings.value.stockSplits).map(s => ({ 'ID': s.id, '股票代碼': s.symbol, '生效日': formatSlashDate(s.date), '類型': s.type === 'merge' ? '合併' : '分割', '分割/合併數': s.n, '返還現金': s.cash ?? '' }));
        if (splitData.length) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(splitData), '股票分割');

        XLSX.writeFile(wb, `FinDash_財務報表_${todayStr()}.xlsx`);
    };
    // （IMPORT 區塊已移到 js/logic/，見檔頭 import）
    // 匯入檔欄位空白時的預設：取目前設定清單的第一個（類別、該類別的第一個項目、付款方式）
    const importDefaults = () => { const m = appSettings.value.categoryItems || {}; const cat = Object.keys(m)[0] || ''; const its = Array.isArray(m[cat]) ? m[cat] : ctx.itemsList.value; return { category: cat, item: its[0] || '', payment: ctx.paymentMethodsList.value[0] || '' }; };
    const showImportPreviewModal = ref(false);
    const importPreview = ref(null);
    const importSummary = computed(() => {
        const p = importPreview.value;
        if (!p) return null;
        const f = (list) => ({ total: list.length, invalid: list.filter(r => r.invalid).length, dup: list.filter(r => r.dup).length, mismatch: list.filter(r => r.mismatch).length, payBad: list.filter(r => r.payBad).length, savingIn: list.filter(r => r.savingIncome).length,
            will: list.filter(r => !r.invalid && !(p.skipDup && r.dup)).length });
        const have = normalizeSplits(appSettings.value.stockSplits);
        const newSplits = (p.splits || []).filter(n => !have.some(h => h.symbol === n.symbol && h.date === n.date)).length;
        return { newSplits, linkedPay: ctx.defaultStockPay(), exp: f(p.expenses), stock: f(p.stocks), add: importAdditions(p.expenses, appSettings.value.categoryItems || {}, appSettings.value.hiddenOptions || [], p.skipDup) };
    });
    const importIssues = computed(() => {
        const p = importPreview.value;
        if (!p) return [];
        const out = [];
        p.expenses.forEach(r => { const why = r.invalid || (r.dup ? '疑似重複（已有相同紀錄）' : [(r.mismatch && !p.addOptions) ? `不在類別對照表內（${r.category}／${r.item}）` : '', r.payBad ? `付款方式「${r.paymentMethod}」已被刪除` : '', r.savingIncome ? savingIncomeNote() : ''].filter(Boolean).join('；')); if (why) out.push({ key: 'e' + r.row, kind: '收支', row: r.row, text: `${r.date} ${r.item} ${r.amount}`, why, bad: !!r.invalid }); });
        p.stocks.forEach(r => { const why = r.invalid || (r.dup ? '疑似重複（已有相同交易）' : ''); if (why) out.push({ key: 's' + r.row, kind: '股票', row: r.row, text: `${r.date} ${r.action} ${r.symbol} ${r.shares} 股`, why, bad: !!r.invalid }); });
        return out.sort((a, b) => Number(b.bad) - Number(a.bad));
    });
    const handleFileUpload = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        if (typeof XLSX === 'undefined') { showToast('Excel 套件還在載入，請稍後再試。', 'error'); e.target.value = ''; return; }
        const reader = new FileReader();
        reader.onload = (evt) => {
            try {
                const workbook = XLSX.read(new Uint8Array(evt.target.result), { type: 'array' });
                // 依分頁名稱找（「日常收支紀錄」「ETF股票交易歷史」，匯出與舊試算表下載的檔案都是這兩個名稱）；找不到才依位置（第 1 個＝收支、第 2 個＝股票）
                const sheetRows = (name, i) => { const nm = pickSheet(workbook.SheetNames, name, i); return nm ? XLSX.utils.sheet_to_json(workbook.Sheets[nm]) : []; };
                const p = buildImportPreview(sheetRows('日常收支紀錄', 0), sheetRows('ETF股票交易歷史', 1), expenses.value, stockTrades.value, appSettings.value.categoryItems, todayStr(), XLSX.SSF, appSettings.value.hiddenOptions || [], appSettings.value, importDefaults());
                if (!p.expenses.length && !p.stocks.length) { showToast('檔案裡沒有可匯入的資料，請確認欄位名稱（可看「匯入說明」）。', 'error'); return; }
                const splits = normalizeSplits((workbook.SheetNames.includes('股票分割') ? XLSX.utils.sheet_to_json(workbook.Sheets['股票分割']) : [])
                    .map((r, i) => ({ id: r['ID'] || `s${Date.now().toString(36)}${i}`, symbol: r['股票代碼'], date: importDate(r['生效日'], XLSX.SSF), type: r['類型'] === '合併' ? 'merge' : 'split', n: r['分割/合併數'], cash: r['返還現金'] })));
                importPreview.value = { splits, fileName: file.name, ...p, skipDup: true, createLinked: false, addOptions: true };
                showImportPreviewModal.value = true;
            } catch (err) {
                console.warn('匯入解析失敗', err);
                showToast('解析檔案失敗，請確認是標準的 XLSX 或 CSV 格式。', 'error');
            }
        };
        reader.readAsArrayBuffer(file);
        e.target.value = '';
    };
    const commitImport = () => {
        const p = importPreview.value;
        if (!p) return;
        const keep = (r) => !r.invalid && !(p.skipDup && r.dup);
        captureUndo();
        const have = normalizeSplits(appSettings.value.stockSplits);
        appSettings.value.stockSplits = [...have, ...(p.splits || []).filter(n => !have.some(h => h.symbol === n.symbol && h.date === n.date))];
        // 一併新增缺少的類別、項目與對照（預設勾選）：新類別屬性＝一般消費、自動配色；既有類別補上檔案裡出現的項目
        if (p.addOptions) {
            const add = importAdditions(p.expenses, appSettings.value.categoryItems || {}, appSettings.value.hiddenOptions || [], p.skipDup);
            if (add.pairs) {
                const m = { ...(appSettings.value.categoryItems || {}) };
                Object.entries(add.map).forEach(([c, items]) => { const cur = m[c]; m[c] = Array.from(new Set([...(Array.isArray(cur) ? cur : []), ...items])); });
                appSettings.value.categoryItems = m;
                assignCategoryColors(appSettings.value, add.newCats);
            }
        }
        const usedExp = new Set(expenses.value.map(e => String(e.id)));
        const usedTrade = new Set(stockTrades.value.map(t => String(t.id)));
        const tag = getDeviceTag();
        const idMap = {};
        p.stocks.forEach(r => { if (r.dup && r.dupOfId !== undefined && r.id) idMap[String(r.id)] = r.dupOfId; });   // 重複而被略過的交易：連動收支改指向既有那筆
        // 7c-4：檔案有 ID 就保留（被用過才配發新的）；沒有 ID 的列用「內容雜湊＋同內容第 n 筆」，兩台匯入同一個檔案會得到相同 ID
        const keptStocks = p.stocks.filter(keep), keptExp = p.expenses.filter(keep);
        const stockIds = assignImportIds('t', keptStocks, usedTrade, tag);
        const expIds = assignImportIds('e', keptExp, usedExp, tag);
        const stocksToAdd = fromSheetOrder(keptStocks.map((r, i) => {
            const id = stockIds[i];
            if (r.id) idMap[String(r.id)] = id;
            return { id, action: r.action, date: r.date, symbol: r.symbol, name: r.name, price: r.price, shares: r.shares, fee: r.fee, tax: r.tax, totalAmount: r.totalAmount };
        }));   // 再反轉成畫面順序（新→舊）
        const expToAdd = fromSheetOrder(keptExp.map((r, i) => {
            const id = expIds[i];
            let stockId = '';
            if (r.stockId) stockId = idMap[String(r.stockId)] !== undefined ? idMap[String(r.stockId)] : (stockTrades.value.some(t => String(t.id) === String(r.stockId)) ? r.stockId : '');
            return { id, type: r.type, date: r.date, category: r.category, item: r.item, content: r.content, amount: r.amount, paidAmount: r.paidAmount, stockId,
                paymentMethod: r.paymentMethod, paymentDate: r.paymentDate, settlementDate: r.settlementDate, note: r.note };
        }));
        let linkedN = 0;
        if (p.createLinked) {
            const linkedIds = new Set(expToAdd.filter(e => e.stockId !== '').map(e => String(e.stockId)));
            const fresh = [];
            stocksToAdd.forEach(t => {
                if (linkedIds.has(String(t.id))) return;
                const lid = linkedExpenseId(t.id, usedExp, tag); usedExp.add(String(lid));   // 由交易 ID 推導，兩台匯入同一檔會得到同一個連動收支
                fresh.push({ id: lid, ...stockExpenseFields(t), stockId: t.id, paidAmount: 0, paymentMethod: ctx.defaultStockPay(), paymentDate: '', settlementDate: '' });
            });
            linkedN = fresh.length;
            expToAdd.push(...fresh);
        }
        expenses.value = insertAtDayStart(expenses.value, expToAdd);        // V22：各自排在該日期當天的最上面（同日：Excel 由舊到新 → 畫面由新到舊，與匯出互為反向）
        stockTrades.value = insertAtDayStart(stockTrades.value, stocksToAdd);
        refreshDynamicOptions();
        pushToCloud();
        showImportPreviewModal.value = false;
        importPreview.value = null;
        const skippedDup = p.skipDup ? [...p.expenses, ...p.stocks].filter(r => !r.invalid && r.dup).length : 0;   // 方便核對筆數：檔案總筆數＝匯入＋略過
        armUndo(`已匯入 ${expToAdd.length - linkedN} 筆收支、${stocksToAdd.length} 筆股票` + (linkedN ? `，並產生 ${linkedN} 筆連動收支` : '') + (skippedDup ? `；略過重複 ${skippedDup} 筆` : ''));
        nextTick(() => renderCharts());
        if (stocksToAdd.length) fetchStockPrices(true);   // 匯入了股票交易 → 馬上取得報價（不用再按「更新市價」）
    };
    const downloadTemplateExcel = () => {
        const wb = XLSX.utils.book_new();
        const sampleExpenses = [
            { 'ID': '', '收支類型': '支出', '日期': '2026/09/02', '類別': '變動支出', '項目': '飲食', '內容': '午餐', '金額': 1850, '已付金額': 0, '付款方式': '現金', '付款日': '2026/09/02', '結算日': '', '備註': '範例' }
        ];
        const sampleStocks = [
            { 'ID': '', '交易類型': '買進', '交易日期': '2026/03/15', '股票代碼': '0050', '標的名稱': '元大台灣50', '成交單價': 165.0, '成交股數': 2000, '手續費': 142, '交易稅': 0, '總金額': 330142 }
        ];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sampleExpenses), '日常收支紀錄');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sampleStocks), 'ETF股票交易歷史');
        XLSX.writeFile(wb, 'FinDash_匯入範例檔.xlsx');
    };

    return {
        exportToExcel, showImportPreviewModal, importPreview, importSummary, importIssues, handleFileUpload,
        commitImport, downloadTemplateExcel
    };
};
