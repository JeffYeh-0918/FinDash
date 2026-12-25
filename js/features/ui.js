// FinDash 功能模組：提示條、確認／輸入視窗、復原
// 由 index.html 的 setup() 原文搬出；ctx 是共用環境（其他模組提供的成員）。

const { ref, nextTick } = Vue;

export const useUi = (ctx) => {
    // 取用前面模組已建立的成員
    const {
        expenses, stockTrades, selectedExpenseIds, selectedStockIds
    } = ctx;

    // 取用「較晚建立」的模組成員（模組之間互相呼叫）：用到的當下才去 ctx 找
    const syncFromCloud = (...args) => ctx.syncFromCloud(...args);
    const fetchStockPrices = (...args) => ctx.fetchStockPrices(...args);
    const pushToCloud = (...args) => ctx.pushToCloud(...args);
    const renderCharts = (...args) => ctx.renderCharts(...args);

    // ---------- 統一的提示條、確認視窗、輸入視窗（取代瀏覽器內建的 alert / confirm / prompt） ----------
    const toasts = ref([]);
    let toastSeq = 0;
    const dismissToast = (id) => { toasts.value = toasts.value.filter(t => t.id !== id); };
    const showToast = (text, type = 'success', opts = {}) => {
        const id = ++toastSeq;
        toasts.value.push({ id, text, type, action: opts.action || null, actionLabel: opts.actionLabel || '' });
        if (toasts.value.length > 3) toasts.value.shift();
        setTimeout(() => dismissToast(id), opts.ms !== undefined ? opts.ms : (type === 'error' ? 9000 : 3500));
    };
    const runToastAction = (t) => { dismissToast(t.id); if (t.action) t.action(); };
    const toastClass = (type) => ({
        success: 'border-emerald-500/40 text-emerald-200',
        error: 'border-rose-500/40 text-rose-200',
        info: 'border-sky-500/40 text-sky-200'
    }[type] || 'border-slate-600 text-slate-200');
    const dialog = ref(null);
    const askConfirm = (o) => new Promise(resolve => {
        dialog.value = { kind: 'confirm', title: o.title || '請確認', message: o.message || '', confirmText: o.confirmText || '確定', cancelText: o.cancelText || '取消', danger: !!o.danger, hideCancel: !!o.hideCancel, resolve };
    });
    const askInput = (o) => new Promise(resolve => {
        dialog.value = { kind: 'input', title: o.title || '', label: o.label || '', value: o.value || '', confirmText: o.confirmText || '確定', cancelText: '取消', danger: false, hideCancel: false, resolve };
    });
    // 多選一視窗：choices＝[{ value, label, desc, tone: 'primary'|'danger'|'normal' }]；按取消或點背景回傳 null
    const askChoice = (o) => new Promise(resolve => {
        const choices = o.choices || [];
        dialog.value = { kind: 'choice', title: o.title || '請選擇', message: o.message || '', table: o.table || null, choices, selected: o.selected || (choices[0] && choices[0].value) || '', confirmText: '確定', cancelText: o.cancelText || '取消', danger: false, hideCancel: false, resolve };
    });
    const selectChoice = (value) => { const d = dialog.value; if (d && d.kind === 'choice') d.selected = value; };
    // 多選一視窗的確定鈕：跟著目前選的項目變色、變文字（選到會刪資料的項目才用紅色）
    const dialogChoice = (d) => (d && d.kind === 'choice' ? (d.choices.find((c) => c.value === d.selected) || null) : null);
    const dialogIsDanger = (d) => (d && d.kind === 'choice' ? !!(dialogChoice(d) && dialogChoice(d).tone === 'danger') : !!(d && d.danger));
    const dialogConfirmText = (d) => (d && d.kind === 'choice' ? ((dialogChoice(d) && dialogChoice(d).confirmText) || d.confirmText) : (d ? d.confirmText : ''));
    const closeDialog = (result) => { const d = dialog.value; dialog.value = null; if (d) d.resolve(result); };
    const submitDialog = () => { const d = dialog.value; if (!d) return; closeDialog(d.kind === 'confirm' ? true : d.kind === 'choice' ? (d.selected || null) : ((d.value || '').trim() || null)); };
    const cancelDialog = () => { const d = dialog.value; if (!d) return; closeDialog(d.kind === 'confirm' ? false : null); };
    // 同步／報價失敗提示（背景自動同步時，每分鐘最多提示一次，避免洗版）
    let lastSyncFailToast = 0, lastPriceFailToast = 0;
    const notifySyncFailure = (silent, detail) => {
        const now = Date.now();
        if (silent && now - lastSyncFailToast < 60000) return;
        lastSyncFailToast = now;
        showToast(detail ? `同步失敗：${detail}　你的變更仍保留在這台裝置。` : '同步失敗：請確認網路與 API 網址。你的變更仍保留在這台裝置。', 'error', { action: () => syncFromCloud(), actionLabel: '重試' });
    };
    // 7d：顯示「更新市價」的結果（report 來自 logic/prices.js 的 summarizePriceRun）
    //   ok → 只有手動更新才顯示；warn → 紅色提示＋重試，自動更新時每 2 分鐘最多一次
    const notifyPriceFailure = (report, silent) => {
        if (!report || !report.text) return;
        if (report.level === 'ok') { if (!silent) showToast(report.text, 'success'); return; }
        const now = Date.now();
        if (silent && now - lastPriceFailToast < 120000) return;
        lastPriceFailToast = now;
        showToast(report.text, 'error', { action: () => fetchStockPrices(), actionLabel: '重試' });
    };
    // ---------- 復原 ----------
    let undoSnap = null, undoTimer = null;
    const undoToast = ref(null);
    const captureUndo = () => { undoSnap = { e: JSON.stringify(expenses.value), s: JSON.stringify(stockTrades.value), p: JSON.stringify(ctx.appSettings.value.stockSplits || []) }; };
    const armUndo = (msg) => {
        if (!undoSnap) return;
        undoToast.value = msg;
        clearTimeout(undoTimer);
        undoTimer = setTimeout(() => { undoToast.value = null; undoSnap = null; }, 10000);
    };
    const clearUndo = () => { clearTimeout(undoTimer); undoToast.value = null; undoSnap = null; };
    const withUndo = (msg, fn) => { captureUndo(); fn(); armUndo(msg); };
    const undoLast = () => {
        if (!undoSnap) return;
        const snap = undoSnap;
        clearUndo();
        expenses.value = JSON.parse(snap.e);
        stockTrades.value = JSON.parse(snap.s);
        ctx.appSettings.value.stockSplits = JSON.parse(snap.p);
        selectedExpenseIds.value = [];
        selectedStockIds.value = [];
        pushToCloud();
        nextTick(() => renderCharts());
    };

    return {
        toasts, dismissToast, showToast, runToastAction, toastClass, dialog,
        askConfirm, askInput, askChoice, selectChoice, dialogIsDanger, dialogConfirmText, submitDialog, cancelDialog, notifySyncFailure, notifyPriceFailure,
        undoToast, captureUndo, armUndo, clearUndo, withUndo, undoLast
    };
};
