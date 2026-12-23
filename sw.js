/* FinDash Service Worker：「離線可開啟」的快取，加上信用卡繳款提醒的推播顯示。
   省電原則（務必保留）：
   - 只處理兩種事件：push（雲端送來繳款提醒時顯示通知）與 notificationclick（點通知開啟 App）；沒有背景同步（sync／periodicsync）、定時喚醒，其餘時間只在頁面發出請求時才被喚醒，閒置時零成本。
   - push 收到就一定要顯示通知（iPhone 的規定：不顯示會被撤銷通知權限）。
   - 不攔截 Google Apps Script、報價等 API：同步與報價一定走網路，離線時由程式本身處理（離線記帳、連線後再同步）。
   更新方式：改了任何檔案就把 VERSION 加 1；新版會先在背景安裝，使用者在畫面上按「立即更新」才切換。 */
const VERSION = 'findash-v27.7-29';
const CDN_HOSTS = ['unpkg.com', 'cdn.jsdelivr.net'];   // 網址內含固定版本號，內容不會變：快取優先
const NETWORK_TIMEOUT_MS = 4000;

// 從 index.html 找出離線開啟所需的全部檔案（腳本、樣式、importmap 內的模組、manifest、圖示）
const extractShellUrls = (html, base) => {
    const out = new Set();
    const add = (u) => {
        if (!u || /^(data:|mailto:|javascript:|#)/i.test(u)) return;
        try { const x = new URL(u, base); x.hash = ''; out.add(x.href); } catch (e) { /* 略過無法解析的網址 */ }
    };
    for (const m of html.matchAll(/<(?:script|link|img)\b[^>]*?\s(?:src|href)="([^"]+)"/g)) add(m[1]);
    const map = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
    if (map) { try { Object.values(JSON.parse(map[1]).imports || {}).forEach(add); } catch (e) { /* importmap 解析失敗就只用其他來源 */ } }
    add('./'); add('./index.html');
    add('./icons/favicon-light-64.png');   // 分頁圖示會隨主題切換，另一個主題的圖示也要先存起來
    add('./icons/badge-96.png');          // 通知的狀態列小圖示（只有推播時才用到，index.html 不會引用）
    return [...out];
};

// manifest 裡的圖示（index.html 不會直接引用）也要先存起來，安裝後離線才有圖示
const extractManifestUrls = (manifest, base) => (manifest && Array.isArray(manifest.icons) ? manifest.icons : []).map((i) => { try { return new URL(i.src, base).href; } catch (e) { return null; } }).filter(Boolean);

const samePathOtherQuery = async (cache, url) => {   // 同一個檔案的舊 ?v= 版本不留著
    const u = new URL(url);
    for (const k of await cache.keys()) {
        const x = new URL(k.url);
        if (x.origin === u.origin && x.pathname === u.pathname && x.search !== u.search) await cache.delete(k);
    }
};

const networkFirst = async (req) => {
    const cache = await caches.open(VERSION);
    try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), NETWORK_TIMEOUT_MS);
        const res = await fetch(req, { signal: ctl.signal });
        clearTimeout(timer);
        if (res && res.status === 200) { await samePathOtherQuery(cache, req.url); await cache.put(req, res.clone()); }
        return res;
    } catch (e) {
        const hit = (await cache.match(req)) || (await cache.match(req, { ignoreSearch: true }))
            || (req.mode === 'navigate' ? (await cache.match('./index.html', { ignoreSearch: true })) || (await cache.match('./')) : null);
        if (hit) return hit;
        throw e;
    }
};

const cacheFirst = async (req) => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res && (res.status === 200 || res.type === 'opaque')) await cache.put(req, res.clone());
    return res;
};

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(VERSION);
        const res = await fetch('./index.html', { cache: 'no-cache' });
        const html = await res.clone().text();
        await cache.put('./index.html', res);
        const urls = extractShellUrls(html, self.registration.scope).filter((u) => !u.endsWith('/index.html'));
        try {
            const mUrl = new URL('./manifest.webmanifest', self.registration.scope).href;
            const mr = await fetch(mUrl, { cache: 'no-cache' });
            if (mr && mr.status === 200) extractManifestUrls(await mr.clone().json(), mUrl).forEach((u) => { if (!urls.includes(u)) urls.push(u); });
        } catch (e) { /* 沒有 manifest 也不影響安裝 */ }
        await Promise.all(urls.map(async (u) => {
            try {
                const r = await fetch(u, { cache: 'no-cache', mode: new URL(u).origin === self.location.origin ? 'same-origin' : 'cors' });
                if (r && r.status === 200) await cache.put(u, r);
            } catch (e) { /* 單一檔案失敗不影響安裝；之後線上載入時會補進快取 */ }
        }));
        // 不呼叫 skipWaiting：等使用者在畫面上按「立即更新」，避免輸入到一半被換版
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        for (const k of await caches.keys()) if (k.startsWith('findash-') && k !== VERSION) await caches.delete(k);
    })());
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return;
    if (url.origin === self.location.origin) { event.respondWith(networkFirst(req)); return; }
    if (CDN_HOSTS.includes(url.hostname)) { event.respondWith(cacheFirst(req)); return; }
    // 其他網域（Google Apps Script、報價來源…）不攔截
});

// 雲端推播（V27.7.7f）：內容由 Edge Function card-due-push 決定，不含金額
self.addEventListener('push', (event) => {
    let d = {};
    try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
    event.waitUntil(self.registration.showNotification(d.title || '信用卡繳款提醒', {
        body: d.body || '', tag: d.tag || 'findash-card-due', renotify: true, icon: './icons/icon-192.png', badge: './icons/badge-96.png', data: { url: d.url || './' }
    }));
});
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil((async () => {
        const target = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
        const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const c of wins) { if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus(); }
        return self.clients.openWindow(target);
    })());
});

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

if (typeof self.__fdSwTest !== 'undefined') self.__fdSwTest = { extractShellUrls, extractManifestUrls, VERSION, CDN_HOSTS };
