// FinDash 功能模組：設定視窗：類別與項目、付款與帳單、清空重來
// 由 index.html 的 setup() 原文搬出；ctx 是共用環境（其他模組提供的成員）。
import { categoryKindOf, isFundingEvent, findCategoryMismatches, suggestCategoryFor, resolveMismatchFix } from '../logic/ledger.js';
import { rolesOf, ROLE_KEYS, ROLE_LABELS, ROLE_EFFECTS, validateRoleAssignment, recordsToConvert, rebindRole, dividendInNonCons } from '../logic/roles.js';

const { ref, computed, nextTick } = Vue;

export const useSettingsUi = (ctx) => {
    // 取用前面模組已建立的成員
    const {
        appSettings, categoriesList, itemsList, expenses, expenseForm, captureUndo,
        pushToCloud, armUndo, renderCharts, showCardSettingsModal, resetAllData
    } = ctx;

    // 取用「較晚建立」的模組成員：用到的當下才去 ctx 找
    const askConfirm = (...args) => ctx.askConfirm(...args);
    const showToast = (...args) => ctx.showToast(...args);

    // ---------- V27.7：股票連動設定（程式內稱 systemRoles；哪個項目＝ETF 買進／賣出／股息；哪個類別＝記股票用）----------
    const ROLE_HINTS = {
        stockCategory: '投資儲蓄相關的項目放在這個類別底下。',
        etfBuy: '買進時新增支出的項目。',
        etfSell: '賣出時新增收入的項目；賣出所得不算收入，算「投資淨投入」的減項。',
        dividend: '股息收入使用該項目，明細內容填股票代碼；請放在收入類別，金額才會算進月收支表的「收入」。'
    };
    const systemRoleRows = computed(() => {
        const st = appSettings.value, r = rolesOf(st);
        return ROLE_KEYS.map(k => {
            // 類別：所有類別；買進／賣出項目：只列「股票收支的類別」允許的項目（自動新增的收支會放在那個類別）；股息項目：該類別的項目排在前面，其餘項目也可選（股息是用項目名稱計算，不限類別）
            const base = k === 'stockCategory' ? catMapKeys.value : (!r.stockCategory ? allKnownItems.value : (k === 'dividend' ? Array.from(new Set([...allowedItems(r.stockCategory), ...allKnownItems.value])) : allowedItems(r.stockCategory)));
            const cur = r[k];
            return {
                key: k, label: ROLE_LABELS[k], hint: ROLE_HINTS[k], effect: ROLE_EFFECTS[k], value: cur,
                options: cur && !base.includes(cur) ? [...base, cur] : base,
                count: cur ? expenses.value.filter(e => (k === 'stockCategory' ? e.category : e.item) === cur).length : 0,
                warn: k === 'dividend' && dividendInNonCons(st).length ? `「${cur}」目前放在「儲蓄投資」類別「${dividendInNonCons(st).join('、')}」底下，這個類別的收入不會計入月收支表的收入。請到「類別涵蓋的項目」把它移到收入類別（例如「變動收入」）。` : ''
            };
        });
    });
    const systemRolesMissing = computed(() => systemRoleRows.value.filter(r => !r.value));
    // 重新指定用途：先檢查、再確認；原名稱有紀錄時，另外問要不要一併改成新名稱
    const changeSystemRole = async (key, ev) => {
        const sel = ev && ev.target, st = appSettings.value, old = rolesOf(st)[key], newVal = sel ? sel.value : '';
        const revert = () => { if (sel) sel.value = old; };
        if (newVal === old) return;
        const check = validateRoleAssignment(rolesOf(st), key, newVal);
        if (!check.ok) { revert(); await askConfirm({ title: '不能這樣指定', message: check.error, confirmText: '知道了', hideCancel: true }); return; }
        const label = ROLE_LABELS[key];
        const msg = newVal ? `要把「${label}」從「${old || '未指定'}」改成「${newVal}」嗎？` : `要取消「${label}」的指定嗎？\n取消後會影響：${ROLE_EFFECTS[key]}。`;
        if (!(await askConfirm({ title: '更換股票連動設定', message: msg, confirmText: '更換', danger: !newVal }))) { revert(); return; }
        const n = old && newVal ? recordsToConvert(expenses.value, st, key, old).length : 0;
        let convert = false;
        if (n > 0) convert = await askConfirm({ title: '歷史紀錄要一併更新嗎？', message: `原名稱「${old}」有 ${n} 筆紀錄。\n\n・一併改成「${newVal}」：這 ${n} 筆會改名，繼續被系統計入。\n・保留原名稱：歷史紀錄不動，但不再被系統計入投資／股息。`, confirmText: '一併改成新名稱', cancelText: '保留原名稱' });
        const res = rebindRole(st, expenses.value, key, newVal, convert);
        if (!res.ok) { revert(); await askConfirm({ title: '不能這樣指定', message: res.error, confirmText: '知道了', hideCancel: true }); return; }
        if (res.converted) pushToCloud();   // 設定的變動由 appSettings 的監看自動同步；改到的收支紀錄要另外推
        nextTick(() => renderCharts());
        showToast(res.converted ? `已更換，並把 ${res.converted} 筆紀錄改成「${newVal}」` : '已更換設定');
    };

    // ---------- 預付與儲值設定 ----------
    const showFlowSettingsModal = ref(false);
    const categoryKind = (cat) => categoryKindOf(appSettings.value, cat);
    const setCategoryKind = (cat, kind) => {
        const st = appSettings.value;
        st.nonConsumptionCategories = st.nonConsumptionCategories.filter(c => c !== cat);
        st.passThroughCategories = (st.passThroughCategories || []).filter(c => c !== cat);
        if (kind === 'noncons') st.nonConsumptionCategories.push(cat);
        else if (kind === 'pass') st.passThroughCategories.push(cat);
    };
    const colorPanelCat = ref('');
    const toggleColorPanel = (cat) => { colorPanelCat.value = colorPanelCat.value === cat ? '' : cat; };
    const setCategoryColor = (cat, color) => {
        if (!/^#[0-9a-fA-F]{6}$/.test(color || '')) return;
        const st = appSettings.value;
        if (!st.categoryColors) st.categoryColors = {};
        st.categoryColors[cat] = color.toLowerCase();
    };
    const toggleFlowList = (key, value) => {
        const list = appSettings.value[key];
        const i = list.indexOf(value);
        if (i >= 0) list.splice(i, 1); else list.push(value);
    };
    const addFundingRule = () => appSettings.value.fundingRules.push({ category: categoriesList.value[0] || '', item: itemsList.value[0] || '' });
    const removeFundingRule = (i) => appSettings.value.fundingRules.splice(i, 1);
    const fundingMatchCount = computed(() => expenses.value.filter(e => e.type === '支出' && isFundingEvent(e, appSettings.value)).length);
    const prepaidUseCount = computed(() => expenses.value.filter(e => appSettings.value.prepaidMethods.includes(e.paymentMethod)).length);
    // ---------- 新增收支：依類別分組顯示項目，避免選錯 ----------
    const itemsByCategory = computed(() => {
        const m = {};
        expenses.value.forEach(e => { if (e.category && e.item) { const c = (m[e.category] = m[e.category] || {}); c[e.item] = (c[e.item] || 0) + 1; } });
        return m;
    });
    const itemGroups = (cat) => {
        const counts = itemsByCategory.value[cat] || {};
        const common = Object.keys(counts).sort((a, b) => counts[b] - counts[a]).filter(i => itemsList.value.includes(i));
        return { common, others: itemsList.value.filter(i => !common.includes(i)) };
    };
    // ---------- 類別與項目對照 ----------
    const showCategoryMapModal = ref(false);
    const catMapKeys = computed(() => Object.keys(appSettings.value.categoryItems));
    const allowedItems = (cat) => { const m = appSettings.value.categoryItems[cat]; return (m === undefined || m === '*') ? itemsList.value : m; };
    const formCategories = computed(() => {
        const keys = catMapKeys.value, cur = expenseForm.value && expenseForm.value.category;
        return cur && !keys.includes(cur) ? [...keys, cur] : keys;     // 編輯舊紀錄時，保留它原本的（不在表內的）類別
    });
    const formItems = computed(() => {
        const list = allowedItems(expenseForm.value.category), cur = expenseForm.value.item;
        return { list, legacy: cur && !list.includes(cur) ? cur : '' };
    });
    const onCategoryChange = (ev) => {
        const list = allowedItems(ev.target.value);
        if (list.length && !list.includes(expenseForm.value.item)) expenseForm.value.item = list[0];
    };
    const isAllItems = (cat) => appSettings.value.categoryItems[cat] === '*';
    const toggleAllItems = (cat) => {
        const m = appSettings.value.categoryItems;
        if (m[cat] === '*') m[cat] = Array.from(new Set(expenses.value.filter(e => e.category === cat && e.item).map(e => e.item)));
        else m[cat] = '*';
    };
    const catHasItem = (cat, it) => { const m = appSettings.value.categoryItems[cat]; return m === '*' || (Array.isArray(m) && m.includes(it)); };
    const toggleCatItem = (cat, it) => {
        const m = appSettings.value.categoryItems[cat];
        if (!Array.isArray(m)) return;
        const i = m.indexOf(it);
        if (i >= 0) m.splice(i, 1); else m.push(it);
    };
    const allKnownItems = computed(() => Array.from(new Set([...itemsList.value, ...Object.values(appSettings.value.categoryItems).filter(Array.isArray).flat()])));
    const mismatchGroups = computed(() => findCategoryMismatches(expenses.value, appSettings.value.categoryItems));
    const mismatchTotal = computed(() => mismatchGroups.value.reduce((a, g) => a + g.count, 0));
    const fixTarget = ref({});
    const getFixTarget = (g) => fixTarget.value[g.key] !== undefined ? fixTarget.value[g.key] : suggestCategoryFor(g.item, g.category, appSettings.value.categoryItems);
    // 對不上的紀錄：類別、項目一起選，一個「套用」按鈕（沒選的欄位維持原值）；改完必須符合對照表才能套用
    const fixItemTarget = ref({});
    const effectiveFixCategory = (g) => getFixTarget(g) || g.category;
    const getFixItemTarget = (g) => fixItemTarget.value[g.key] || '';
    const hiddenNames = () => new Set(appSettings.value.hiddenOptions || []);
    // 取代清單只列「現在還存在」的名稱：已刪除（隱藏）的不列；原本那個對不上的名稱也不列
    const fixCategoryOptions = (g) => catMapKeys.value.filter(c => c !== g.category && !hiddenNames().has(c));
    const fixItemOptions = (g) => { const h = hiddenNames(); return allowedItems(effectiveFixCategory(g)).filter(x => x !== g.item && !h.has(x)); };
    // 下拉的第一列：原值還對得上才寫「維持」；已不在對照表（例如被刪除）就請使用者重選，不再把舊名稱當成選項
    const fixCategoryPlaceholder = (g) => (g.category in appSettings.value.categoryItems) ? `（維持「${g.category}」）` : '（請選擇類別）';
    const fixItemPlaceholder = (g) => resolveMismatchFix(g, appSettings.value.categoryItems, getFixTarget(g), '').valid ? `（維持「${g.item}」）` : '（請選擇項目）';
    const fixProblem = (g) => (g.category in appSettings.value.categoryItems) ? `「${g.item}」不在「${g.category}」的項目內` : `類別「${g.category}」已不在對照表內`;
    const onFixCategory = (g, v) => { fixTarget.value[g.key] = v; delete fixItemTarget.value[g.key]; };   // 換類別後，項目的可選範圍跟著變，已選的項目清掉
    const fixResult = (g) => resolveMismatchFix(g, appSettings.value.categoryItems, getFixTarget(g), getFixItemTarget(g));
    const canApplyFix = (g) => { const r = fixResult(g); return r.valid && r.changed; };
    const fixHint = (g) => { const r = fixResult(g); return !r.changed ? '請選擇要改成的類別或項目' : (r.valid ? '' : `「${r.category} ／ ${r.item}」仍不在對照表內`); };
    const applyMismatchFix = (g) => {
        const r = fixResult(g);
        if (!r.valid || !r.changed) return;
        const ids = new Set(g.ids.map(String));
        captureUndo();
        expenses.value.forEach(e => { if (ids.has(String(e.id))) { e.category = r.category; e.item = r.item; } });
        pushToCloud();
        armUndo(`已將 ${g.count} 筆「${g.category} ／ ${g.item}」改成「${r.category} ／ ${r.item}」`);
        nextTick(() => renderCharts());
    };
    // ---------- 設定視窗（分頁）與清空重來 ----------
    const catTab = ref('map');
    // 類別與項目：'map' 類別涵蓋的項目｜'options' 選項增刪
    const payTab = ref('methods');
    // 付款與帳單：'methods' 付款方式｜'rules' 儲值事件與消費定義
    const openCategorySettings = (tab = 'map') => { catTab.value = tab; showCategoryMapModal.value = true; };
    const openPaymentSettings = (tab = 'methods') => { payTab.value = tab; showCardSettingsModal.value = true; };
    const showResetModal = ref(false);
    const resetConfirmText = ref('');
    const openResetModal = () => { resetConfirmText.value = ''; showResetModal.value = true; };
    const confirmResetAll = () => {
        if (resetConfirmText.value.trim() !== '清空') return;
        showResetModal.value = false;
        resetAllData();
    };

    return {
        systemRoleRows, systemRolesMissing, changeSystemRole,
        showFlowSettingsModal, categoryKind, setCategoryKind, colorPanelCat, toggleColorPanel, setCategoryColor,
        toggleFlowList, addFundingRule, removeFundingRule, fundingMatchCount, prepaidUseCount, itemGroups,
        showCategoryMapModal, catMapKeys, allowedItems, formCategories, formItems, onCategoryChange,
        isAllItems, toggleAllItems, catHasItem, toggleCatItem, allKnownItems, mismatchGroups,
        mismatchTotal, fixTarget, getFixTarget, applyMismatchFix, fixItemTarget, getFixItemTarget, fixItemOptions, fixCategoryOptions, fixCategoryPlaceholder, fixItemPlaceholder, fixProblem, onFixCategory, canApplyFix, fixHint, catTab, payTab,
        openCategorySettings, openPaymentSettings, showResetModal, resetConfirmText, openResetModal, confirmResetAll
    };
};
