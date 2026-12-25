// FinDash 功能模組：彈窗規則（Esc、點背景、焦點管理、未儲存內容詢問）
// 由 index.html 的 setup() 原文搬出；ctx 是共用環境（其他模組提供的成員）。

export const useModals = (ctx) => {
    // 取用前面模組已建立的成員
    const {
        showApiConfigModal, showExpenseModal, expenseForm, expenseSnap,
        showStockModal, stockForm, stockSnap, showBatchDateModal, showBatchCopyModal, showCardSettingsModal,
        showRealizedModal, showImportHelpModal, askConfirm, dialog, cancelDialog, closeAllDropdowns
    } = ctx;

    // 取用「較晚建立」的模組成員（模組之間互相呼叫）：用到的當下才去 ctx 找
    const showImportPreviewModal = { get value() { return ctx.showImportPreviewModal.value; }, set value(v) { ctx.showImportPreviewModal.value = v; } };
    const importPreview = { get value() { return ctx.importPreview.value; }, set value(v) { ctx.importPreview.value = v; } };
    const showCategoryMapModal = { get value() { return ctx.showCategoryMapModal.value; }, set value(v) { ctx.showCategoryMapModal.value = v; } };
    const itemDetail = { get value() { return ctx.itemDetail.value; }, set value(v) { ctx.itemDetail.value = v; } };
    const cardDetail = { get value() { return ctx.cardDetail.value; }, set value(v) { ctx.cardDetail.value = v; } };
    const showSplitModal = { get value() { return ctx.showSplitModal.value; }, set value(v) { ctx.showSplitModal.value = v; } };
    const showResetModal = { get value() { return ctx.showResetModal.value; }, set value(v) { ctx.showResetModal.value = v; } };

    const modalRegistry = {
        showApiConfigModal: { type: 'form', close: () => { showApiConfigModal.value = false; } },
        showExpenseModal: { type: 'form', close: () => { showExpenseModal.value = false; }, dirty: () => JSON.stringify(expenseForm.value) !== expenseSnap.value },
        showStockModal: { type: 'form', close: () => { showStockModal.value = false; }, dirty: () => JSON.stringify(stockForm.value) !== stockSnap.value },
        showBatchDateModal: { type: 'form', close: () => { showBatchDateModal.value = false; } },
        showBatchCopyModal: { type: 'form', close: () => { showBatchCopyModal.value = false; } },
        showImportPreviewModal: { type: 'form', close: () => { showImportPreviewModal.value = false; importPreview.value = null; } },
        showCategoryMapModal: { type: 'setting', close: () => { showCategoryMapModal.value = false; } },
        showCardSettingsModal: { type: 'setting', close: () => { showCardSettingsModal.value = false; } },
        itemDetail: { type: 'info', close: () => { itemDetail.value = null; } },
        cardDetail: { type: 'info', close: () => { cardDetail.value = null; } },
        showRealizedModal: { type: 'info', close: () => { showRealizedModal.value = false; } },
        showImportHelpModal: { type: 'info', close: () => { showImportHelpModal.value = false; } },
        showSplitModal: { type: 'form', backdrop: true, close: () => { showSplitModal.value = false; }, dirty: () => ctx.splitDirty() },
        showResetModal: { type: 'danger', close: () => { showResetModal.value = false; } }
    };
    // ---------- stage4h：設定視窗「完成才生效」----------
    // 打開「類別與項目」「付款與帳單」時存一份快照（設定、已刪除選項、收支、股票）；視窗內照舊即時生效（畫面、統計不用改），
    // 「完成」＝確認並上傳；取消／✕／Esc／點背景＝還原快照（有改動先問）。開著期間暫停自動上傳，視窗內也不顯示 10 秒復原。
    const SETTING_MODALS = ['showCategoryMapModal', 'showCardSettingsModal'];
    const settingsSession = Vue.ref(false);
    let session = null;
    const takeSnap = () => JSON.stringify([ctx.appSettings.value, ctx.blacklistedOptions.value, ctx.expenses.value, ctx.stockTrades.value]);
    const anySettingOpen = () => SETTING_MODALS.some(n => ctx[n] && ctx[n].value);
    const startSession = () => {
        if (session) return;
        ctx.clearUndo();
        if (ctx.holdUpload) ctx.holdUpload(true);
        session = takeSnap(); settingsSession.value = true;
    };
    const settingsChanged = () => !!session && takeSnap() !== session;
    const endSession = async (restore) => {
        if (!session) return;
        const snap = session, changed = settingsChanged();
        session = null; settingsSession.value = false;
        if (restore && changed) {
            const [a, b, e, s] = JSON.parse(snap);
            ctx.appSettings.value = a; ctx.blacklistedOptions.value = b; ctx.expenses.value = e; ctx.stockTrades.value = s;
            ctx.clearUndo();
            await Vue.nextTick(); await Vue.nextTick();   // 等各個監聽器跑完：這些變動不算使用者修改
            if (ctx.renderCharts) ctx.renderCharts();
        }
        if (ctx.holdUpload) ctx.holdUpload(false);
        if (!restore && (changed || (ctx.uploadDirty && ctx.uploadDirty()))) ctx.pushToCloud();   // 完成：恢復並上傳
    };
    const finishSettings = (name) => {   // 「完成」：確認這次的設定
        const m = modalRegistry[name]; if (!m) return;
        m.close();
        Vue.nextTick(() => { if (!anySettingOpen()) endSession(false); });
    };
    const requestClose = async (name) => {
        const m = modalRegistry[name];
        if (!m) return;
        if (m.type === 'setting') {
            if (settingsChanged()) {
                const ok = await askConfirm({ title: '放棄這次的設定變更？', message: '關閉後，這次在設定裡做的修改（包含改名連動的歷史紀錄）都會還原。', confirmText: '放棄變更', cancelText: '繼續設定', danger: true });
                if (!ok) return;
            }
            m.close();
            Vue.nextTick(() => { if (!anySettingOpen()) endSession(true); });
            return;
        }
        if (m.dirty && m.dirty()) {
            const ok = await askConfirm({ title: '放棄尚未儲存的內容？', message: '關閉後，剛剛填寫的內容會消失。', confirmText: '放棄並關閉', cancelText: '繼續編輯', danger: true });
            if (!ok) return;
        }
        m.close();
    };
    const onBackdrop = (name) => { const m = modalRegistry[name]; if (m && (m.type === 'info' || m.type === 'setting' || m.backdrop)) requestClose(name); };
    const topModalEl = () => {
        let best = null, bz = -1;
        document.querySelectorAll('[data-modal],[data-dialog]').forEach(el => { if (el.classList.contains('fd-modal-leave-active')) return; const z = parseInt(getComputedStyle(el).zIndex, 10) || 0; if (z >= bz) { best = el; bz = z; } });
        return best;
    };
    const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    const handleGlobalKeydown = (ev) => {
        if (ev.key === 'Escape') {
            const top = topModalEl();
            if (dialog.value) { ev.preventDefault(); cancelDialog(); return; }
            if (top && top.dataset.modal) { ev.preventDefault(); requestClose(top.dataset.modal); return; }
            closeAllDropdowns();
        } else if (ev.key === 'Tab') {
            const top = topModalEl();
            if (!top) return;
            const f = Array.from(top.querySelectorAll(FOCUSABLE)).filter(n => n.offsetParent !== null);
            if (!f.length) { ev.preventDefault(); top.focus(); return; }
            const first = f[0], last = f[f.length - 1], cur = document.activeElement;
            if (ev.shiftKey && (cur === first || cur === top)) { ev.preventDefault(); last.focus(); }
            else if (!ev.shiftKey && cur === last) { ev.preventDefault(); first.focus(); }
        }
    };
    // 彈窗開啟時：補上對話框標記、把焦點移進去；關閉後把焦點還給原本的按鈕
    let currentModalEl = null, lastFocusEl = null;
    const isTouch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    // 背景 inert：每次都「依畫面上實際有沒有彈窗」重新計算，不靠上一次記住的狀態，所以不會卡死。
    // 彈窗開著＝背景（導覽、內容、其他彈窗）inert；沒有彈窗＝一律清掉。
    const MARK = 'data-fd-inert';
    const clearInert = () => document.querySelectorAll('[' + MARK + ']').forEach(e => { e.removeAttribute('inert'); e.removeAttribute(MARK); });
    const syncInert = () => {
        const top = topModalEl();
        clearInert();
        if (!top) return;
        let node = top;
        while (node && node.id !== 'app' && node.parentElement) {
            Array.from(node.parentElement.children).forEach(sib => {
                if (sib === node || sib.tagName === 'SCRIPT' || sib.hasAttribute('data-keep-live')) return;
                sib.setAttribute('inert', ''); sib.setAttribute(MARK, '');
            });
            node = node.parentElement;
        }
    };
    // 自我修復：沒有彈窗卻還有 inert → 立刻清掉
    const heal = () => { if (!topModalEl() && document.querySelector('[' + MARK + ']')) clearInert(); };
    // 事件觸發（不再每 400 毫秒輪詢，省電）：操作時、彈窗離場動畫結束時、切回畫面時檢查
    ['pointerdown', 'keydown', 'touchstart', 'transitionend', 'animationend', 'visibilitychange'].forEach(ev => document.addEventListener(ev, heal, true));
    const enhanceModals = () => {
        document.querySelectorAll('[data-modal],[data-dialog]').forEach(el => {
            if (el.hasAttribute('role')) return;
            el.setAttribute('role', el.hasAttribute('data-dialog') ? 'alertdialog' : 'dialog');
            el.setAttribute('aria-modal', 'true');
            el.tabIndex = -1;
            const h = el.querySelector('h3');
            if (h) { if (!h.id) h.id = 'dlg-' + Math.random().toString(36).slice(2, 8); el.setAttribute('aria-labelledby', h.id); }
        });
        syncInert();
        const top = topModalEl();
        if (top && top !== currentModalEl) {
            if (!currentModalEl) lastFocusEl = document.activeElement;
            currentModalEl = top;
            if (!top.hasAttribute('data-fd-focused')) {
                top.setAttribute('data-fd-focused', '');   // 這個彈窗（這一次開啟）已處理過焦點，之後的畫面更新不再搬動
                const ae = document.activeElement, inside = !!(ae && ae !== top && top.contains(ae));
                if (!inside) {
                    const explicit = top.querySelector('[data-autofocus]');
                    const first = isTouch() ? null : top.querySelector('input:not([type=hidden]):not([disabled]):not([type=checkbox]),select,textarea');
                    try { (explicit || first || top).focus({ preventScroll: true }); } catch (e) {}
                }
            }
        } else if (!top && currentModalEl) {
            currentModalEl = null;
            if (lastFocusEl && document.contains(lastFocusEl)) { try { lastFocusEl.focus({ preventScroll: true }); } catch (e) {} }
            lastFocusEl = null;
        }
        // 退場動畫還在播的彈窗：播完之後再檢查一次（那時才會還原焦點與背景）
        if (document.querySelector('.fd-modal-leave-active')) setTimeout(enhanceModals, 260);
    };

    return {
        requestClose, onBackdrop, handleGlobalKeydown, enhanceModals, finishSettings, settingsSession, startSettingsSession: startSession
    };
};
