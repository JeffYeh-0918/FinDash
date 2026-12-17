// FinDash 功能模組：雲端同步接線（狀態徽章、帳號視窗、初始化）
// 由 index.html 的 setup() 原文搬出；ctx 是共用環境（其他模組提供的成員）。
import { createApi } from '../data/api.js';
import { createRowSyncEngine } from '../data/rowsync.js';
import { getSharedBackend, currentBackendMode } from '../data/supabase-shared.js';
import { withOrders, applyOrderToList, applyOrdersToSettings } from '../logic/sortlist.js';
import { guideDoneAction } from '../logic/gate.js';
import { getDeviceTag } from '../logic/ids.js';
import { withDefaultSettings, neutralSettings, neutralCategories, neutralItems, NEUTRAL_PAYMENTS } from '../logic/ledger.js';

const { nextTick, ref, computed, watch } = Vue;

export const useSyncUi = (ctx) => {
    // 取用前面模組已建立的成員
    const {
        expenses, appSettings, stockTrades, isSyncing, askConfirm,
        blacklistedOptions, clearUndo, refreshDynamicOptions, notifySyncFailure, showToast, showApiConfigModal,
        STORAGE_KEY_EXPENSES, STORAGE_KEY_STOCKS, livePricesMap, STORAGE_KEY_PRICES
    } = ctx;

    // 取用「較晚建立」的模組成員（模組之間互相呼叫）：用到的當下才去 ctx 找
    const renderCharts = (...args) => ctx.renderCharts(...args);
    const fetchStockPrices = (...args) => ctx.fetchStockPrices(...args);

    // ================= 雲端同步 =================
    // 同步流程與狀態在 js/data/rowsync.js；這裡只負責接到畫面：狀態徽章、確認視窗、失敗提示、把雲端資料套用到畫面。
    // api（js/data/api.js）只剩 FinMind 收盤價備援還在用，其餘舊試算表程式留到清理階段刪。
    const api = createApi();
    // 後端：連線設定有效＝supabase（雲端資料庫）；沒有設定＝none（畫面顯示「尚未設定連線」）
    const backendMode = currentBackendMode(localStorage);
    const backendLabel = '雲端資料庫';
    ['findash_gas_api_url', 'findash_backend', 'findash_sb_url', 'findash_sb_key'].forEach((k) => { try { localStorage.removeItem(k); } catch (e) { /* 忽略 */ } });   // 7e：清掉舊的試算表網址、後端旗標與舊的連線設定
    const isOnlineNow = () => typeof navigator === 'undefined' || navigator.onLine !== false;
    // 新版雲端：設定要連同「類別／項目／付款方式的順序」一起上傳（資料庫的 jsonb 會打亂物件的鍵順序，順序改存成陣列）
    const getLocalData = () => ({
        expenses: expenses.value, stockTrades: stockTrades.value,
        // 導覽完成狀態（guideDone）跟著帳號存雲端：新裝置登入後不會把老使用者當新手
        settings: { ...withOrders(appSettings.value, { categories: ctx.categoriesList.value, items: ctx.itemsList.value, payments: ctx.paymentMethodsList.value }), guideDone: !!(ctx.guide && ctx.guide.value.closed) }
    });
    // 把雲端的設定套用到畫面（兩種後端共用）
    const applySettingsObj = (settings) => {
        appSettings.value = withDefaultSettings(settings);
        if (ctx.freshStart && ctx.freshStart.value) {   // 這台是全新的裝置：選單清單不要留中性預設的名稱，改由雲端設定與紀錄重建
            ctx.categoriesList.value = []; ctx.itemsList.value = []; ctx.paymentMethodsList.value = [];
            ctx.freshStart.value = false;
        }
        // 套回雲端的順序（沒有順序陣列的舊設定維持原樣）；清單裡有、順序陣列沒有的名稱接在後面，已刪除的由 refreshDynamicOptions 過濾
        applyOrdersToSettings(appSettings.value, settings);
        if (Array.isArray(settings.categoryOrder)) ctx.categoriesList.value = applyOrderToList(ctx.categoriesList.value, settings.categoryOrder);
        if (Array.isArray(settings.itemOrder)) ctx.itemsList.value = applyOrderToList(ctx.itemsList.value, settings.itemOrder);
        if (Array.isArray(settings.paymentOrder)) ctx.paymentMethodsList.value = applyOrderToList(ctx.paymentMethodsList.value, settings.paymentOrder);
        if (Array.isArray(settings.hiddenOptions)) blacklistedOptions.value = [...appSettings.value.hiddenOptions];   // 雲端為準
        else appSettings.value.hiddenOptions = [...blacklistedOptions.value];                                         // 雲端還沒有這項設定：沿用本機的
        // 導覽完成旗標：雲端說「已完成」→ 這台也算完成；雲端明確說「未完成」（例如別台做了全部初始化）→ 這台的導覽回到全新狀態；舊設定沒有這個欄位就不動
        if (ctx.guide) {
            const act = guideDoneAction({ cloud: settings.guideDone, localClosed: !!ctx.guide.value.closed });
            if (act === 'done' && ctx.markGuideDone) ctx.markGuideDone();
            else if (act === 'reset' && ctx.resetGuide) ctx.resetGuide();
        }
    };
    const deviceId = getDeviceTag();   // 7c-4：與新記錄 ID 的裝置標籤同一個（ids.js）
    const lastSyncError = ref('');   // 最近一次同步失敗的原因（登入閘門顯示用）
    const makeRowEngine = () => createRowSyncEngine({
        backend: getSharedBackend(localStorage),
        storage: localStorage,
        deviceId,
        isOnline: isOnlineNow,
        getData: getLocalData,
        hooks: {
            onState: (s) => { syncState.value = s; },
            onBusy: (b) => { isSyncing.value = b; },
            confirm: (kind, info) => {
                if (kind === 'first-upload') return askConfirm({ title: '把這台的資料上傳到雲端？', message: `雲端資料庫目前是空的，這台裝置有：支出 ${info.localE === undefined ? info.localCount : info.localE} 筆、股票 ${info.localT || 0} 筆。\n要全部上傳嗎？`, confirmText: '上傳', cancelText: '先不要' });
                if (kind === 'wipe') return askConfirm({ title: '要刪除雲端的全部紀錄嗎？', message: `這台目前沒有任何紀錄，但上次同步時有 ${info.count} 筆。\n\n如果是你剛剛刪除的，請按「刪除雲端全部」。\n如果是瀏覽器資料被清除，請按「取消」，會自動從雲端載入資料。`, confirmText: '刪除雲端全部', cancelText: '取消', danger: true });
                return Promise.resolve(false);
            },
            // 第一次同步、兩邊都有資料：一個視窗、三個明確的選項（取消＝什麼都不動）
            chooseFirst: (info) => ctx.askChoice({
                title: '兩邊都有資料，要怎麼處理？',
                message: `兩邊都有的 ${info.both} 筆，內容以雲端為準。`,
                table: info.e && info.t ? {
                    head: ['', '雲端', '這台', '只在雲端', '只在這台'],
                    rows: [
                        ['支出', info.e.cloud, info.e.local, info.e.cloudOnly, info.e.localOnly],
                        ['股票', info.t.cloud, info.t.local, info.t.cloudOnly, info.t.localOnly],
                        ['合計', info.cloudCount, info.localCount, info.cloudOnly, info.localOnly]
                    ]
                } : null,
                choices: [
                    { value: 'merge', tone: 'primary', confirmText: '合併', label: '合併（建議）', desc: `雲端獨有的 ${info.cloudOnly} 筆下載到這台，這台獨有的 ${info.localOnly} 筆上傳到雲端。兩邊都不刪。` },
                    { value: 'cloud', tone: 'danger', confirmText: '以雲端為準', label: '以雲端為準', desc: info.localOnly ? `這台獨有的 ${info.localOnly} 筆會被刪除，設定也以雲端為準。` : '這台沒有雲端以外的紀錄，不會刪除任何紀錄；設定以雲端為準。' },
                    { value: 'local', tone: 'danger', confirmText: '以這台為準', label: '以這台為準', desc: info.cloudOnly ? `雲端上這台沒有的 ${info.cloudOnly} 筆會被刪除，設定也以這台為準。` : '雲端沒有這台以外的紀錄，不會刪除任何紀錄；設定以這台為準。' }
                ]
            }),
            applyRows: (p) => {
                if (p.expenses) expenses.value = p.expenses;
                if (p.stockTrades) stockTrades.value = p.stockTrades;
                if (p.settings) applySettingsObj(p.settings);
                clearUndo();
            },
            nextTick: () => nextTick(),
            afterApply: () => { refreshDynamicOptions(); nextTick(() => renderCharts()); },
            afterSync: () => { fetchStockPrices(true); },
            onWipeDeclined: () => { syncFromCloud(true); },
            onFailure: (silent, msg) => { lastSyncError.value = msg || ''; if (silent !== 'gate') { notifySyncFailure(silent, msg); if (ctx.gateCheckAfterFailure) ctx.gateCheckAfterFailure(); } }   // 登入閘門自己顯示失敗原因；放行後的失敗，由閘門向伺服器確認登入是否還有效
        }
    });
    // 沒有連線設定時的空引擎：畫面被「尚未設定連線」蓋住，什麼都不會同步
    const makeNoopEngine = () => ({ initialState: () => 'local', markOffline() {}, markEdited() {}, pushNow: async () => 'no-config', syncFromCloud: async () => 'no-config', setDirty() {}, setHold() {}, resetRev() {}, isDirty: () => false, isInitDone: () => false });
    const engine = backendMode === 'supabase' ? makeRowEngine() : makeNoopEngine();
    const syncState = ref(engine.initialState());
    const syncActive = computed(() => backendMode === 'supabase');
    if (typeof window !== 'undefined') window.addEventListener('offline', () => engine.markOffline());   // 回到線上時，由 index.html 的 online 事件觸發同步
    const syncBadge = computed(() => ({
        idle:     { text: '雲端已連線', cls: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' },
        ok:       { text: '雲端已同步', cls: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' },
        syncing:  { text: '同步中…',   cls: 'text-sky-400 bg-sky-500/10 border-sky-500/20' },
        dirty:    { text: '尚未同步',   cls: 'text-amber-400 bg-amber-500/10 border-amber-500/20' },
        offline:  { text: '離線・已存本機', cls: 'text-slate-300 bg-slate-500/10 border-slate-500/30' },
        error:    { text: '同步失敗', cls: 'text-rose-400 bg-rose-500/10 border-rose-500/20' },
        conflict: { text: '需處理衝突', cls: 'text-rose-400 bg-rose-500/10 border-rose-500/20' },
        local:    { text: '', cls: '' }
    }[syncState.value] || { text: '', cls: '' }));
    // 使用者有修改 → 標記未同步並延遲上傳（22 處呼叫點沿用這個名稱）
    const pushToCloud = () => engine.markEdited();
    const pushNow = (force = false) => engine.pushNow(force);
    const syncFromCloud = async (arg = false) => {
        const viaGate = (arg === 'gate');          // 登入閘門呼叫：失敗與取消都由閘門畫面處理，不跳提示
        const silent = (arg === true || viaGate);   // 避免 @click 傳入事件物件
        const r = await engine.syncFromCloud({ silent: viaGate ? 'gate' : silent });
        if (r === 'no-login') { if (!silent) { showToast('請先登入：在「帳號登入與綁定」視窗用 Google 登入。', 'error'); showApiConfigModal.value = true; } }
        else if (r === 'cancelled' && !silent) showToast('已取消，尚未開始同步。')
        else if (r === 'offline' && !silent) showToast('目前離線。修改已存在這台裝置，連線後會自動同步。');
        else if (r === 'synced' && !silent) showToast('已從雲端同步資料');
        return r;
    };
    watch(expenses, (val) => {
        localStorage.setItem(STORAGE_KEY_EXPENSES, JSON.stringify(val));
        refreshDynamicOptions();
        pushToCloud();
    }, { deep: true });
    watch(stockTrades, (val) => {
        localStorage.setItem(STORAGE_KEY_STOCKS, JSON.stringify(val));
        pushToCloud();
    }, { deep: true });
    // 清單順序（類別／項目／付款方式）改了，要讓設定重新同步；只有內容真的變了才通知，避免每次重建選單都觸發
    if (backendMode === 'supabase') {
        const orderKey = () => JSON.stringify([ctx.categoriesList.value, ctx.itemsList.value, ctx.paymentMethodsList.value, !!(ctx.guide && ctx.guide.value.closed)]);   // 清單順序或導覽完成狀態改變 → 設定要重新同步
        let lastOrder = orderKey();
        watch([ctx.categoriesList, ctx.itemsList, ctx.paymentMethodsList, () => !!(ctx.guide && ctx.guide.value.closed)], () => { const k = orderKey(); if (k !== lastOrder) { lastOrder = k; pushToCloud(); } }, { deep: true });
    }
    watch(livePricesMap, (val) => localStorage.setItem(STORAGE_KEY_PRICES, JSON.stringify(val)), { deep: true });
    // 初始化（mode：'data' 只清除資料｜'settings' 只還原設定｜'all' 兩者都做）
    const clearRecords = () => {
        expenses.value = [];
        stockTrades.value = [];
        livePricesMap.value = {};
        localStorage.removeItem(STORAGE_KEY_EXPENSES);
        localStorage.removeItem(STORAGE_KEY_STOCKS);
        localStorage.removeItem(STORAGE_KEY_PRICES);
    };
    const restoreSettings = () => {
        [ctx.STORAGE_KEY_CATEGORIES, ctx.STORAGE_KEY_ITEMS, ctx.STORAGE_KEY_PAYMENTS, ctx.STORAGE_KEY_BLACKLIST].forEach(k => { if (k) localStorage.removeItem(k); });
        ctx.categoriesList.value = neutralCategories();
        ctx.itemsList.value = neutralItems();
        ctx.paymentMethodsList.value = [...NEUTRAL_PAYMENTS];
        blacklistedOptions.value = [];
        ['selectedCategoryFilters', 'selectedItemFilters', 'selectedPaymentFilters'].forEach(k => { if (ctx[k]) ctx[k].value = []; });
        appSettings.value = neutralSettings();
        refreshDynamicOptions();   // 保留下來的紀錄用到的名稱仍會補回選單
    };
    const resetAllData = (mode = 'data') => {
        // 確認步驟已移到「初始化」視窗（要選範圍並輸入文字確認）
        if (mode !== 'settings') clearRecords();
        if (mode !== 'data') restoreSettings();
        if (mode === 'all' && ctx.resetGuide) ctx.resetGuide();   // 全部初始化：新手導覽回到全新狀態
        if (clearUndo) clearUndo();
        engine.setDirty(true);
        pushNow(mode !== 'settings');
        showToast(mode === 'settings' ? '已還原設定' : (mode === 'all' ? '已全部初始化' : '已清空所有紀錄'));
        nextTick(() => renderCharts());
    };

    // 清掉這台裝置上的帳號資料（登出、或偵測到換了帳號時用）：紀錄、設定、導覽進度、同步記號都清掉；裝置標籤保留。
    // 清空會觸發各項監看，期間先暫停上傳，避免被當成「使用者刪除」。
    const wipeLocalData = async () => {
        engine.setHold(true);
        clearRecords();
        restoreSettings();
        if (ctx.resetGuide) ctx.resetGuide();
        if (ctx.freshStart) ctx.freshStart.value = true;   // 之後由雲端設定與紀錄重建選單清單
        if (clearUndo) clearUndo();
        engine.resetRev();
        await nextTick(); await nextTick();
        engine.setDirty(false);
        engine.setHold(false);
    };

    return {
        api, syncState, syncBadge, syncActive, backendMode, backendLabel, pushToCloud, pushNow, syncFromCloud,
        resetAllData, holdUpload: (v) => engine.setHold(v), uploadDirty: () => engine.isDirty(),
        wipeLocalData, lastSyncError, engineInitDone: () => !!(engine.isInitDone && engine.isInitDone())
    };
};
