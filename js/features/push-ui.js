// FinDash 功能模組：信用卡繳款提醒推播（V27.7.7f）。以「裝置」為單位：每台裝置各自開啟、各自授權。
// 開啟＝請求通知權限 → 向瀏覽器訂閱 → 把收件地址登錄到雲端；關閉＝從雲端刪除並取消訂閱。
// 登出會刪掉這台的收件地址（不能讓登出後的裝置繼續收到通知），但「這台要收通知」的意願記在這台裝置上（WANT_KEY，依帳號）：
// 同一個帳號再登入、而且通知權限還在，就自動恢復（pushRestore）；只有自己按「關閉」才會清掉意願。
// 通知本身由雲端每天台灣 09:00 檢查後發出（Edge Function card-due-push），Service Worker 收到就顯示（sw.js）。
import { VAPID_PUBLIC_KEY } from '../data/push-config.js';
import { tokenUserId } from '../logic/gate.js';
import { pushSupport, urlBase64ToUint8Array, isValidVapidPublicKey, subscriptionFields, PERMISSION_DENIED_TEXT, NO_KEY_TEXT, NO_WORKER_TEXT, SAVE_FAIL_TEXT, pushErrorText, testResultText, previewLines } from '../logic/push.js';

const { ref } = Vue;

export const usePushUi = (ctx, deps = {}) => {
    const win = deps.win || window;
    const nav = win.navigator;
    const publicKey = deps.vapidKey !== undefined ? deps.vapidKey : VAPID_PUBLIC_KEY;
    const backend = () => ctx.getSbBackend();
    const toast = (...a) => { if (ctx.showToast) ctx.showToast(...a); };

    const WANT_KEY = 'findash_push_want';   // 這台裝置上，哪些帳號（user id）開啟過推播
    const readWant = () => { try { const a = JSON.parse(win.localStorage.getItem(WANT_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
    const writeWant = (a) => { try { win.localStorage.setItem(WANT_KEY, JSON.stringify([...new Set(a)])); } catch (e) { /* 忽略 */ } };
    const curUid = () => { const u = ctx.sbUser && ctx.sbUser.value; return (u && u.id) || tokenUserId(win.localStorage) || ''; };

    const pushOn = ref(false);       // 這台裝置是否已開啟
    const pushBusy = ref(false);
    const pushMsg = ref('');         // 開關下方的一行狀態或失敗原因
    const pushResult = ref([]);      // 「看今天會發哪些」的結果（多行）

    const env = () => ({
        ua: nav.userAgent, maxTouchPoints: nav.maxTouchPoints,
        standalone: !!(nav.standalone || (win.matchMedia && win.matchMedia('(display-mode: standalone)').matches)),
        hasServiceWorker: 'serviceWorker' in nav, hasPushManager: 'PushManager' in win, hasNotification: 'Notification' in win,
        secure: win.isSecureContext !== false
    });
    const getReg = async () => { try { return await nav.serviceWorker.getRegistration(); } catch (e) { return null; } };
    const getSub = async () => { const reg = await getReg(); return reg && reg.pushManager ? reg.pushManager.getSubscription() : null; };
    const busy = async (fn) => { if (pushBusy.value) return; pushBusy.value = true; try { return await fn(); } finally { pushBusy.value = false; } };
    // 開關的工作排隊依序做：沒有工作在跑就「立刻開始」（iPhone 要求請求權限發生在點按當下），有的話排在後面，連點開／關不會被吞掉
    let pending = 0, tail = null;
    const enqueue = (fn) => {
        pending++; pushBusy.value = true;
        const p = Promise.resolve(tail ? tail.then(fn) : fn()).catch(() => { /* 各步驟自己顯示原因 */ }).finally(() => { pending--; if (pending === 0) { pushBusy.value = false; tail = null; } });
        tail = p;
        return p;
    };

    // 以瀏覽器實際狀態為準：有權限而且有訂閱才算「開」（權限被系統收回時，下次開啟 App 就會顯示關）
    const pushRefresh = async () => {
        try {
            if (!pushSupport(env()).ok || win.Notification.permission !== 'granted') { pushOn.value = false; return; }
            pushOn.value = !!(await getSub());
        } catch (e) { pushOn.value = false; }
    };

    const disableWork = async () => {
        const sub = await getSub();
        if (sub) {
            try { await backend().removePush(sub.endpoint); } catch (e) { /* 離線也要能關：雲端那筆之後會因失效被自動清掉 */ }
            try { await sub.unsubscribe(); } catch (e) { /* 忽略 */ }
        }
        toast('已關閉這台裝置的繳款提醒');
    };
    const enableWork = async () => {
        const fail = (text) => { pushOn.value = false; pushMsg.value = text; };
        // iPhone 要求在「點按」當下請求權限：這是第一個 await，前面不能有別的等待
        const perm = win.Notification.permission === 'granted' ? 'granted' : await win.Notification.requestPermission();
        if (perm !== 'granted') return fail(perm === 'denied' ? PERMISSION_DENIED_TEXT : '沒有允許通知，所以沒有開啟。');
        const reg = await getReg();
        if (!reg || !reg.pushManager) return fail(NO_WORKER_TEXT);
        let sub = await reg.pushManager.getSubscription(), created = false;
        try {
            if (!sub) { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }); created = true; }
        } catch (e) { return fail('這台裝置無法訂閱推播：' + String((e && e.message) || e).slice(0, 60)); }
        const f = subscriptionFields(sub, nav.userAgent);
        const r = f ? await backend().registerPush(f) : { status: 'error', kind: 'server', message: '收件地址不完整' };
        if (r.status !== 'success') {
            if (created) { try { await sub.unsubscribe(); } catch (e) { /* 忽略 */ } }   // 沒登錄成功就不要留著訂閱，免得畫面與雲端不一致
            return fail(r.kind === 'network' ? SAVE_FAIL_TEXT : pushErrorText(r));
        }
        const uid = curUid(); if (uid) writeWant([...readWant(), uid]);
        toast('已開啟這台裝置的繳款提醒');
    };
    // 點開關：先動開關（點了立刻有回應），雲端那幾步在背景做，失敗再退回「關」
    const togglePush = (want) => {
        pushMsg.value = ''; pushResult.value = [];
        if (!want) {
            pushOn.value = false;
            const uid = curUid(); if (uid) writeWant(readWant().filter((x) => x !== uid));   // 自己按關閉＝不要了，登出再登入也不會恢復
            return enqueue(disableWork);
        }
        const sup = pushSupport(env());
        if (!sup.ok) { pushMsg.value = sup.text; return Promise.resolve(); }
        if (!isValidVapidPublicKey(publicKey)) { pushMsg.value = NO_KEY_TEXT; return Promise.resolve(); }
        if (win.Notification.permission === 'denied') { pushMsg.value = PERMISSION_DENIED_TEXT; return Promise.resolve(); }
        pushOn.value = true;
        return enqueue(enableWork);
    };

    // 傳送測試通知：先重新登錄這台（雲端若漏掉也會補上），再請雲端發一則給自己所有的裝置
    const sendTestPush = () => busy(async () => {
        pushMsg.value = ''; pushResult.value = [];
        const sub = await getSub();
        const f = sub ? subscriptionFields(sub, nav.userAgent) : null;
        if (!f) { pushOn.value = false; pushMsg.value = '這台裝置還沒開啟，請先打開開關。'; return; }
        const reg = await backend().registerPush(f);
        if (reg.status !== 'success') { pushMsg.value = pushErrorText(reg); return; }
        const r = await backend().invokeCardPush({ action: 'test' });
        pushMsg.value = r.status === 'success' ? testResultText(r) : pushErrorText(r);
    });

    // 看今天會發哪些（不發送、不留紀錄）；asOf（yyyy-mm-dd）可模擬某一天，開發者工具輸入 fdPushPreview('2026-12-02') 即可
    const previewPush = (asOf) => busy(async () => {
        pushMsg.value = ''; pushResult.value = [];
        const body = { action: 'preview' };
        if (typeof asOf === 'string' && asOf) body.asOf = asOf;
        const r = await backend().invokeCardPush(body);
        if (r.status === 'success') pushResult.value = previewLines(r); else pushMsg.value = pushErrorText(r);
    });

    // 登入完成後呼叫：這台裝置曾替這個帳號開啟過推播、通知權限也還在，就自動恢復（不必再按一次；不會跳權限視窗）。恢復不了就維持「關」，使用者自己再按「開啟」即可
    const pushRestore = async () => {
        try {
            const uid = curUid();
            if (!uid || !readWant().includes(uid)) return;
            if (!pushSupport(env()).ok || !isValidVapidPublicKey(publicKey) || win.Notification.permission !== 'granted') return;
            const reg = await getReg();
            if (!reg || !reg.pushManager) return;
            let sub = await reg.pushManager.getSubscription(), created = false;
            if (!sub) { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }); created = true; }
            const f = subscriptionFields(sub, nav.userAgent);
            const r = f ? await backend().registerPush(f) : { status: 'error' };
            if (r.status === 'success') pushOn.value = true;
            else if (created) { try { await sub.unsubscribe(); } catch (e) { /* 忽略 */ } }
        } catch (e) { /* 恢復不了就算了，不打擾使用者 */ }
    };

    // 登出前呼叫：刪掉這台裝置的收件地址（避免之後別人登入同一台裝置收到你的通知）；「這台要收通知」的意願保留
    const pushDropThisDevice = async () => {
        try {
            const sub = await getSub();
            if (!sub) return;
            try { await backend().removePush(sub.endpoint); } catch (e) { /* 離線也要能登出 */ }
            try { await sub.unsubscribe(); } catch (e) { /* 忽略 */ }
            pushOn.value = false;
        } catch (e) { /* 登出不能被推播卡住 */ }
    };

    // 開發者工具：fdPushPreview('2026-12-02') 會回傳結果（一行一則）；打開「付款方式」分頁時畫面上也會列出
    win.fdPushPreview = async (asOf) => { await previewPush(asOf); return pushResult.value.length ? pushResult.value : [pushMsg.value || '（沒有結果）']; };
    pushRefresh();

    return { pushOn, pushBusy, pushMsg, pushResult, togglePush, sendTestPush, previewPush, pushRefresh, pushRestore, pushDropThisDevice };
};
