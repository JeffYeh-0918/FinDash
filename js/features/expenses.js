// FinDash 功能模組：日常收支：篩選、分頁、勾選合計、拖曳排序、新增／編輯／刪除、批次操作
// 由 index.html 的 setup() 原文搬出；ctx 是共用環境（其他模組提供的成員）。
import { syncSelection, isExactSelection } from '../logic/selection.js';
import { classifyRecord } from '../logic/ledger.js';
import { sortByDateDesc, insertAtDayStart, putRecord } from '../logic/order.js';
import { makeId, getDeviceTag } from '../logic/ids.js';

const { ref, nextTick, computed, watch } = Vue;

export const useExpenses = (ctx) => {
    // 取用前面模組已建立的成員
    const {
        selectedExpenseIds, selectedStockIds, expenses, stockTrades, pushToCloud,
        renderCharts, visibleCount, PAGE_SIZE, expenseSearch, selectedCategoryFilters, selectedItemFilters,
        selectedPaymentFilters, selectedTypeFilters, selectedYear, selectedMonth, expenseMonthFilterScope, filterYears,
        filterMonths, targetCopyDate, todayStr, showBatchCopyModal, showToast, captureUndo,
        armUndo, editingExpenseId, expenseForm, appSettings, categoriesList, allowedItems, recordItems,
        itemsList, paymentMethodsList, expenseSnap, showExpenseModal, withUndo, askConfirm,
        batchDateType, showBatchDateModal, targetBatchDate
    } = ctx;

    // 取用「較晚建立」的模組成員（模組之間互相呼叫）：用到的當下才去 ctx 找（V18 起拖曳已移出，這裡目前沒有用到）
    // （拖曳排序 V18 起改由 card-drag.js 處理，使用 Pointer Events；排序邏輯在 js/logic/reorder.js）
    // ---------- 勾選紀錄的合計 ----------
    const selectedExpenseStats = computed(() => {
        const ids = new Set(selectedExpenseIds.value.map(String));
        // V27.7：支出／收入合計與月收支表同一套——不含儲蓄投資（ETF 買賣、定存）與代墊；那兩類另外列在 xferOut／xferIn（存入、買進／領回、賣出）與 advance（代墊）
        const r = { n: 0, exp: 0, inc: 0, paidExp: 0, paidInc: 0, hidden: 0, xferOut: 0, xferIn: 0, advance: 0 };
        const visible = new Set(filteredExpenses.value.map(e => String(e.id)));
        expenses.value.forEach(e => {
            if (!ids.has(String(e.id))) return;
            r.n++;
            if (!visible.has(String(e.id))) r.hidden++;
            const amt = Number(e.amount || 0), paid = Number(e.paidAmount || 0);
            const kind = classifyRecord(e, appSettings.value);
            if (kind === 'advance') r.advance += amt;
            else if (kind === 'buy' || kind === 'sell' || kind === 'saving') { if (e.type === '收入') r.xferIn += amt; else r.xferOut += amt; }
            else if (e.type === '收入') { r.inc += amt; r.paidInc += paid; } else { r.exp += amt; r.paidExp += paid; }
        });
        return r;
    });
    const loadMoreExpenses = () => { visibleCount.value += PAGE_SIZE; };
    const onExpenseScroll = (ev) => {
        const el = ev.target;
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80 && visibleCount.value < filteredExpenses.value.length) loadMoreExpenses();
    };
    watch([expenseSearch, selectedCategoryFilters, selectedItemFilters, selectedPaymentFilters, selectedTypeFilters, selectedYear, selectedMonth, expenseMonthFilterScope, filterYears, filterMonths], () => { visibleCount.value = PAGE_SIZE; }, { deep: true });
    const dateFilterActive = computed(() => filterYears.value.length > 0 || filterMonths.value.length > 0);
    const yearsOf = (list) => Array.from(new Set(list.map(x => String(x.date || '').slice(0, 4)).filter(y => /^\d{4}$/.test(y)))).sort().reverse();
    const expenseYearOptions = computed(() => yearsOf(expenses.value));
    const filteredExpenses = computed(() => {
        const prefix = `${selectedYear.value}-${String(selectedMonth.value).padStart(2, '0')}`;
        const kw = (expenseSearch.value || '').trim().toLowerCase();
        // V22：依日期排序（新的在上；同一天內維持原本順序）
        return sortByDateDesc(expenses.value.filter(e => {
            const matchMonth = dateFilterActive.value
                ? ((filterYears.value.length === 0 || filterYears.value.includes(String(e.date || '').slice(0, 4))) && (filterMonths.value.length === 0 || filterMonths.value.includes(String(parseInt(String(e.date || '').slice(5, 7), 10)))))
                : (expenseMonthFilterScope.value === 'ALL' || (e.date && e.date.startsWith(prefix)));
            const matchKw = !kw || 
                (e.item && String(e.item).toLowerCase().includes(kw)) ||
                (e.category && String(e.category).toLowerCase().includes(kw)) ||
                (e.content && String(e.content).toLowerCase().includes(kw)) ||
                (e.note && String(e.note).toLowerCase().includes(kw));
            const matchCat = selectedCategoryFilters.value.length === 0 || selectedCategoryFilters.value.includes(e.category);
            const matchItem = selectedItemFilters.value.length === 0 || selectedItemFilters.value.includes(e.item);
            const matchPay = selectedPaymentFilters.value.length === 0 || selectedPaymentFilters.value.includes(e.paymentMethod);
            const matchType = selectedTypeFilters.value.length === 0 || selectedTypeFilters.value.includes(e.type);
            return matchMonth && matchKw && matchCat && matchItem && matchPay && matchType;
        }));
    });
    const displayedExpenses = computed(() => filteredExpenses.value.slice(0, visibleCount.value));
    const expenseFilterActive = computed(() => !!((expenseSearch.value || '').trim() || selectedCategoryFilters.value.length || selectedItemFilters.value.length
        || selectedPaymentFilters.value.length || selectedTypeFilters.value.length || filterYears.value.length || filterMonths.value.length));
    const resetFilters = () => {
        selectedExpenseIds.value = [];
        expenseSearch.value = '';
        selectedCategoryFilters.value = [];
        selectedItemFilters.value = [];
        selectedPaymentFilters.value = [];
        selectedTypeFilters.value = [];
        filterYears.value = [];
        filterMonths.value = [];
    };
    // 篩選改變：看不到的勾選暫存起來，篩選放寬後自動補回；使用者自己動手改選取（點選、清除、批次操作）就不再補回
    const hiddenExpenseSel = ref([]);
    let expSyncing = false;
    watch(filteredExpenses, (list) => {
        const r = syncSelection(selectedExpenseIds.value, hiddenExpenseSel.value, list);
        hiddenExpenseSel.value = r.stash;
        if (r.changed) { expSyncing = true; selectedExpenseIds.value = r.ids; }
    });
    // 暫存只在「重新開始」時清掉：選取被清空（完成、取消全選、清除勾選、批次操作後）或按「全選」。手動點掉一筆不影響暫存
    watch(selectedExpenseIds, (ids) => { if (expSyncing) { expSyncing = false; return; } if (!ids.length) hiddenExpenseSel.value = []; });
    const monthSelectOptions = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} 月` }));
    const typeSelectOptions = [{ value: '支出', label: '支出 (-)' }, { value: '收入', label: '收入 (+)' }];
    const expenseYearSelectOptions = computed(() => expenseYearOptions.value.map(y => ({ value: y, label: `${y} 年` })));
    const isAllExpensesSelected = computed(() => isExactSelection(selectedExpenseIds.value, filteredExpenses.value));
    const toggleSelectAllExpenses = (e) => { hiddenExpenseSel.value = []; selectedExpenseIds.value = e.target.checked ? filteredExpenses.value.map(x => x.id) : []; };
    // 執行批次複製功能
    const openBatchCopyModal = () => {
        if (selectedExpenseIds.value.length === 0) return;
        targetCopyDate.value = todayStr();
        showBatchCopyModal.value = true;
    };
    const applyBatchCopy = () => {
        if (!targetCopyDate.value) {
            showToast('請選擇目標複製日期', 'error');
            return;
        }
        captureUndo();
        const targetItems = expenses.value.filter(e => selectedExpenseIds.value.includes(e.id));
        const usedIds = new Set(expenses.value.map(e => String(e.id)));
        const newItems = targetItems.map(() => {
            const newId = makeId(usedIds, getDeviceTag());   // 7c-4：時間戳-裝置標籤
            usedIds.add(newId);
            return newId;
        }).map((newId, i) => ({
            ...targetItems[i],
            id: newId,
            date: targetCopyDate.value,
            paymentDate: '',
            settlementDate: '',
            stockId: ''
        }));
        
        expenses.value = insertAtDayStart(expenses.value, newItems);   // V22：排在目標日期當天的最上面
        showBatchCopyModal.value = false;
        selectedExpenseIds.value = [];
        pushToCloud();
        armUndo(`已複製 ${newItems.length} 筆資料至 ${targetCopyDate.value}`);
        nextTick(() => renderCharts());
    };
    const openExpenseModal = (item = null) => {
        if (item) {
            editingExpenseId.value = item.id;
            expenseForm.value = { ...item };
        } else {
            editingExpenseId.value = null;
            expenseForm.value = { type: '支出', date: todayStr(), category: Object.keys(appSettings.value.categoryItems)[0] || categoriesList.value[0], item: (recordItems(Object.keys(appSettings.value.categoryItems)[0])[0]) || '', content: '', amount: null, paidAmount: null, note: '', paymentMethod: paymentMethodsList.value[0], paymentDate: '', settlementDate: '' };
        }
        expenseSnap.value = JSON.stringify(expenseForm.value);
        showExpenseModal.value = true;
    };
    const saveExpenseSubmit = () => {
        const f = expenseForm.value;
        const prepaidList = (appSettings.value && appSettings.value.prepaidMethods) || [];
        let orig = {}; try { orig = JSON.parse(expenseSnap.value) || {}; } catch (e) { orig = {}; }
        let amount = Number(f.amount || 0), paid = Number(f.paidAmount || 0);
        if (prepaidList.includes(f.paymentMethod)) { if (paid > 0) amount = 0; }   // 預付類：使用金額記在已付金額，金額為 0
        else paid = (editingExpenseId.value && !prepaidList.includes(orig.paymentMethod)) ? Number(orig.paidAmount || 0) : 0;   // 非預付類看不到已付金額：維持原值（新增＝0），不留下切換時的殘值
        let data = { ...f, amount, paidAmount: paid };
        const before = editingExpenseId.value ? expenses.value.find(e => e.id === editingExpenseId.value) : null;
        if (before && linkSourceOf(before)) data = { ...before, paymentDate: f.paymentDate, settlementDate: f.settlementDate };   // 連動紀錄只收付款日與結算日
        if (editingExpenseId.value) {
            // V22：日期沒變＝原地更新；日期改了＝搬到新日期當天的最上面
            expenses.value = putRecord(expenses.value, editingExpenseId.value, { id: editingExpenseId.value, ...data });
        } else {
            expenses.value = insertAtDayStart(expenses.value, { id: makeId(new Set(expenses.value.map(e => String(e.id))), getDeviceTag()), ...data });   // V22：排在當天最上面
        }
        showExpenseModal.value = false;
        pushToCloud();
        nextTick(() => renderCharts());
    };
    // 連動股票交易的收支：找出它連動的那筆股票交易（沒有連動、或交易已不存在就是 null）
    const linkedTradeOf = (item) => {
        if (!item || item.stockId === undefined || item.stockId === null || item.stockId === '') return null;
        return stockTrades.value.find(t => String(t.id) === String(item.stockId)) || null;
    };
    // 連動紀錄（股票交易或股票合併自動建立）：回傳來源名稱；來源已不存在就當一般紀錄
    const linkSourceOf = (item) => {
        if (linkedTradeOf(item)) return '股票紀錄';
        const id = item && item.stockId ? String(item.stockId) : '';
        return id && (ctx.appSettings.value.stockSplits || []).some(s => String(s.id) === id) ? '股票合併' : '';
    };
    const expenseLink = computed(() => showExpenseModal.value && editingExpenseId.value ? linkSourceOf(expenses.value.find(e => e.id === editingExpenseId.value)) : '');
    const expenseDeleteNeedsConfirm = (item) => !!linkSourceOf(item);   // 滑動刪除：連動紀錄先彈回
    const blockedHint = (src) => src === '股票合併' ? '此筆紀錄由股票合併自動建立\n刪除紀錄請到「股票分割」' : '此筆紀錄由股票紀錄自動建立\n刪除交易請到「股票交易紀錄」';
    // 單筆刪除：一般收支直接刪並提供「復原」；連動紀錄不能在這裡刪。回傳 true＝已刪除
    const confirmDeleteExpense = async (item, opts = {}) => {
        const src = linkSourceOf(item);
        if (src) { ctx.showToast(blockedHint(src), 'error'); return false; }
        if (opts.beforeRemove) await opts.beforeRemove();
        withUndo('已刪除 1 筆收支紀錄', () => { expenses.value = expenses.value.filter(e => e.id !== item.id); });
        pushToCloud();
        nextTick(() => renderCharts());
        return true;
    };
    // 編輯視窗裡的「刪除」：先關視窗再刪（連動的會先跳確認）
    const deleteEditingExpense = () => {
        const item = expenses.value.find(e => e.id === editingExpenseId.value);
        if (!item) return;
        return confirmDeleteExpense(item, { beforeRemove: () => { showExpenseModal.value = false; } });
    };
    const confirmBatchDeleteExpenses = async () => {
        const picked = expenses.value.filter(e => selectedExpenseIds.value.includes(e.id));
        const ids = new Set(picked.filter(e => !linkSourceOf(e)).map(e => e.id));
        const kept = picked.length - ids.size;
        if (!ids.size) { ctx.showToast('勾選記錄皆是連動記錄\n刪除紀錄請到「ETF與股票」或「股票分割」', 'error'); return; }
        if (await askConfirm({ title: '批次刪除', message: `確定要刪除勾選的 ${ids.size} 筆收支紀錄？` + (kept ? `\n另有 ${kept} 筆連動紀錄不會刪除。` : '') + '\n刪除後 10 秒內可以復原。', confirmText: '刪除', danger: true })) {
            withUndo(`已刪除 ${ids.size} 筆收支紀錄`, () => { expenses.value = expenses.value.filter(e => !ids.has(e.id)); });
            selectedExpenseIds.value = [];
            pushToCloud();
            nextTick(() => renderCharts());
        }
    };
    const newExpenseId = (extraTaken = []) => {
        const taken = new Set(expenses.value.map(e => String(e.id)));
        extraTaken.forEach(x => taken.add(String(x)));
        return makeId(taken, getDeviceTag());
    };
    const openBatchDateModal = (type) => {
        batchDateType.value = type;
        showBatchDateModal.value = true;
    };
    const applyBatchDate = () => {
        captureUndo();
        const undoN = selectedExpenseIds.value.length;
        expenses.value.forEach(e => {
            if (selectedExpenseIds.value.includes(e.id)) {
                if (batchDateType.value === 'payment') e.paymentDate = targetBatchDate.value;
                else e.settlementDate = targetBatchDate.value;
            }
        });
        showBatchDateModal.value = false;
        selectedExpenseIds.value = [];
        pushToCloud();
        armUndo(`已更新 ${undoN} 筆的${batchDateType.value === 'payment' ? '付款日' : '結算日'}`);
    };
    const changeMonth = (delta) => {
        let m = selectedMonth.value + delta;
        let y = selectedYear.value;
        if (m > 12) { m = 1; y += 1; }
        else if (m < 1) { m = 12; y -= 1; }
        selectedYear.value = y;
        selectedMonth.value = m;
        nextTick(() => renderCharts());
    };

    return {
        selectedExpenseStats,
        loadMoreExpenses, onExpenseScroll, dateFilterActive, yearsOf, expenseYearOptions, filteredExpenses,
        displayedExpenses, hiddenExpenseSel, expenseFilterActive, resetFilters, monthSelectOptions, typeSelectOptions, expenseYearSelectOptions,
        isAllExpensesSelected, toggleSelectAllExpenses, openBatchCopyModal, applyBatchCopy, openExpenseModal, saveExpenseSubmit,
        confirmDeleteExpense, expenseDeleteNeedsConfirm, expenseLink, deleteEditingExpense, confirmBatchDeleteExpenses, newExpenseId, openBatchDateModal, applyBatchDate, changeMonth
    };
};
