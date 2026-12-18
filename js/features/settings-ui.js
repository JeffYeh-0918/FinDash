// FinDash 功能模組：設定視窗：類別與項目、付款與帳單、初始化
// 由 index.html 的 setup() 原文搬出；ctx 是共用環境（其他模組提供的成員）。
import { categoryKindOf, isFundingEvent, findCategoryMismatches, suggestCategoryFor, resolveMismatchFix } from '../logic/ledger.js';
import { findPaymentMismatches, suggestPaymentFor, resolvePaymentFix, checkRecord, findSavingIncome, savingIncomeNote } from '../logic/datacheck.js';
import { GUIDE_KEY, GUIDE_LEGACY_KEY, GUIDE_STEPS, SPOT_DELAY_MS, SPLASH_MS, SPOT_AFTER_SPLASH_MS, defaultGuide, summarizeGuide, shouldShowGuide, markSeen, markSkipped, spotCandidates, spotCopy, spotCardPlace } from '../logic/guide.js';
import { canChangeKind, recordItemChoices, rolesOf, ROLE_KEYS, ROLE_LABELS, ROLE_EFFECTS, validateRoleAssignment, recordsToConvert, rebindRole, dividendInNonCons } from '../logic/roles.js';

const { ref, computed, nextTick, watch } = Vue;

export const useSettingsUi = (ctx) => {
    // 取用前面模組已建立的成員
    const {
        appSettings, categoriesList, itemsList, expenses, expenseForm, captureUndo,
        pushToCloud, armUndo, renderCharts, showCardSettingsModal, resetAllData, paymentMethodsList,
        stockTrades, isSyncing, activeTab, guide
    } = ctx;

    // 取用「較晚建立」的模組成員：用到的當下才去 ctx 找
    const askConfirm = (...args) => ctx.askConfirm(...args);
    const showToast = (...args) => ctx.showToast(...args);

    // ---------- V27.7：股票連動設定（程式內稱 systemRoles；哪個項目＝ETF 買進／賣出／股息；哪個類別＝記股票用）----------
    const ROLE_HINTS = {
        stockCategory: '投資儲蓄相關的項目放在這個類別底下。只能選屬性為「儲蓄投資」的類別。',
        etfBuy: '買進時新增支出的項目。',
        etfSell: '賣出時新增收入的項目；賣出所得不算收入，算「投資淨投入」的減項。',
        dividend: '股息收入使用該項目，明細內容填股票代碼；請放在收入類別，金額才會算進月收支表的「收入」。'
    };
    const systemRoleRows = computed(() => {
        const st = appSettings.value, r = rolesOf(st);
        return ROLE_KEYS.map(k => {
            // 類別：所有類別；買進／賣出項目：只列「股票收支的類別」允許的項目（自動新增的收支會放在那個類別）；股息項目：該類別的項目排在前面，其餘項目也可選（股息是用項目名稱計算，不限類別）
            const base = k === 'stockCategory' ? catMapKeys.value.filter(c => (st.nonConsumptionCategories || []).includes(c)) : (!r.stockCategory ? allKnownItems.value : (k === 'dividend' ? Array.from(new Set([...allowedItems(r.stockCategory), ...allKnownItems.value])) : allowedItems(r.stockCategory)));
            const cur = r[k];
            return {
                key: k, label: ROLE_LABELS[k], hint: ROLE_HINTS[k], effect: ROLE_EFFECTS[k], value: cur,
                options: cur && !base.includes(cur) ? [...base, cur] : base,
                count: cur ? expenses.value.filter(e => (k === 'stockCategory' ? e.category : e.item) === cur).length : 0,
                warn: k === 'stockCategory' && cur && !(st.nonConsumptionCategories || []).includes(cur) ? `「${cur}」的屬性不是「儲蓄投資」，月收支表會把這個類別底下的其他項目當成一般消費。請到「項目對照」把它的屬性改成「儲蓄投資」，或改選其他類別。` : k === 'dividend' && dividendInNonCons(st).length ? `「${cur}」目前放在「儲蓄投資」類別「${dividendInNonCons(st).join('、')}」底下，這個類別的收入不會計入月收支表的收入。請到「項目對照」把它移到收入類別（例如「變動收入」）。` : ''
            };
        });
    });
    const systemRolesMissing = computed(() => systemRoleRows.value.filter(r => !r.value));
    // 重新指定用途：先檢查、再確認；原名稱有紀錄時，另外問要不要一併改成新名稱
    const changeSystemRole = async (key, ev) => {
        const sel = ev && ev.target, st = appSettings.value, old = rolesOf(st)[key], newVal = sel ? sel.value : '';
        const revert = () => { if (sel) sel.value = old; };
        if (newVal === old) return;
        const check = validateRoleAssignment(rolesOf(st), key, newVal, st);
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
    const setCategoryKind = async (cat, kind, ev) => {
        const st = appSettings.value;
        const chk = canChangeKind(st, cat, kind);
        if (!chk.ok) { if (ev && ev.target) ev.target.value = categoryKind(cat); await askConfirm({ title: '不能這樣改', message: chk.error, confirmText: '知道了', hideCancel: true }); return; }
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
    // 付款方式的類型（一般／信用卡／預付類）三選一。切走信用卡時先記住結帳日與截止日，視窗關閉前切回來會帶回
    const cardMemo = new Map();
    const payTypeOf = (name) => appSettings.value.creditCards.some(c => c.name === name) ? 'card'
        : appSettings.value.prepaidMethods.includes(name) ? 'prepaid' : 'normal';
    const setPayType = (name, type) => {
        const cards = appSettings.value.creditCards, prepaid = appSettings.value.prepaidMethods;
        const i = cards.findIndex(c => c.name === name);
        if (type !== 'card' && i >= 0) { cardMemo.set(name, { ...cards[i] }); cards.splice(i, 1); }
        if (type === 'card' && i < 0) cards.push(cardMemo.get(name) || { name, closingDay: 1 });
        const j = prepaid.indexOf(name);
        if (type === 'prepaid' && j < 0) prepaid.push(name);
        if (type !== 'prepaid' && j >= 0) prepaid.splice(j, 1);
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
    const openCat = ref(''), openFix = ref(''), openPay = ref('');   // 精簡列表：一次只展開一個
    // 設定視窗（類別與項目、付款與帳單）一打開就存快照；視窗內的變更要按「完成」才算數（邏輯在 modals.js）
    watch([showCategoryMapModal, showCardSettingsModal], () => { if ((showCategoryMapModal.value || showCardSettingsModal.value) && ctx.startSettingsSession) ctx.startSettingsSession(); });
    const catMapKeys = computed(() => Object.keys(appSettings.value.categoryItems));
    const allowedItems = (cat) => { const m = appSettings.value.categoryItems[cat]; return (m === undefined || m === '*') ? itemsList.value : m; };
    const formCategories = computed(() => {
        const keys = catMapKeys.value, cur = expenseForm.value && expenseForm.value.category;
        return cur && !keys.includes(cur) ? [...keys, cur] : keys;     // 編輯舊紀錄時，保留它原本的（不在表內的）類別
    });
    // 記收支的項目選單：不列出股票買賣項目（編輯舊紀錄時保留它原本的項目）
    const recordItems = (cat, cur = '') => recordItemChoices(allowedItems(cat), appSettings.value, cur);
    const formItems = computed(() => {
        const cur = expenseForm.value.item, list = recordItems(expenseForm.value.category, cur);
        return { list, legacy: cur && !list.includes(cur) ? cur : '' };
    });
    const onCategoryChange = (ev) => {
        const list = recordItems(ev.target.value, expenseForm.value.item);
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
    // ---------- V27.7：資料檢查——付款方式對不上（紀錄用的付款方式已被刪除）＋儲存明細時的單筆提醒 ----------
    const hiddenSet = () => new Set(appSettings.value.hiddenOptions || []);
    const payMismatchGroups = computed(() => findPaymentMismatches(expenses.value, appSettings.value.hiddenOptions || []));
    const payMismatchTotal = computed(() => payMismatchGroups.value.reduce((a, g) => a + g.count, 0));
    const payFixOptions = (g) => { const h = hiddenSet(); return paymentMethodsList.value.filter(p => p !== g.payment && !h.has(p)); };
    const payFixTarget = ref({});
    const getPayFix = (g) => payFixTarget.value[g.key] !== undefined ? payFixTarget.value[g.key] : suggestPaymentFor(g.payment, payFixOptions(g));
    const setPayFix = (g, v) => { payFixTarget.value[g.key] = v; };
    const canApplyPayFix = (g) => resolvePaymentFix(g, payFixOptions(g), getPayFix(g)).valid;
    const applyPayFix = (g) => {
        const r = resolvePaymentFix(g, payFixOptions(g), getPayFix(g));
        if (!r.valid) return;
        const ids = new Set(g.ids.map(String));
        captureUndo();
        expenses.value.forEach(e => { if (ids.has(String(e.id))) e.paymentMethod = r.payment; });
        pushToCloud();
        armUndo(`已將 ${g.count} 筆付款方式「${g.payment}」改成「${r.payment}」`);
        nextTick(() => renderCharts());
    };
    // 記收支視窗：這一筆的類別／項目／付款方式有問題就提醒（仍可儲存）
    const formCheck = computed(() => expenseForm.value ? checkRecord(expenseForm.value, { categoryItems: appSettings.value.categoryItems, hidden: appSettings.value.hiddenOptions || [], settings: appSettings.value }) : []);
    // 提醒框的文字壓成單行短句（原句仍用在匯入預覽等處）
    const formCheckShort = computed(() => formCheck.value.map(w => w === savingIncomeNote() ? '股息、利息請記在一般消費類別' : w.replace(/已被刪除$/, '已刪除')));
    // 記收支：付款方式是預付類時，金額欄改成「已付金額」（兩欄的值各自保留，儲存時再整理）
    const expensePrepaid = computed(() => !!expenseForm.value && ((appSettings.value && appSettings.value.prepaidMethods) || []).includes(expenseForm.value.paymentMethod));
    const formCheckOnlyNote = computed(() => formCheck.value.length > 0 && formCheck.value.every(w => w === savingIncomeNote()));
    // ===== 新手導覽（闖關路徑圖）：邏輯在 logic/guide.js，這裡接資料與畫面 =====
    // 第一次使用時整個畫面被導覽蓋住（要走完或按 ✕ 確認收起才能自由使用）；依序闖關，後面的關卡鎖住
    const guideSelected = ref('');
    const guideOpen = ref(false);     // 自願打開（已完成過、或老使用者從「新手導覽」入口進來）：可以直接關閉，不強制
    const guideEntered = ref(false);   // 新使用者已按了「新手導覽」入口（這之前只顯示聚光燈，不蓋導覽）
    const guideMin = ref(false);      // 第 5 關要到月收支表看：導覽先縮成一顆浮動按鈕，回來再展開
    const guideHeld = ref({});        // 剛開的畫面還沒關：先不顯示「通過」，回到路徑圖才播完成動畫
    const setGuide = (g) => { guide.value = g; try { localStorage.setItem(GUIDE_KEY, JSON.stringify(g)); } catch (e) { /* 無痕模式等：這次先不記 */ } };
    const guideFacts = computed(() => ({ hasExpense: expenses.value.length > 0, hasStock: stockTrades.value.length > 0 }));
    const guideHeldNow = computed(() => ({ pay: !!guideHeld.value.pay && showCardSettingsModal.value, cat: !!guideHeld.value.cat && showCategoryMapModal.value, report: !!guideHeld.value.report && guideMin.value }));
    const guideSummary = computed(() => summarizeGuide(guideFacts.value, guide.value, guideHeldNow.value));
    const guideCurrent = computed(() => { const s = guideSummary.value; const pick = s.steps.find(x => x.id === guideSelected.value); return (pick && !pick.locked && pick) || s.steps.find(x => x.id === s.firstTodoId) || s.steps[s.steps.length - 1]; });
    // 新使用者（空資料、沒完成過導覽）：一進來就強制帶去新手導覽，沒有 ✕，要走完（通過或略過）五關、按「完成導覽」才能自由使用
    const guideForced = computed(() => shouldShowGuide({ g: guide.value, syncing: isSyncing.value || !(ctx.gateReady ? ctx.gateReady.value : true), isEmpty: !expenses.value.length && !stockTrades.value.length }));
    const showGuide = guideForced;
    const guideVoluntary = computed(() => guideOpen.value && !guideForced.value);   // 自願模式：✕ 與關閉都不用確認
    // 強制模式：要先按過入口（或之前已開始過）才蓋上導覽；之前只有聚光燈
    const guideShown = computed(() => (guideForced.value && (guide.value.started || guideEntered.value)) || guideOpen.value);
    const showGuideOverlay = computed(() => guideShown.value && !guideMin.value);
    const showGuidePill = computed(() => guideShown.value && guideMin.value);
    // 「開始過」要記下來，不然記了第一筆（資料不再是空的）導覽就消失。只在使用者操作導覽，或空資料變成有資料（且不是同步拉回來的）時才記，
    // 避免老使用者在新裝置上、雲端資料還沒拉回來前就被當成新使用者
    const startGuide = () => { if (!guide.value.started && !guideVoluntary.value) setGuide({ ...guide.value, started: true }); };
    watch(() => expenses.value.length + stockTrades.value.length, (n, o) => { if (o === 0 && n > 0 && !isSyncing.value && !guide.value.closed && guideEntered.value) startGuide(); }, { flush: 'sync' });
    // 五關都處理完、沒有特別選哪一關時，下面的說明卡換成「終點」那一張
    const guideAtEnd = computed(() => guideSummary.value.allResolved && !guideSelected.value);
    const selectGuideEnd = () => { if (guideSummary.value.allResolved) guideSelected.value = ''; };
    const selectGuideStep = (id) => { const s = guideSummary.value.steps.find(x => x.id === id); if (!s || s.locked) return; guideSelected.value = id; startGuide(); };
    const skipGuideStep = (id) => { const s = guideSummary.value.steps.find(x => x.id === id); if (!s || s.locked) return; startGuide(); setGuide(markSkipped(guide.value, id)); guideSelected.value = ''; };
    const runGuideStep = (id) => {
        const s = guideSummary.value.steps.find(x => x.id === id);
        if (!s || s.locked) return;
        startGuide();
        if (id === 'pay' || id === 'cat' || id === 'report') {
            const fresh = !(guide.value.seen && guide.value.seen[id]);          // 第一次看才要等回來再播完成動畫；再看一次不會重播
            guideHeld.value = { ...guideHeld.value, [id]: fresh };
            setGuide(markSeen(guide.value, id));
        }
        if (id === 'first') ctx.openExpenseModal();
        else if (id === 'pay') openPaymentSettings();
        else if (id === 'cat') openCategorySettings('map');
        else if (id === 'stock') ctx.openStockModal();
        else if (id === 'report') { guideMin.value = true; activeTab.value = 'monthly'; }
    };
    const returnToGuide = () => { guideMin.value = false; activeTab.value = 'expenses'; };
    // 第 5 關只能在月收支表看；導覽縮小時側欄、頂端、底部導覽都不能點，萬一還是離開了這一頁（例如點了月份列），就自動回到導覽
    watch(activeTab, (v) => { if (guideMin.value && v !== 'monthly') returnToGuide(); });
    // 自願模式的 ✕／「關閉導覽」：直接關，不需要確認（進度保留）
    const closeGuideOverlay = () => { guideOpen.value = false; guideMin.value = false; };
    // 強制模式的「完成導覽，開始記帳」：用對話的口氣確認一次（兩段話中間空一行、每行 ≤ 16 字，窄螢幕也不會斷在奇怪的地方）；確認後導覽就完成
    const finishGuide = async () => {
        if (guideVoluntary.value) { closeGuideOverlay(); return; }
        const ok = await askConfirm({ title: '都準備好了嗎？', message: '這些功能都了解了嗎？\n了解的話，我們就開始紀錄吧！\n\n想再看一次的話，\n到工具選單點「新手導覽」就好。', confirmText: '開始紀錄', cancelText: '再看看' });
        if (ok) { guideOpen.value = false; guideMin.value = false; setGuide({ ...guide.value, closed: true, finished: true }); }
    };
    // 「新手導覽」入口（側欄頁籤／工具選單）：一直都在，位置不因是不是第一次而改變
    const openGuide = () => { guideSelected.value = ''; guideMin.value = false; guideEntered.value = true; guideOpen.value = true; if (guideForced.value) startGuide(); };
    // 全部初始化時由 sync-ui 呼叫：導覽回到全新狀態
    const markGuideDone = () => { endSpot(); guideEntered.value = false; guideOpen.value = false; guideMin.value = false; setGuide({ ...guide.value, started: true, closed: true, finished: true }); };   // 雲端說導覽已完成（別台做過）
    const resetGuide = () => { endSpot(); guideEntered.value = false; guide.value = defaultGuide(); guideSelected.value = ''; guideOpen.value = false; guideMin.value = false; guideHeld.value = {}; try { localStorage.removeItem(GUIDE_KEY); localStorage.removeItem(GUIDE_LEGACY_KEY); } catch (e) { /* 忽略 */ } };
    // ===== stage4h：聚光燈 =====
    // 新使用者：載入完成後先顯示原本的頁面，約 2.5 秒後暗下來，只留「新手導覽」入口可以點（旁邊脈動圓點）；點了入口才開導覽。
    // 入口在選單裡（手機、窄側欄）時，先指「工具與設定」，打開後再指入口。「我已有資料，略過」＝導覽設為完成，接著指「匯入說明」→「匯入檔案」（不強制）。
    // 匯入階段：框框固定在入口原本的位置不動，改成清單像轉盤一樣捲動，把目標捲進框框裡（清單底部暫時加一段空白，不然短清單捲不到那麼上面）。
    const guideSpot = ref(null);          // { id, rect, card, copy, busy } ；ring 的位置不放在這裡（每一格動畫直接寫到元素上，比較順）
    const spotMode = ref('');             // '' | 'new' | 'import'
    const spotImportStep = ref('help');   // 'help' → 'file'
    let spotTimer = 0, spotRaf = 0, spotScrollAt = 0, spotScrollKey = '', spotLast = '', spotT = 0, spotDt = 16, spotRing = null, spotAnchor = null, spotPadBox = null, spotStuck = 0, spotOpenAt = 0, spotBusyAt = 0, spotHold = null;
    const spotWaiting = computed(() => guideForced.value && !guide.value.started && !guideEntered.value && !guideOpen.value);
    const spotShown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };   // 只看「有沒有顯示」（display:none 的寬高是 0）。不能要求在畫面內：選單裡捲動區下方的項目本來就在畫面外，要靠捲動帶進來
    const spotFind = (id) => Array.from(document.querySelectorAll('[data-guide-target="' + id + '"]')).find(spotShown) || null;
    const spotPad = (r) => ({ x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 });
    const spotUnpad = () => { if (spotPadBox) { spotPadBox.style.paddingBottom = spotPadBox.dataset.fdPad || ''; delete spotPadBox.dataset.fdPad; spotPadBox = null; } };
    // 清單捲動：每一格往目標靠近一點（不用瀏覽器的 smooth 捲動——它要等動畫結束才知道位置，容易差一截再等一秒補正）
    const spotNudge = (box, delta) => {
        const before = box.scrollTop;
        const k = 1 - Math.exp(-spotDt / 110);
        let step = delta * k;
        if (Math.abs(step) < 1) step = delta > 0 ? 1 : -1;
        if (Math.abs(step) > Math.abs(delta)) step = delta;
        box.scrollTop = before + step;
        return box.scrollTop !== before;   // false＝已經捲到盡頭，不會再動
    };
    const spotTarget = () => {
        if (!spotMode.value || showGuideOverlay.value) return null;
        // 匯入階段打開「匯入說明」視窗：遮罩與框框沉到視窗下面繼續維持（不關掉、不擋視窗），選單也留著；視窗一關就回到「匯入說明」的狀態，再把清單捲一格到「匯入檔案」
        if (document.querySelector('[data-modal], [data-dialog]')) return spotMode.value === 'import' && spotHold ? { ...spotHold, busy: false, under: true } : null;
        const cands = spotCandidates(spotMode.value, spotImportStep.value);
        for (const id of cands) {
            // 匯入階段目標收在選單裡、但選單關著（手機點了項目後選單會自動收起）：直接幫忙打開，框框不要被拉回「工具與設定」
            if (id === 'tools' && spotMode.value === 'import' && spotFind('tools')) {
                if (ctx.activeDropdown && ctx.activeDropdown.value !== 'tools' && Date.now() - spotOpenAt > 700) { spotOpenAt = Date.now(); ctx.activeDropdown.value = 'tools'; }
                if (spotAnchor) return { id: cands[0], rect: spotAnchor, busy: true, card: spotCardPlace(spotAnchor, window.innerWidth, window.innerHeight), copy: spotCopy(cands[0], 'import') };
            }
            const el = spotFind(id);
            if (!el) continue;
            const r = el.getBoundingClientRect(), box = el.closest('.fd-pop-body, .fd-side-scroll');
            let hole = spotPad(r), busy = false;
            if (box && spotMode.value === 'import' && id !== 'tools') {
                const b = box.getBoundingClientRect();
                if (!spotAnchor) { const en = spotFind('entry'), er = en && en.getBoundingClientRect(); spotAnchor = er && er.top >= b.top && er.bottom <= b.bottom ? spotPad(er) : hole; }
                if (spotPadBox !== box) { spotUnpad(); spotPadBox = box; box.dataset.fdPad = box.style.paddingBottom || ''; box.style.paddingBottom = box.clientHeight + 'px'; }
                const delta = hole.y - spotAnchor.y;
                if (Math.abs(delta) > 1.5) {
                    if (spotNudge(box, delta)) { busy = true; spotStuck = 0; } else if (++spotStuck < 10) busy = true;   // 捲到盡頭還差一點就放棄，不卡住
                } else spotStuck = 0;
                hole = spotAnchor;
            } else if (box) {
                const b = box.getBoundingClientRect();
                if (r.top < b.top + 2 || r.bottom > b.bottom - 2) {   // 選單裡看不到這一項：往中間捲，到位前整個擋住
                    if (spotNudge(box, (r.top + r.height / 2) - (b.top + b.height / 2))) { busy = true; spotStuck = 0; } else if (++spotStuck < 10) busy = true;
                } else spotStuck = 0;
            }
            return { id, rect: hole, busy, card: spotCardPlace(hole, window.innerWidth, window.innerHeight), copy: spotCopy(id, spotMode.value) };
        }
        return null;
    };
    const spotLoop = (now) => {
        const dt = Math.min(64, now - (spotT || now)); spotT = now; spotDt = Math.max(8, dt);
        const tgt = spotTarget();
        // 保險：擋住畫面超過 4 秒（目標找不到、捲不動等）就放開聚光燈，不讓使用者被卡死
        if (tgt && tgt.busy) { if (!spotBusyAt) spotBusyAt = Date.now(); else if (Date.now() - spotBusyAt > 4000) { spotBusyAt = 0; endSpot(); return; } } else spotBusyAt = 0;
        const key = JSON.stringify(tgt);
        if (key !== spotLast) { spotLast = key; guideSpot.value = tgt; }
        if (tgt && !tgt.under) spotHold = tgt;
        if (!tgt) { if (spotMode.value !== 'import') spotRing = null; }   // 匯入階段打開「匯入說明」視窗時目標暫時不見：框框位置留著，回來時是清單捲動，不是重新聚焦
        else if (!tgt.under) {
            const vw = window.innerWidth, vh = window.innerHeight;
            if (!spotRing) spotRing = { x: -60, y: -60, w: vw + 120, h: vh + 120 };   // 剛出現：從全螢幕（還沒變暗）慢慢收攏到目標
            const k = 1 - Math.exp(-dt / 150), g = tgt.rect;
            ['x', 'y', 'w', 'h'].forEach(f => { const d = g[f] - spotRing[f]; spotRing[f] = Math.abs(d) < 0.3 ? g[f] : spotRing[f] + d * k; });
            const ringEl = document.querySelector('.fd-spot-ring');
            if (ringEl) { ringEl.style.left = spotRing.x + 'px'; ringEl.style.top = spotRing.y + 'px'; ringEl.style.width = spotRing.w + 'px'; ringEl.style.height = spotRing.h + 'px'; }
        }
        spotRaf = requestAnimationFrame(spotLoop);
    };
    const onSpotClick = (e) => {
        if (spotMode.value !== 'import') return;
        const want = spotImportStep.value === 'help' ? 'import-help' : 'import-file';
        if (!(e.target && e.target.closest && e.target.closest('[data-guide-target="' + want + '"]'))) return;
        if (want === 'import-help') spotImportStep.value = 'file'; else endSpot();
    };
    // 聚光燈顯示時鎖住捲動與鍵盤操作（滾輪、觸控、方向鍵、Tab 到背景按 Enter），洞裡的目標與說明卡除外
    const spotBlockScroll = (e) => { if (guideSpot.value && !guideSpot.value.under && e.cancelable) e.preventDefault(); };
    const onSpotKey = (e) => {
        if (!guideSpot.value || guideSpot.value.under) return;
        const inside = e.target.closest && e.target.closest('[data-guide-target], .fd-spot');
        if ([' ', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key) && !inside) { e.preventDefault(); return; }
        if (e.key === 'Enter' && !inside) { e.preventDefault(); e.stopPropagation(); }
    };
    watch(() => !!guideSpot.value && !guideSpot.value.under, (on) => { document.documentElement.classList.toggle('fd-spot-lock', on); });
    function endSpot(keepVisual) {
        document.removeEventListener('wheel', spotBlockScroll, true); document.removeEventListener('touchmove', spotBlockScroll, true); document.removeEventListener('keydown', onSpotKey, true);
        document.removeEventListener('click', onSpotClick, true);
        spotMode.value = ''; spotAnchor = null; spotT = 0; spotHold = null; spotUnpad();
        if (!keepVisual) { spotLast = ''; guideSpot.value = null; spotRing = null; }
        if (spotRaf) { cancelAnimationFrame(spotRaf); spotRaf = 0; }
    }
    const startSpot = (mode, keep) => {
        endSpot(!!keep);   // 從「新使用者」接到「匯入」時畫面不閃：框框元素保留
        spotMode.value = mode; spotImportStep.value = 'help';
        if (mode === 'new' && !keep) spotToTop();   // 先回到最上面（頁面與側欄／主內容的捲動區），聚光燈才不會跑版
        if (keep) { spotAnchor = keep.anchor; spotRing = keep.ring; }
        document.addEventListener('click', onSpotClick, true);
        document.addEventListener('wheel', spotBlockScroll, { capture: true, passive: false }); document.addEventListener('touchmove', spotBlockScroll, { capture: true, passive: false }); document.addEventListener('keydown', onSpotKey, true);
        spotRaf = requestAnimationFrame(spotLoop);
    };
    // 開場動畫：每次開啟系統都先播一小段品牌開場（淡出後才是畫面）；新使用者（含初始化之後）在開場結束後停一下才出現聚光燈。
    // 系統設為「減少動態效果」時不播開場。
    const stillMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const showSplash = ref(!stillMotion);
    let launchSplash = showSplash.value;   // true＝開啟系統時的那一次開場還沒播完
    let splashTimer = 0;
    const spotToTop = () => {   // 初始化後頁面可能停在下方：先回到最上面
        try { window.scrollTo(0, 0); } catch (e) { /* 忽略 */ }
        [].forEach.call(document.querySelectorAll('.fd-side-scroll, .fd-main'), (n) => { n.scrollTop = 0; });
    };
    watch(spotWaiting, (v) => {
        clearTimeout(spotTimer);
        if (v) {
            if (stillMotion) spotTimer = setTimeout(() => { if (spotWaiting.value) startSpot('new'); }, SPOT_DELAY_MS);
            else {
                spotToTop();
                if (ctx.gateEnabled && !launchSplash) {   // 登入閘門模式：開場已在登入前播過，不重播，閘門放行後直接接聚光燈
                    spotTimer = setTimeout(() => { if (spotWaiting.value) startSpot('new'); }, SPOT_AFTER_SPLASH_MS);
                    return;
                }
                if (!launchSplash) {   // 開啟之後才變成新使用者（例如初始化）：另外再播一次開場
                    clearTimeout(splashTimer);
                    showSplash.value = true;
                    splashTimer = setTimeout(() => { showSplash.value = false; }, SPLASH_MS);
                }
                spotTimer = setTimeout(() => { if (spotWaiting.value) startSpot('new'); }, SPLASH_MS + SPOT_AFTER_SPLASH_MS);
            }
        } else { if (!launchSplash) showSplash.value = false; if (spotMode.value === 'new') endSpot(); }
    }, { immediate: true });
    nextTick(() => { if (launchSplash) splashTimer = setTimeout(() => { launchSplash = false; showSplash.value = false; }, SPLASH_MS); });   // 畫面出現後才開始計時
    // 「我已有資料，略過」：導覽直接設為完成（五關都標成略過），接著指到匯入（框框不動，清單捲動）；匯入階段的「先不匯入」＝結束提示
    // 工具選單的點擊：匯入階段點了「匯入說明」，選單要留著（框框不動、清單位置不變），其他情況照舊「點選單裡任何地方就收起」
    const keepToolsOpen = () => spotMode.value === 'import' && spotImportStep.value === 'file';   // 「全頁點一下就收起選單」的監聽（index.html）也要看這個
    const popBodyClick = () => { if (keepToolsOpen()) return; ctx.closeAllDropdowns(); };
    const spotSkip = () => {
        if (spotMode.value !== 'new') { endSpot(); return; }
        const g = GUIDE_STEPS.reduce((acc, s) => markSkipped(acc, s.id), { ...guide.value, started: true });
        setGuide({ ...g, started: true, closed: true, finished: true });
        guideOpen.value = false; guideMin.value = false;
        const cur = guideSpot.value;
        startSpot('import', cur && cur.id === 'entry' && spotRing ? { anchor: { ...cur.rect }, ring: { ...spotRing } } : null);   // 選單開著就留著，框框留在入口原位
    };
    // 既有紀錄裡「收入記在儲蓄投資類別」的筆數與金額（只提醒、不改資料）
    const savingIncomeInfo = computed(() => findSavingIncome(expenses.value, appSettings.value));
    // 類別屬性的「代墊」放在進階：有類別設成代墊就一律顯示，否則要打開「進階屬性」才出現
    const kindAdvanced = ref(false);
    const showPassKind = computed(() => kindAdvanced.value || (appSettings.value.passThroughCategories || []).length > 0);
    // ---------- 設定視窗（分頁）與清空重來 ----------
    const catTab = ref('map');
    // 類別與項目：'map' 類別涵蓋的項目｜'options' 選項增刪
    const payTab = ref('methods');
    // 付款與帳單：'methods' 付款方式｜'rules' 儲值事件與消費定義
    const openCategorySettings = (tab = 'map') => { catTab.value = tab; showCategoryMapModal.value = true; };
    const openPaymentSettings = (tab = 'methods') => { cardMemo.clear(); payTab.value = tab; showCardSettingsModal.value = true; };
    const showResetModal = ref(false);
    const resetConfirmText = ref('');
    // 初始化：'data' 只清除資料｜'settings' 只還原設定｜'all' 全部初始化；要輸入對應的確認字
    const resetMode = ref('');
    const RESET_WORDS = { data: '清空', settings: '還原', all: '初始化' };
    const resetWord = computed(() => RESET_WORDS[resetMode.value] || '');
    const openResetModal = () => { resetConfirmText.value = ''; resetMode.value = ''; showResetModal.value = true; };
    const RESET_LABELS = { data: '確定清除資料', settings: '確定還原設定', all: '確定初始化' };
    const resetActionLabel = computed(() => RESET_LABELS[resetMode.value] || '確定初始化');
    const confirmResetAll = () => {
        if (!resetMode.value || resetConfirmText.value.trim() !== resetWord.value) return;
        const mode = resetMode.value;
        showResetModal.value = false;
        resetAllData(mode);
    };

    return {
        systemRoleRows, systemRolesMissing, changeSystemRole, savingIncomeInfo, formCheckOnlyNote, formCheckShort, expensePrepaid, kindAdvanced, showPassKind, showGuide, showGuideOverlay, showGuidePill, guideSpot, spotSkip, popBodyClick, keepToolsOpen, openCat, openFix, openPay, guideVoluntary, guideAtEnd, selectGuideEnd, returnToGuide, guideSummary, guideCurrent, selectGuideStep, skipGuideStep, runGuideStep, closeGuideOverlay, finishGuide, openGuide, resetGuide, markGuideDone,
        showFlowSettingsModal, categoryKind, setCategoryKind, colorPanelCat, toggleColorPanel, setCategoryColor,
        toggleFlowList, payTypeOf, setPayType, addFundingRule, removeFundingRule, fundingMatchCount, prepaidUseCount, itemGroups,
        payMismatchGroups, payMismatchTotal, payFixOptions, getPayFix, setPayFix, canApplyPayFix, applyPayFix, formCheck,
        showCategoryMapModal, catMapKeys, allowedItems, recordItems, formCategories, formItems, onCategoryChange,
        isAllItems, toggleAllItems, catHasItem, toggleCatItem, allKnownItems, mismatchGroups,
        mismatchTotal, fixTarget, getFixTarget, applyMismatchFix, fixItemTarget, getFixItemTarget, fixItemOptions, fixCategoryOptions, fixCategoryPlaceholder, fixItemPlaceholder, fixProblem, onFixCategory, canApplyFix, fixHint, catTab, payTab,
        openCategorySettings, openPaymentSettings, showResetModal, resetConfirmText, resetMode, resetWord, openResetModal, confirmResetAll, resetActionLabel, showSplash
    };
};
