// FinDash 功能模組：信用卡繳款提醒推播（V27.7.7f）。以「裝置」為單位：每台裝置各自開啟、各自授權。
// 開啟＝請求通知權限 → 向瀏覽器訂閱 → 把收件地址登錄到雲端；關閉＝從雲端刪除並取消訂閱。
// 通知本身由雲端每天台灣 09:00 檢查後發出（Edge Function card-due-push），Service Worker 收到就顯示（sw.js）。
import { VAPID_PUBLIC_KEY } from '../data/push-config.js';
import { pushSupport, urlBase64ToUint8Array, isValidVapidPublicKey, subscriptionFields, PERMISSION_DENIED_TEXT, NO_KEY_TEXT, NO_WORKER_TEXT, SAVE_FAIL_TEXT, pushErrorText, testResultText, previewLines } from '../logic/push.js';

const { ref } = Vue;

export const usePushUi = (ctx, deps = {}) => {
    const win = deps.win || window;
    const nav = win.navigator;
    const publicKey = deps.vapidKey !== undefined ? deps.vapidKey : VAPID_PUBLIC_KEY;
    const backend = () => ctx.getSbBackend();
    const toast = (...a) => { if (ctx.showToast) ctx.showToast(...a); };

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

    // 以瀏覽器實際狀態為準：有權限而且有訂閱才算「開」（權限被系統收回時，下次開啟 App 就會顯示關）
    const pushRefresh = async () => {
        try {
            if (!pushSupport(env()).ok || win.Notification.permission !== 'granted') { pushOn.value = false; return; }
            pushOn.value = !!(await getSub());
        } catch (e) { pushOn.value = false; }
    };

    const togglePush = (want) => busy(async () => {
        pushMsg.value = ''; pushResult.value = [];
        if (!want) {
            const sub = await getSub();
            if (sub) {
                try { await backend().removePush(sub.endpoint); } catch (e) { /* 離線也要能關：雲端那筆之後會因失效被自動清掉 */ }
                try { await sub.unsubscribe(); } catch (e) { /* 忽略 */ }
            }
            pushOn.value = false;
            toast('已關閉這台裝置的繳款提醒');
            return;
        }
        const sup = pushSupport(env());
        if (!sup.ok) { pushMsg.value = sup.text; return; }
        if (!isValidVapidPublicKey(publicKey)) { pushMsg.value = NO_KEY_TEXT; return; }
        if (win.Notification.permission === 'denied') { pushMsg.value = PERMISSION_DENIED_TEXT; return; }
        // iPhone 要求在「點按」當下請求權限：這是第一個 await，前面不能有別的等待
        const perm = win.Notification.permission === 'granted' ? 'granted' : await win.Notification.requestPermission();
        if (perm !== 'granted') { pushMsg.value = perm === 'denied' ? PERMISSION_DENIED_TEXT : '沒有允許通知，所以沒有開啟。'; return; }
        const reg = await getReg();
        if (!reg || !reg.pushManager) { pushMsg.value = NO_WORKER_TEXT; return; }
        let sub = await reg.pushManager.getSubscription(), created = false;
        try {
            if (!sub) { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicKey) }); created = true; }
        } catch (e) { pushMsg.value = '這台裝置無法訂閱推播：' + String((e && e.message) || e).slice(0, 60); return; }
        const f = subscriptionFields(sub, nav.userAgent);
        const r = f ? await backend().registerPush(f) : { status: 'error', kind: 'server', message: '收件地址不完整' };
        if (r.status !== 'success') {
            if (created) { try { await sub.unsubscribe(); } catch (e) { /* 忽略 */ } }   // 沒登錄成功就不要留著訂閱，免得畫面與雲端不一致
            pushMsg.value = r.kind === 'network' ? SAVE_FAIL_TEXT : pushErrorText(r);
            return;
        }
        pushOn.value = true;
        toast('已開啟這台裝置的繳款提醒');
    });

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

    // 登出前呼叫：刪掉這台裝置的收件地址（避免之後別人登入同一台裝置收到你的通知）
    const pushDropThisDevice = async () => {
        try {
            const sub = await getSub();
            if (!sub) return;
            try { await backend().removePush(sub.endpoint); } catch (e) { /* 離線也要能登出 */ }
            try { await sub.unsubscribe(); } catch (e) { /* 忽略 */ }
            pushOn.value = false;
        } catch (e) { /* 登出不能被推播卡住 */ }
    };

    win.fdPushPreview = (asOf) => previewPush(asOf);
    pushRefresh();

    return { pushOn, pushBusy, pushMsg, pushResult, togglePush, sendTestPush, previewPush, pushRefresh, pushDropThisDevice };
};
