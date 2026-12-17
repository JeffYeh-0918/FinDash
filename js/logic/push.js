// 繳款提醒推播的純邏輯（V27.7.7f）：不碰畫面、不碰網路，可直接用 Node 測試。
//   · 這台裝置能不能開推播（iPhone 必須先加到主畫面再從主畫面開啟）
//   · 公鑰轉換、收件地址轉成資料列、各種失敗原因的白話文字

// Base64url 字串 → Uint8Array（PushManager.subscribe 的 applicationServerKey 要這種格式）
export const urlBase64ToUint8Array = (b64) => {
    const s = String(b64 || '').trim().replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
};

// 公鑰長度檢查：未壓縮的 P-256 公鑰是 65 個位元組（開頭 0x04）
export const isValidVapidPublicKey = (b64) => {
    try { const u = urlBase64ToUint8Array(b64); return u.length === 65 && u[0] === 4; } catch (e) { return false; }
};

export const isIosDevice = (ua, maxTouchPoints = 0) => /iPhone|iPad|iPod/i.test(String(ua || '')) || (/Macintosh/i.test(String(ua || '')) && Number(maxTouchPoints) > 1);

// env：{ ua, maxTouchPoints, standalone, hasServiceWorker, hasPushManager, hasNotification, secure }
// 回傳 { ok:true } 或 { ok:false, reason, text }
export const pushSupport = (env = {}) => {
    const ios = isIosDevice(env.ua, env.maxTouchPoints);
    if (ios && !env.standalone) return { ok: false, reason: 'ios-install', text: '請先把 FinDash 加到主畫面，並從主畫面的圖示開啟，才能開啟推播。' };
    if (!env.secure || !env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) return { ok: false, reason: 'unsupported', text: '這個瀏覽器或這個網址不支援推播。' };
    return { ok: true };
};

// PushSubscription（或它的 toJSON）→ 資料列所需的欄位；缺金鑰回 null
export const subscriptionFields = (sub, ua = '') => {
    const j = sub && typeof sub.toJSON === 'function' ? sub.toJSON() : sub;
    if (!j || !j.endpoint || !j.keys || !j.keys.p256dh || !j.keys.auth) return null;
    return { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: String(ua || '').slice(0, 200) };
};

export const PERMISSION_DENIED_TEXT = '這台裝置已封鎖通知，請到系統或瀏覽器的設定裡允許 FinDash 的通知，再回來開啟。';
export const NO_KEY_TEXT = '目前無法使用推播。';
export const NO_WORKER_TEXT = 'App 還沒準備好，請重新整理頁面後再試一次。';
export const SAVE_FAIL_TEXT = '連不上雲端，這次沒有開啟，請稍後再試。';

// 後端回傳的失敗種類 → 白話文字
export const pushErrorText = (r) => {
    const k = r && r.kind;
    if (k === 'missing') return '推播服務目前無法使用。';
    if (k === 'auth') return '登入已過期，請重新登入後再試。';
    if (k === 'network') return '連不上雲端，請稍後再試。';
    if (r && r.code === 'setup') return '推播服務還沒設定完成。';
    return (r && r.message) || '推播服務回應異常。';
};

// 「傳送測試通知」的結果 → 一行說明
export const testResultText = (r) => {
    if (!r) return '';
    if (r.devices === 0) return '雲端上找不到這台裝置的登錄，請把開關關掉再開啟一次。';
    if (r.sent > 0) return r.sent === r.devices ? '已送出測試通知，幾秒內應該會收到。' : `已送出 ${r.sent} 台，另有 ${r.devices - r.sent} 台失敗或已失效。`;
    if (r.removed > 0 && !r.failed) return '這台裝置的登錄已失效，已自動移除；請把開關關掉再開啟一次。';
    return '送出失敗' + (r.lastError ? `（${r.lastError}）` : '') + '，請稍後再試。';
};

// 「看今天會發哪些」的結果 → 多行文字：先列會發的通知，再逐張卡、逐個帳期說明「為什麼發／不發」（規則攤開，不藏）
const md = (d) => String(d || '').slice(5).replace('-', '/');
export const previewLines = (r) => {
    if (!r) return [];
    const lines = [`以 ${r.today} 計算，已登錄 ${r.devices} 台裝置：`];
    if (!r.notices || !r.notices.length) lines.push('這一天沒有要發的通知。');
    else r.notices.forEach((n) => lines.push(`${n.body}${n.alreadySent ? '（已經發過）' : ''}`));
    if (r.cards) {
        if (!r.cards.length) lines.push(`——雲端設定裡沒有信用卡（讀到 ${r.cardCount || 0} 張），請確認設定已同步。`);
        else lines.push(`——判斷過程（雲端讀到 ${r.cardCount} 張卡、${r.expenseCount} 筆相關支出）：`);
        r.cards.forEach((c) => {
            lines.push(`${c.card}（結帳日 ${c.closingDay}${c.dueDay ? `、繳款截止日 ${c.dueDay}` : ''}）`);
            if (!c.dueDay) lines.push('　沒有設定繳款截止日，不提醒');
            (c.periods || []).forEach((p) => lines.push(`　${md(p.start)}～${md(p.end)}：${p.count} 筆支出（${p.paid} 筆已填付款日），截止 ${p.md}，${p.verdict}`));
        });
    }
    return lines;
};
