// 股票分割設定視窗與歷史紀錄的換算顯示
import { cleanSymbol } from '../logic/symbol.js';
import { calcRealized } from '../logic/trades.js';
import { normalizeSplits, tradeAfterSplit, applySplit, mergeCashFields } from '../logic/splits.js';
import { rolesOf } from '../logic/roles.js';
import { insertAtDayStart, putRecord } from '../logic/order.js';
import { makeId, getDeviceTag } from '../logic/ids.js';
const { ref, computed } = Vue;

export const useSplitsUi = (ctx) => {
    const { expenses, appSettings, stockTrades, todayStr, pushToCloud, showToast, withUndo, askConfirm } = ctx;
    const blank = () => ({ id: '', type: 'split', symbol: '', date: '', n: '', cash: '', pay: '' });
    const linkedPay = (id) => (expenses.value.find(e => String(e.stockId) === id) || {}).paymentMethod;   // 付款方式以收支紀錄為準
    const showSplitModal = ref(false);
    const splitForm = ref(blank());
    const splitRows = computed(() => normalizeSplits(appSettings.value.stockSplits).sort((a, b) => b.date.localeCompare(a.date)));
    const splitSymbols = computed(() => {
        const m = new Map();
        stockTrades.value.forEach(t => { const s = cleanSymbol(t.symbol); if (s && !m.get(s)) m.set(s, t.name || ''); });
        return [...m].sort().map(([symbol, name]) => ({ symbol, name }));
    });
    const splitValid = computed(() => { const f = splitForm.value; return !!(f.symbol && f.date && Number.isInteger(Number(f.n)) && Number(f.n) > 1); });
    const splitPreview = computed(() => {
        if (!splitValid.value) return null;
        const f = splitForm.value;
        const others = splitRows.value.filter(s => s.id !== f.id);
        const p = calcRealized(stockTrades.value.filter(t => t.date < f.date), others, f.date).pos[f.symbol];
        if (!p || !(p.shares > 0)) return { none: true };
        const after = applySplit(p.shares, { type: f.type, n: Number(f.n) });
        const frac = f.type === 'merge' ? p.shares - after * Number(f.n) : 0;
        const fracCost = p.cost * frac / p.shares;
        const filled = String(f.cash ?? '').trim() !== '' && Number(f.cash) >= 0;
        const moved = frac > 0 && (filled || !after);
        const left = moved ? p.cost - fracCost : p.cost;
        return { before: p.shares, after, frac, fracCost, moved, gain: (filled ? Number(f.cash) : 0) - fracCost, costAfter: left, avgBefore: p.cost / p.shares, avgAfter: after ? left / after : 0 };
    });
    const splitView = ref('list');          // list＝清單、form＝新增／修改
    let formSnap = '';
    const openForm = (v) => { v.pay = v.pay || ctx.defaultStockPay(); splitForm.value = v; formSnap = JSON.stringify(v); splitView.value = 'form'; };
    const splitDirty = () => splitView.value === 'form' && JSON.stringify(splitForm.value) !== formSnap;
    const openSplitModal = () => { openForm(blank()); if (splitRows.value.length) splitView.value = 'list'; showSplitModal.value = true; };
    const addSplit = () => openForm(blank());
    const editSplit = (s) => openForm({ ...blank(), ...s, pay: linkedPay(s.id) });
    const cancelSplit = async () => {
        if (!splitRows.value.length) { ctx.requestClose('showSplitModal'); return; }
        if (splitDirty() && !(await askConfirm({ title: '放棄尚未儲存的內容？', message: '剛剛填寫的內容會消失。', confirmText: '放棄', cancelText: '繼續編輯', danger: true }))) return;
        splitView.value = 'list';
    };
    const splitName = (symbol) => (splitSymbols.value.find(o => o.symbol === symbol) || {}).name || '';
    const splitPending = (s) => s.date > todayStr();
    const saveSplit = () => {
        if (!splitValid.value) return;
        const { pay, ...form } = splitForm.value;
        const f = { ...form, n: Number(form.n), id: form.id || `s${Date.now().toString(36)}` };
        if (splitRows.value.some(s => s.id !== f.id && s.symbol === f.symbol && s.date === f.date)) { showToast('這檔股票在同一天已經有設定。', 'error'); return; }
        const frac = (splitPreview.value && splitPreview.value.frac) || 0;
        const roles = rolesOf(appSettings.value);
        const cashed = mergeCashFields(f, roles, frac);
        if (cashed && !frac) { showToast('生效日前沒有零股，返還現金請留空。', 'error'); return; }
        if (cashed && !(cashed.category && cashed.item)) { showToast('請先到「類別與項目 → 股票連動」指定股票類別與賣出項目。', 'error'); return; }
        appSettings.value.stockSplits = [...splitRows.value.filter(s => s.id !== f.id), f];
        const linked = expenses.value.find(e => String(e.stockId) === f.id);
        if (!cashed) { if (linked) expenses.value = expenses.value.filter(e => e !== linked); }
        else if (linked) expenses.value = putRecord(expenses.value, linked.id, { ...linked, ...cashed, paymentMethod: pay });
        else expenses.value = insertAtDayStart(expenses.value, { id: makeId(new Set(expenses.value.map(e => String(e.id))), getDeviceTag()), ...cashed, stockId: f.id, paidAmount: 0, paymentMethod: pay, paymentDate: '', settlementDate: '' });
        splitView.value = 'list';
        pushToCloud();
        showToast('已儲存股票分割');
    };
    const removeSplit = (s) => {
        withUndo(`已刪除 ${s.symbol} 的分割設定`, () => {
            appSettings.value.stockSplits = splitRows.value.filter(x => x.id !== s.id);
            expenses.value = expenses.value.filter(e => String(e.stockId) !== s.id);
        });
        showSplitModal.value = false;   // 關掉視窗，「復原」才按得到
        pushToCloud();
    };
    const tradeSplit = (t) => tradeAfterSplit(t, appSettings.value.stockSplits, todayStr());

    return { showSplitModal, splitForm, splitRows, splitSymbols, splitValid, splitPreview, openSplitModal, editSplit, addSplit, cancelSplit, splitView, splitName, splitPending, splitDirty, saveSplit, removeSplit, tradeSplit };
};
