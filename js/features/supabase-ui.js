// FinDash 功能模組：雲端帳號（登入與登出，V27.7.7e 精簡）
// 連線設定只讀 supabase-config.js（或舊的本機設定）；沒有設定時整個 App 顯示「尚未設定連線」，這裡不提供填寫畫面。
// 資料同步由同步引擎處理（第一次同步的方向由確認視窗決定）。
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../data/supabase-config.js';
import { resolveConfig, KEY_RETURN } from '../data/supabase.js';
import { getSharedBackend } from '../data/supabase-shared.js';

const { ref } = Vue;

export const useSupabaseUi = (ctx, deps = {}) => {
    const { showApiConfigModal } = ctx;
    const win = deps.win || window;
    const store = win.localStorage;

    const config = deps.config || resolveConfig({ fileUrl: SUPABASE_URL, fileKey: SUPABASE_ANON_KEY });   // deps.config 只給測試用
    const sbUser = ref(null);
    const sbBusy = ref(false);
    const sbMsg = ref('');

    // 登入面板與同步引擎必須共用同一個連線（deps.backendFactory 只給測試用）
    let backend = null;
    const getBackend = () => (deps.backendFactory ? (backend || (backend = deps.backendFactory({ config }))) : getSharedBackend(store));
    const busy = async (fn) => { if (sbBusy.value) return; sbBusy.value = true; sbMsg.value = ''; try { return await fn(); } finally { sbBusy.value = false; } };

    const sbLogin = () => busy(async () => {
        store.setItem(KEY_RETURN, '1');   // 從 Google 跳回來後，自動重開這個視窗
        const r = await getBackend().signInGoogle(win.location.origin + win.location.pathname);
        if (r.status !== 'success') { store.removeItem(KEY_RETURN); sbMsg.value = r.message; }
        else sbMsg.value = '正在前往 Google…';
    });
    const sbLogout = () => busy(async () => {
        if (ctx.gateEnabled && ctx.gateLogout) return ctx.gateLogout();   // 登出會一併清掉這台的資料，流程由登入閘門統一處理
        const r = await getBackend().signOut();
        if (r.status !== 'success') { sbMsg.value = r.message; return; }
        sbUser.value = null; sbMsg.value = '已登出。';
    });

    // 啟動：有設定、而且「剛從 Google 跳回來」或「這台裝置已登入過」才載入登入元件；其他人完全不碰
    const sbBoot = async () => {
        if (!config.ok) return;
        try {
            const q = new win.URLSearchParams((win.location && win.location.search) || '');
            const returning = !!(q.get('code') || q.get('error_description'));
            const hadLogin = Object.keys(store).some((k) => /^sb-.+-auth-token$/.test(k));
            if (!returning && !hadLogin) return;
            // 跳回來時，登入起點留下的「驗證碼」必須還在；不在＝起點與回來的網址不同（例如 localhost 與 127.0.0.1），一定會失敗
            const verifierMissing = !!q.get('code') && !Object.keys(store).some((k) => /code-verifier$/.test(k));
            const b = getBackend();
            const info = b.getUserInfo ? await b.getUserInfo() : { user: await b.getUser(), error: '' };
            sbUser.value = info.user;
            if (store.getItem(KEY_RETURN) === '1') {
                store.removeItem(KEY_RETURN);
                showApiConfigModal.value = true;
                if (q.get('error_description')) sbMsg.value = '登入失敗：' + q.get('error_description');
                else if (info.user) sbMsg.value = '登入成功。';
                else if (info.error) sbMsg.value = '登入失敗：' + info.error;
                else if (verifierMissing) sbMsg.value = '登入失敗：找不到登入起點留下的驗證碼。請從同一個網址開始登入、同一個網址回來（例如不要在 localhost 與 127.0.0.1 之間切換），再試一次。';
                else sbMsg.value = '尚未登入。';
            }
        } catch (e) { sbMsg.value = String((e && e.message) || e); }
    };
    sbBoot();

    return { sbUser, sbBusy, sbMsg, sbLogin, sbLogout, sbBoot, getSbBackend: getBackend };
};
