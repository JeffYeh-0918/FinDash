// 登入閘門的純邏輯（V27.7.7c-3）：不碰畫面、不碰網路，可直接用 Node 測試。
// 閘門只在「新版雲端」模式啟用：開場動畫 → 登入 Google → 判斷帳號與資料 → （需要時）新手導覽。
export const OWNER_KEY = 'findash_sb_owner_v1';   // 這台裝置上的資料屬於哪個帳號（登入者的 uid）；第一次同步成功後才寫入

// 這台裝置登入過嗎？看登入元件留在本機的記號（不依賴連線，所以離線也能判斷）
export const hasLoginToken = (store) => { try { return Object.keys(store).some((k) => /^sb-.+-auth-token$/.test(k)); } catch (e) { return false; } };

// 登入記號裡的使用者 id（本機就讀得到，不需要網路）：用來判斷「這台留著的資料是不是這個帳號的」
export const tokenUserId = (store) => { try { const k = Object.keys(store).find((x) => /^sb-.+-auth-token$/.test(x)); const v = k ? JSON.parse(store.getItem(k)) : null; return (v && v.user && v.user.id) || ''; } catch (e) { return ''; } };

// 連線類的錯誤（離線、專案閒置還沒喚醒、登入元件載不進來）：不代表登入失效
export const isNetworkMsg = (m) => /網路連線失敗|無法載入登入元件/.test(String(m || ''));

// 本機資料與登入帳號的關係：沒有記號＝舊資料（Google 試算表時代或尚未完成首次同步），由這個帳號認領；不同帳號＝絕不能當成這個帳號的資料
export const ownerDecision = ({ owner, uid }) => (!owner ? 'claim' : owner === uid ? 'same' : 'foreign');

// 一開啟時的第一步：跳回網址帶著驗證碼或這台登入過 → 先確認登入狀態；否則直接要求登入（離線就說明需要網路）
export const startPhase = ({ returning, hasToken, online }) => ((returning || hasToken) ? 'checking' : (online ? 'login' : 'offline-first'));

// 確認登入狀態之後：next＝'sync'（進入同步）｜'offline'（登入過但目前連不上，先用本機資料）｜'login'（回到登入頁，附原因）
export const resolveSession = ({ user, error = '', hasToken, online, returning, verifierMissing = false }) => {
    if (user) return { next: 'sync', message: '' };
    if (returning) {
        if (error) return { next: 'login', message: '登入失敗：' + error };
        if (verifierMissing) return { next: 'login', message: '登入失敗：找不到登入起點留下的驗證碼。請從同一個網址開始登入、同一個網址回來，再試一次。' };
        return { next: 'login', message: '尚未登入，請再試一次。' };
    }
    if (hasToken && (!online || isNetworkMsg(error))) return { next: 'offline', message: '' };
    if (hasToken) return { next: 'login', message: error || '登入已過期，請重新登入。' };
    return { next: 'login', message: error || '' };
};

// 快速放行：登入過、這台已完成首次同步、而且資料屬於目前登入的帳號 → 不必等網路，直接進入；登入狀態與同步改在背景進行
export const canFastEnter = ({ returning, hasToken, initDone, owner, tokenUid }) => !returning && !!hasToken && !!initDone && !!owner && owner === tokenUid;

// 首次同步的結果 → 閘門下一步（r＝同步引擎回傳值；initDone＝這台是否已完成過首次同步）
export const afterSyncResult = ({ r, initDone }) => {
    if (r === 'synced' || r === 'aborted') return { next: 'ready', message: '' };
    if (r === 'cancelled') return { next: 'wait', message: '' };
    if (r === 'no-login') return { next: 'login', message: '登入已失效，請重新登入。' };
    if (r === 'offline') return initDone ? { next: 'ready', message: '' } : { next: 'offline-first', message: '' };
    if (r === 'busy') return { next: 'error', message: '同步正在進行中，請稍候再試。' };
    return { next: 'error', message: '' };   // failed 或其他：訊息由同步引擎留下
};

// 導覽完成旗標（跟著帳號存雲端）：雲端有明確的 true/false 才動作；沒有這個欄位的舊設定不動本機
export const guideDoneAction = ({ cloud, localClosed }) => {
    if (typeof cloud !== 'boolean') return 'keep';
    if (cloud && !localClosed) return 'done';
    if (!cloud && localClosed) return 'reset';
    return 'keep';
};
