// FinDash 功能模組：登入閘門（V27.7.7c-3）
// 一開啟先要登入：開場動畫 → 登入 Google → 判斷帳號與資料（換帳號偵測、首次同步）→ 需要時才出新手導覽。
// 不提供「只存本機」模式；登入過的裝置離線仍可進入。畫面在 index.html 的 .fd-gate；純邏輯在 js/logic/gate.js。
import { OWNER_KEY, hasLoginToken, tokenUserId, canFastEnter, ownerDecision, startPhase, resolveSession, afterSyncResult } from '../logic/gate.js';
import { friendly } from '../data/supabase.js';

const { ref, computed } = Vue;

export const useGateUi = (ctx, deps = {}) => {
    const win = deps.win || window;
    const store = win.localStorage;
    const enabled = true;   // 7e 起一律走閘門；沒有連線設定時停在 'noconfig'
    const configured = ctx.backendMode === 'supabase';
    const isOnline = () => (deps.isOnline ? deps.isOnline() : (typeof navigator === 'undefined' || navigator.onLine !== false));

    // 'noconfig'＝尚未設定連線｜'checking' 確認登入中｜'login' 要登入｜'offline-first' 第一次登入但離線
    // 'syncing' 登入後同步中｜'wait' 首次同步沒做決定｜'error' 同步失敗｜'ready' 可以使用
    const gateState = ref(configured ? 'checking' : 'noconfig');
    const gateMsg = ref('');
    const gateBusy = ref(false);
    const gateReady = computed(() => gateState.value === 'ready');
    const gateShown = computed(() => !gateReady.value);
    const backend = () => ctx.getSbBackend();
    const setOwner = (uid) => { try { store.setItem(OWNER_KEY, uid); } catch (e) { /* 忽略 */ } };

    // 登入後：換帳號偵測 → 首次同步 → 結果決定下一步
    const proceed = async (user) => {
        gateState.value = 'syncing'; gateMsg.value = '';
        const owner = store.getItem(OWNER_KEY);
        const initDone = ctx.engineInitDone();
        const d = ownerDecision({ owner, uid: user.id });
        if (d === 'foreign') {
            // 這台留著的是另一個帳號的資料：絕不能當成這個帳號的資料合併上傳 → 先清掉，再載入這個帳號的雲端資料
            await ctx.wipeLocalData();
            store.removeItem(OWNER_KEY);
            await ctx.askConfirm({ title: '已換成另一個帳號', message: '這台裝置上原本是另一個帳號的資料，已先清除（那個帳號的雲端資料不受影響）。\n接下來會載入目前帳號的雲端資料。', confirmText: '知道了', hideCancel: true });
        } else if (d === 'claim' && initDone) {
            setOwner(user.id);   // 7c-3 之前就已完成首次同步的裝置：記下它屬於這個帳號
        }
        await runSync(user);
    };
    const runSync = async (user) => {
        gateState.value = 'syncing'; gateMsg.value = '';
        let r;
        try { r = await ctx.syncFromCloud('gate'); } catch (e) { r = 'failed'; ctx.lastSyncError.value = friendly(e); }
        const n = afterSyncResult({ r, initDone: ctx.engineInitDone() });
        if (n.next === 'ready' || (r === 'synced')) { if (user && ctx.engineInitDone()) setOwner(user.id); }
        gateState.value = n.next;
        if (n.next === 'ready' && ctx.pushRestore) ctx.pushRestore();   // 同一個帳號再登入：這台先前開啟過的推播自動恢復
        gateMsg.value = n.message || (n.next === 'error' ? (ctx.lastSyncError.value || '同步失敗，請確認網路後重試。') : '');
    };

    // 快速放行後在背景做的事：確認登入還有效 → 同步。連不上就先用本機資料；登入失效才回到登入頁
    const OFFLINE_MSG = '目前連不上雲端，先使用這台裝置上的資料；連線後會自動同步。';
    const backgroundVerify = async () => {
        if (!isOnline()) { ctx.showToast(OFFLINE_MSG); return; }   // 離線：不必問伺服器（也避免主控台出現網路錯誤），連線後會自動同步
        let info;
        try { info = await backend().getUserInfo({ verify: true }); } catch (e) { info = { user: null, error: friendly(e) }; }   // 問伺服器：帳號被刪除或登入被撤銷時才發現得了
        const res = resolveSession({ user: info.user, error: info.error, hasToken: true, online: isOnline(), returning: false });
        if (res.next === 'offline') { ctx.showToast(OFFLINE_MSG); return; }   // 連不上伺服器（專案閒置喚醒中等）
        if (res.next === 'login') { gateState.value = 'login'; gateMsg.value = res.message; return; }
        if (ctx.sbUser) ctx.sbUser.value = info.user;
        if (ctx.pushRestore) ctx.pushRestore();   // 同一個帳號再登入：這台先前開啟過的推播自動恢復
        const r = await ctx.syncFromCloud(true);
        if (r === 'no-login') { gateState.value = 'login'; gateMsg.value = '登入已失效，請重新登入。'; }
    };

    // 啟動／重新檢查
    const gateStart = async () => {
        if (!configured) return;   // 沒有連線設定：停在「尚未設定連線」
        let q;
        try { q = new win.URLSearchParams((win.location && win.location.search) || ''); } catch (e) { q = { get: () => null }; }
        const returning = !!(q.get('code') || q.get('error_description'));
        const hasToken = hasLoginToken(store);
        const online = isOnline();
        const phase = startPhase({ returning, hasToken, online });
        gateMsg.value = '';
        // 已登入、已完成首次同步、資料屬於這個帳號：直接放行（不必等網路），背景再確認登入與同步
        if (canFastEnter({ returning, hasToken, initDone: ctx.engineInitDone(), owner: store.getItem(OWNER_KEY), tokenUid: tokenUserId(store) })) {
            gateState.value = 'ready';
            backgroundVerify();
            return;
        }
        if (phase !== 'checking') { gateState.value = phase; if (phase === 'offline-first') gateMsg.value = '這個瀏覽器目前沒有登入記號（從沒登入過，或已登出）。已登入過的裝置離線時會直接進入。'; return; }
        gateState.value = 'checking';
        let info;
        try { info = await backend().getUserInfo({ verify: hasToken && !returning && online }); } catch (e) { info = { user: null, error: friendly(e) }; }   // 剛從 Google 跳回來的不必再驗證
        const verifierMissing = returning && !q.get('error_description') && !Object.keys(store).some((k) => /code-verifier$/.test(k)) && !info.user;
        const res = resolveSession({ user: info.user, error: info.error || q.get('error_description') || '', hasToken, online: isOnline(), returning, verifierMissing });
        if (res.next === 'offline') {
            gateState.value = 'ready';
            ctx.showToast(OFFLINE_MSG);
            return;
        }
        if (res.next === 'login') { gateState.value = 'login'; gateMsg.value = res.message; return; }
        if (ctx.sbUser) ctx.sbUser.value = info.user;
        await proceed(info.user);
    };

    const gateLogin = async () => {
        if (gateBusy.value) return;
        gateBusy.value = true; gateMsg.value = '';
        try {
            const r = await backend().signInGoogle(win.location.origin + win.location.pathname);
            if (r.status !== 'success') { gateMsg.value = r.message; gateBusy.value = false; } else gateMsg.value = '正在前往 Google…';
        } catch (e) { gateMsg.value = friendly(e); gateBusy.value = false; }
    };
    const gateRetry = async () => {
        if (gateBusy.value) return;
        const user = ctx.sbUser && ctx.sbUser.value;
        if (gateState.value === 'wait' || gateState.value === 'error') { if (user) return runSync(user); }
        return gateStart();
    };

    // 登出：清掉這台的資料（雲端保留）。還沒完成首次同步時，這台的資料沒有備份在雲端，所以不清。
    const gateLogout = async () => {
        if (gateBusy.value) return;
        gateBusy.value = true;
        try {
            const synced = ctx.engineInitDone();
            let ok;
            if (synced) {
                let pending = ctx.uploadDirty();
                if (pending) { try { await ctx.pushNow(); } catch (e) { /* 下面會重新檢查 */ } pending = ctx.uploadDirty(); }
                ok = await ctx.askConfirm(pending
                    ? { title: '還有修改沒上傳，仍要登出？', message: '有修改尚未上傳到雲端（可能是離線或剛刪除還在復原期）。\n登出會清除這台的資料，這些修改會遺失。\n\n建議先取消，連上網路、等徽章顯示「已同步」後再登出。', confirmText: '仍要登出', cancelText: '取消', danger: true }
                    : { title: '登出？', message: '登出後，這台裝置上的資料會清除（雲端資料會保留，下次登入自動載入）。', confirmText: '登出', cancelText: '取消', danger: true });
            } else {
                ok = await ctx.askConfirm({ title: '登出？', message: '這台裝置上的資料還沒有和雲端同步過，所以登出不會動到這台的資料。', confirmText: '登出', cancelText: '取消' });
            }
            if (!ok) return;
            try { if (ctx.pushDropThisDevice) await ctx.pushDropThisDevice(); } catch (e) { /* 登出不能被推播卡住 */ }   // 先刪掉這台裝置的推播收件地址（登出後就沒有權限刪了）
            const r = await backend().signOut();
            if (r.status !== 'success') { gateMsg.value = r.message; ctx.showToast(r.message, 'error'); return; }
            if (synced) { await ctx.wipeLocalData(); store.removeItem(OWNER_KEY); }
            if (ctx.sbUser) ctx.sbUser.value = null;
            win.location.reload();
        } finally { gateBusy.value = false; }
    };

    // 放行後任何一次同步失敗（連線類以外）：向伺服器確認登入是否還有效；失效就退回登入頁並說明原因（30 秒內最多問一次）
    let lastCheck = 0, checking = false;
    const gateCheckAfterFailure = async () => {
        if (!configured || gateState.value !== 'ready' || checking || !isOnline()) return;
        const t = (deps.now ? deps.now() : Date.now());
        if (lastCheck && t - lastCheck < 30000) return;
        lastCheck = t; checking = true;
        try {
            let info;
            try { info = await backend().getUserInfo({ verify: true }); } catch (e) { return; }
            const res = resolveSession({ user: info.user, error: info.error, hasToken: true, online: isOnline(), returning: false });
            if (res.next === 'login') { gateState.value = 'login'; gateMsg.value = res.message; }
        } finally { checking = false; }
    };

    // 背景自動同步（切回畫面、網路恢復）：只在「可以使用」時同步；離線進來、還沒完成首次同步的裝置，恢復連線時重新走一次閘門
    const gateAutoSync = async () => {
        if (!configured) return;
        if (gateState.value === 'offline-first') { if (isOnline()) await gateStart(); return; }
        if (gateState.value !== 'ready') return;
        if (!ctx.engineInitDone()) { if (isOnline()) await gateStart(); return; }
        const r = await ctx.syncFromCloud(true);
        if (r === 'no-login') { gateState.value = 'login'; gateMsg.value = '登入已失效，請重新登入。'; }
    };

    return { gateEnabled: enabled, gateState, gateMsg, gateBusy, gateReady, gateShown, gateStart, gateLogin, gateRetry, gateLogout, gateAutoSync, gateCheckAfterFailure };
};
