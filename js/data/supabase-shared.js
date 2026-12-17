// 新版雲端的「共用連線」：登入面板與同步引擎必須用同一個 client（兩個 client 會搶著用同一份登入狀態）。
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase-config.js';
import { resolveConfig, createSupabaseBackend } from './supabase.js';

let inst = null, instKey = '';
// 連線設定只認 supabase-config.js（7e 起沒有填寫畫面；不再讀瀏覽器裡殘留的舊設定，否則「沒填」會被舊值蓋過去、看不到「尚未設定連線」）
export const getSbConfig = () => resolveConfig({ fileUrl: SUPABASE_URL, fileKey: SUPABASE_ANON_KEY });
export const getSharedBackend = (storage) => {
    const c = getSbConfig(storage);
    if (!c.ok) return null;
    const k = c.url + '|' + c.key;
    if (!inst || k !== instKey) { inst = createSupabaseBackend({ config: c }); instKey = k; }
    return inst;
};
export const resetSharedBackend = () => { inst = null; instKey = ''; };
// 目前採用的後端：連線設定有效＝'supabase'（雲端資料庫）；沒有設定好連線＝'none'（App 顯示「尚未設定連線」，V27.7.7e 起不再有其他退路）
export const currentBackendMode = (storage) => (getSbConfig(storage).ok ? 'supabase' : 'none');
