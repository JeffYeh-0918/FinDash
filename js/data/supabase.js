// 新版雲端（Supabase）：連線檢查、登入、設定同步（V27.7.7c-1）。
// 不碰畫面；supabase-js 由外部注入（loadLib），所以可以直接用 Node 搭配假的 client 測試。
// 這一版只處理「登入」與「設定」；收支／股票的逐筆同步在 7c-2。
export const SB_LIB_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js';   // 固定版本，內容不會變
export const KEY_URL = 'findash_sb_url';
export const KEY_ANON = 'findash_sb_key';
export const KEY_BACKEND = 'findash_backend';   // 'supabase'＝收支與股票改走新版雲端；其他（沒設定）＝Google 試算表
export const KEY_RETURN = 'findash_sb_return';   // 按下登入前先記一筆：從 Google 跳回來後，自動重開設定視窗

const trimUrl = (u) => String(u || '').trim().replace(/\/+$/, '');
export const isValidUrl = (u) => /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(trimUrl(u));

// 金鑰檢查：回傳空字串＝可用；否則是給使用者看的原因。service_role／secret 會繞過權限規則，一律拒絕。
export const checkKey = (k) => {
    const key = String(k || '').trim();
    if (!key) return '請貼上 anon / publishable key。';
    if (/^sb_secret_/i.test(key) || /service_role/i.test(key)) return '這是 secret 類金鑰，不能放進網頁。請改貼 anon / publishable key。';
    const part = key.split('.')[1];
    if (part) {
        try {
            const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
            if (json && json.role === 'service_role') return '這是 service_role 金鑰，不能放進網頁。請改貼 anon / publishable key。';
        } catch (e) { /* 不是 JWT 格式（例如新版 publishable key）就略過 */ }
    }
    return '';
};

// 設定來源：檔案（supabase-config.js）優先，其次是這台裝置存的值
export const resolveConfig = ({ fileUrl = '', fileKey = '', storage }) => {
    const url = trimUrl(fileUrl || (storage && storage.getItem(KEY_URL)) || '');
    const key = String(fileKey || (storage && storage.getItem(KEY_ANON)) || '').trim();
    return { url, key, fromFile: !!(fileUrl && fileKey), ok: isValidUrl(url) && !checkKey(key) };
};

// 需要時才載入 supabase-js（沒用新版雲端的人完全不會下載）
export const loadSupabaseLib = ({ doc = globalThis.document, win = globalThis.window } = {}) => new Promise((resolve, reject) => {
    if (win.supabase && win.supabase.createClient) return resolve(win.supabase);
    const s = doc.createElement('script');
    s.src = SB_LIB_URL; s.async = true;
    s.onload = () => (win.supabase && win.supabase.createClient ? resolve(win.supabase) : reject(new Error('登入元件載入後無法使用')));
    s.onerror = () => reject(new Error('無法載入登入元件，請檢查網路後再試。'));
    doc.head.appendChild(s);
});

export const friendly = (e) => {
    const m = String((e && e.message) || e || '未知錯誤');
    if (/failed to fetch|networkerror|load failed/i.test(m)) return '網路連線失敗。若專案閒置過久，第一次連線可能要等 10～30 秒喚醒，請稍後再試。';
    if ((e && e.status === 401) || /invalid api key|invalid jwt|no api key/i.test(m)) return `連線被 Supabase 拒絕（401：${m}）。請確認貼的是「這個專案」的 anon / publishable key，沒有多餘的空白或換行；仍不行請改用 anon（以 eyJ 開頭）那一把。`;
    if (/code verifier|flow state|pkce/i.test(m)) return `登入驗證碼對不起來（${m}）。請從同一個網址開始登入、同一個網址回來（例如不要在 localhost 與 127.0.0.1 之間切換），並避免開多個分頁同時登入。`;
    return m;
};

const PAGE = 1000;
// 連線類錯誤（離線、連不上、登入元件載不進來）
const isNetErr = (e) => { const m = String((e && e.message) || e || ''); return /failed to fetch|networkerror|load failed|無法載入登入元件/i.test(m) || (e && e.name === 'AuthRetryableFetchError'); };
const AUTH_KEY_RE = /^sb-.+-auth-token(-code-verifier)?$/;

export const createSupabaseBackend = ({ config, loadLib = loadSupabaseLib, storage = globalThis.localStorage }) => {
    // 離線時 supabase-js 連「只登出這台」也會先問伺服器而失敗（2.45.4 實測）：自己把這台的登入記號清掉
    const clearLocalSession = () => { try { Object.keys(storage).filter((k) => AUTH_KEY_RE.test(k)).forEach((k) => storage.removeItem(k)); } catch (e) { /* 忽略 */ } };
    let clientPromise = null;   // 用 promise 記住：同時呼叫兩次也只會建立一個 client（兩個 client 會搶著用同一個登入代碼）
    const ensure = () => {
        if (!clientPromise) {
            clientPromise = (async () => {
                const lib = await loadLib();
                return lib.createClient(config.url, config.key, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
            })();
            clientPromise.catch(() => { clientPromise = null; });   // 載入失敗可以重試
        }
        return clientPromise;
    };
    // 取得登入狀態；從 Google 跳回時，換取登入的那一步若失敗，錯誤會在這裡回報（getSession 會等它跑完）
    // verify:true → 另外問伺服器這個登入是否還有效（getSession 只讀本機存的登入；帳號被刪除或登入被撤銷時要問伺服器才知道）
    const getUserInfo = async ({ verify = false } = {}) => {
        const c = await ensure();
        const { data, error } = await c.auth.getSession();
        if (error) return { user: null, error: friendly(error) };
        if (!data || !data.session) return { user: null, error: '' };
        const u = data.session.user;
        if (verify) {
            let r;
            try { r = await c.auth.getUser(); } catch (e) { return { user: null, error: friendly(e) }; }
            if (r && r.error) {
                const st = r.error.status;
                if (st >= 400 && st < 500 && st !== 429) {   // 401／403／404：登入已失效或帳號已不存在 → 清掉這台的登入記號
                    try { await c.auth.signOut({ scope: 'local' }); } catch (e) { /* 離線等狀況由 clearLocalSession 補 */ }
                    clearLocalSession();
                    return { user: null, error: '這個帳號的登入已失效，或帳號已不存在。請重新登入。', invalid: true };
                }
                return { user: null, error: friendly(r.error) };
            }
            if (r && r.data && r.data.user) return { user: { id: r.data.user.id, email: r.data.user.email || '' }, error: '' };
        }
        return { user: { id: u.id, email: u.email || '' }, error: '' };
    };
    const getUser = async () => (await getUserInfo()).user;
    return {
        ensure, getUser, getUserInfo,
        async watchAuth(cb) {
            const c = await ensure();
            const { data } = c.auth.onAuthStateChange((event, session) => cb(session ? { id: session.user.id, email: session.user.email || '' } : null, event));
            return () => data && data.subscription && data.subscription.unsubscribe();
        },
        async signInGoogle(redirectTo) {
            try {
                const c = await ensure();
                const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, queryParams: { prompt: 'select_account' } } });
                return error ? { status: 'error', message: friendly(error) } : { status: 'success' };
            } catch (e) { return { status: 'error', message: friendly(e) }; }
        },
        async signOut() {
            try {
                const c = await ensure();
                const { error } = await c.auth.signOut({ scope: 'local' });   // 只登出這台瀏覽器
                if (!error) return { status: 'success' };
                if (isNetErr(error)) { clearLocalSession(); return { status: 'success', offline: true }; }   // 離線：自己清掉這台的登入記號
                return { status: 'error', message: friendly(error) };
            } catch (e) {
                if (isNetErr(e)) { clearLocalSession(); return { status: 'success', offline: true }; }
                return { status: 'error', message: friendly(e) };
            }
        },
        // ---------- 逐筆資料（7c-2）：出錯一律丟出 Error（訊息已轉成中文），由同步引擎統一處理 ----------
        // 分頁一律用「實際拿到幾筆」往後推，不假設每頁一定是 1000 筆（專案若設定了較小的上限也不會漏）
        async listIds(table) {
            const c = await ensure(), out = [];
            for (let from = 0; ; ) {
                const { data, error } = await c.from(table).select('id').order('id').range(from, from + PAGE - 1);
                if (error) throw new Error(friendly(error));
                if (!data || !data.length) break;
                out.push(...data.map((r) => String(r.id))); from += data.length;
            }
            return out;
        },
        // 取回 updated_at 晚於 sinceIso 的列（空字串＝全部）；依 updated_at、id 排序，分頁不會漏也不會重複
        async fetchChanged(table, sinceIso) {
            const c = await ensure(), out = [];
            for (let from = 0; ; ) {
                let q = c.from(table).select('*');
                if (sinceIso) q = q.gt('updated_at', sinceIso);
                const { data, error } = await q.order('updated_at', { ascending: true }).order('id', { ascending: true }).range(from, from + PAGE - 1);
                if (error) throw new Error(friendly(error));
                if (!data || !data.length) break;
                out.push(...data); from += data.length;
            }
            return out;
        },
        async fetchRowsByIds(table, ids) {
            const c = await ensure(), out = [];
            for (let i = 0; i < ids.length; i += 100) {
                const { data, error } = await c.from(table).select('*').in('id', ids.slice(i, i + 100));
                if (error) throw new Error(friendly(error));
                out.push(...(data || []));
            }
            return out;
        },
        async upsertRows(table, rows) {
            const user = await getUser();
            if (!user) throw new Error('尚未登入。');
            const c = await ensure();
            const { error } = await c.from(table).upsert(rows.map((r) => ({ ...r, user_id: user.id })), { onConflict: 'user_id,id' });
            if (error) throw new Error(friendly(error));
        },
        async deleteRows(table, ids) {
            const c = await ensure();
            for (let i = 0; i < ids.length; i += 100) {
                const { error } = await c.from(table).delete().in('id', ids.slice(i, i + 100));
                if (error) throw new Error(friendly(error));
            }
        },
        // 7d 股價：呼叫 Edge Function stock-prices（平台會先驗證登入 JWT；supabase-js 自動帶上使用者的登入）
        // 成功 → { status:'success', prices:{ 代碼:{ price, isLive, source, time } }, diag }
        // 失敗 → { status:'error', kind:'auth'|'rate'|'missing'|'network'|'server', message }
        async fetchPrices(symbols) {
            try {
                const c = await ensure();
                const { data, error } = await c.functions.invoke('stock-prices', { body: { symbols } });
                if (error) {
                    const ctx = error.context;
                    const st = ctx && typeof ctx.status === 'number' ? ctx.status : 0;
                    let body = null;
                    try { body = ctx && ctx.clone ? await ctx.clone().json() : null; } catch (e) { /* 不是 JSON 就算了 */ }
                    const message = (body && body.message) || '';
                    if (st === 401 || st === 403) return { status: 'error', kind: 'auth', message };
                    if (st === 404) return { status: 'error', kind: 'missing', message };
                    if (st === 429) return { status: 'error', kind: 'rate', message };
                    if (!st || isNetErr(error) || /FunctionsFetchError/i.test(String(error.name))) return { status: 'error', kind: 'network', message: friendly(error) };
                    return { status: 'error', kind: 'server', message: message || `HTTP ${st}` };
                }
                if (!data || data.status !== 'success' || !data.prices) {
                    return { status: 'error', kind: data && data.code === 'rate_limited' ? 'rate' : 'server', message: (data && data.message) || '股價服務回應異常' };
                }
                return { status: 'success', prices: data.prices, diag: data.diag || null, serverTime: data.serverTime || '' };
            } catch (e) {
                return { status: 'error', kind: isNetErr(e) ? 'network' : 'server', message: friendly(e) };
            }
        },
        // ---- 繳款提醒推播（V27.7.7f）----
        // 登錄這台裝置的收件地址（同一台裝置換帳號時會轉給目前帳號）。fields＝{ p_endpoint, p_p256dh, p_auth, p_ua }
        async registerPush(fields) {
            try {
                const c = await ensure();
                const { error } = await c.rpc('fd_push_register', fields);
                if (error) return { status: 'error', kind: isNetErr(error) ? 'network' : (/PGRST202|42883|does not exist|schema cache/i.test(String(error.message || '') + String(error.code || '')) ? 'missing' : 'server'), message: friendly(error) };
                return { status: 'success' };
            } catch (e) { return { status: 'error', kind: isNetErr(e) ? 'network' : 'server', message: friendly(e) }; }
        },
        // 刪除這台裝置的收件地址（只能刪自己的）
        async removePush(endpoint) {
            try {
                const c = await ensure();
                const { error } = await c.from('push_subscriptions').delete().eq('endpoint', endpoint);
                if (error) return { status: 'error', kind: isNetErr(error) ? 'network' : 'server', message: friendly(error) };
                return { status: 'success' };
            } catch (e) { return { status: 'error', kind: isNetErr(e) ? 'network' : 'server', message: friendly(e) }; }
        },
        // 呼叫 Edge Function「card-due-push」：body＝{ action:'test' } 或 { action:'preview', asOf? }
        async invokeCardPush(body) {
            try {
                const c = await ensure();
                const { data, error } = await c.functions.invoke('card-due-push', { body });
                if (error) {
                    const ctx = error.context;
                    const st = ctx && typeof ctx.status === 'number' ? ctx.status : 0;
                    let b = null;
                    try { b = ctx && ctx.clone ? await ctx.clone().json() : null; } catch (e) { /* 不是 JSON 就算了 */ }
                    const message = (b && b.message) || '';
                    if (st === 401 || st === 403) return { status: 'error', kind: 'auth', message };
                    if (st === 404) return { status: 'error', kind: 'missing', message };
                    if (!st || isNetErr(error) || /FunctionsFetchError/i.test(String(error.name))) return { status: 'error', kind: 'network', message: friendly(error) };
                    return { status: 'error', kind: 'server', code: b && b.code, message: message || `HTTP ${st}` };
                }
                if (!data || data.status !== 'success') return { status: 'error', kind: 'server', code: data && data.code, message: (data && data.message) || '推播服務回應異常' };
                return data;
            } catch (e) { return { status: 'error', kind: isNetErr(e) ? 'network' : 'server', message: friendly(e) }; }
        },
        // 讀設定：{ status:'success', data:物件|null, updatedAt }（null＝新雲端還沒有設定）
        async fetchSettings() {
            try {
                const c = await ensure();
                const { data, error } = await c.from('user_settings').select('data,updated_at').maybeSingle();
                if (error) return { status: 'error', message: friendly(error) };
                return data ? { status: 'success', data: data.data || {}, updatedAt: data.updated_at } : { status: 'success', data: null, updatedAt: null };
            } catch (e) { return { status: 'error', message: friendly(e) }; }
        },
        // 寫設定（整份覆蓋；後寫入者為準）。送出前轉成純 JSON，避免把 Vue 的包裝物件送出去
        async pushSettings(settings) {
            try {
                const user = await getUser();
                if (!user) return { status: 'error', message: '尚未登入。' };
                const c = await ensure();
                const { data, error } = await c.from('user_settings')
                    .upsert({ user_id: user.id, data: JSON.parse(JSON.stringify(settings || {})) }, { onConflict: 'user_id' })
                    .select('updated_at').single();
                if (error) return { status: 'error', message: friendly(error) };
                return { status: 'success', updatedAt: data && data.updated_at };
            } catch (e) { return { status: 'error', message: friendly(e) }; }
        }
    };
};
