// V27.7 9-6 PWA：manifest、圖示、Service Worker（省電原則）、離線記帳與連線後同步
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createSyncEngine } from '../js/data/sync.js';

const rootUrl = (p) => new URL('../' + p, import.meta.url);
const read = (p) => fs.readFileSync(rootUrl(p), 'utf8');
const html = read('index.html');
const swSrc = read('sw.js');
const manifest = JSON.parse(read('manifest.webmanifest'));
const pngSize = (p) => { const b = fs.readFileSync(rootUrl(p)); assert.equal(b.slice(1, 4).toString(), 'PNG'); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test('manifest：可安裝所需欄位（獨立視窗、相對路徑、圖示含 maskable）', () => {
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, './'); assert.equal(manifest.scope, './');   // GitHub Pages 子路徑也能用
    assert.ok(manifest.name && manifest.short_name);
    for (const i of manifest.icons) assert.ok(!i.src.startsWith('/'), '圖示用相對路徑：' + i.src);
    const has = (size, purpose) => manifest.icons.some((i) => i.sizes === size && i.purpose === purpose);
    assert.ok(has('192x192', 'any') && has('512x512', 'any') && has('512x512', 'maskable'));
});

test('圖示檔存在且尺寸正確', () => {
    assert.deepEqual(pngSize('icons/icon-192.png'), [192, 192]);
    assert.deepEqual(pngSize('icons/icon-512.png'), [512, 512]);
    assert.deepEqual(pngSize('icons/icon-maskable-512.png'), [512, 512]);
    assert.deepEqual(pngSize('icons/apple-touch-icon.png'), [180, 180]);
});

test('index.html：連到 manifest、圖示與 iOS 設定，並註冊 sw.js（只在 https／localhost）', () => {
    for (const s of ['rel="manifest" href="manifest.webmanifest"', 'rel="apple-touch-icon" href="icons/apple-touch-icon.png"', 'apple-mobile-web-app-capable', 'name="theme-color"']) assert.ok(html.includes(s), s);
    assert.ok(html.includes("navigator.serviceWorker.register('./sw.js')"));
    assert.ok(/location\.protocol !== 'https:' && location\.hostname !== 'localhost'/.test(html));
});

test('sw.js 省電原則：不推播、不背景同步、不定時喚醒、不攔截 API', () => {
    assert.ok(!/addEventListener\(\s*['"](push|sync|periodicsync|notificationclick)['"]/.test(swSrc), '不可有 push／sync／periodicsync 處理');
    assert.ok(!/setInterval|periodicSync|registration\.sync|pushManager/.test(swSrc));
    assert.ok(!swSrc.includes('script.google.com'), '不特別處理 GAS；其他網域一律不攔截');
    assert.ok(/其他網域.*不攔截/.test(swSrc));
    assert.ok(!/skipWaiting\(\)[^}]*install/.test(swSrc) && !/addEventListener\('install'[\s\S]{0,1500}self\.skipWaiting\(\)/.test(swSrc.split("addEventListener('activate'")[0]), '安裝時不自動換版');
    assert.ok(swSrc.includes("event.data.type === 'SKIP_WAITING'"));
});

const loadSw = () => {
    const self = { __fdSwTest: null, addEventListener() {}, registration: { scope: 'https://u.github.io/app/' }, location: { origin: 'https://u.github.io' } };
    vm.runInNewContext(swSrc, { self, URL, Set, JSON, Object, Promise, console });
    return self.__fdSwTest;
};

test('sw.js：從 index.html 自動找出離線開啟所需的全部檔案（含 importmap、CDN、manifest）', () => {
    const { extractShellUrls, VERSION } = loadSw();
    assert.match(VERSION, /^findash-v\d+\.\d+-\d+$/);
    const urls = extractShellUrls(html, 'https://u.github.io/app/');
    const must = ['https://u.github.io/app/', 'https://u.github.io/app/index.html', 'https://u.github.io/app/manifest.webmanifest', 'https://u.github.io/app/icons/apple-touch-icon.png',
        'https://u.github.io/app/css/app.css?v=' + html.match(/css\/app\.css\?v=(\d+)/)[1], 'https://unpkg.com/vue@3.5.44/dist/vue.global.prod.js',
        'https://u.github.io/app/js/data/sync.js?v=' + html.match(/"\.\/js\/data\/sync\.js": "\.\/js\/data\/sync\.js\?v=(\d+)"/)[1]];
    for (const m of must) assert.ok(urls.includes(m), '少了 ' + m);
    // importmap 裡每一個模組都要在清單內
    const imports = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
    for (const v of Object.values(imports)) assert.ok(urls.includes(new URL(v, 'https://u.github.io/app/').href), v);
    assert.ok(!urls.some((u) => u.includes('#')));
    const icons = loadSw().extractManifestUrls(manifest, 'https://u.github.io/app/manifest.webmanifest');
    assert.deepEqual(icons, ['https://u.github.io/app/icons/icon-192.png', 'https://u.github.io/app/icons/icon-512.png', 'https://u.github.io/app/icons/icon-maskable-512.png']);
});

// ---- 離線記帳、連線後同步 ----
const memStorage = (init = {}) => { const s = { ...init }; return { getItem: (k) => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); }, removeItem: (k) => { delete s[k]; }, _s: s }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const build = ({ online, storage = memStorage({ findash_cloud_rev_v1: '4' }) }) => {
    const calls = { push: [], fetch: 0, states: [], failures: 0 };
    const net = { online };
    const engine = createSyncEngine({
        api: { pushAll: async (u, a) => { calls.push.push(a); return { status: 'success', rev: 5 }; }, fetchAll: async () => { calls.fetch++; return { status: 'success', rev: 5, expenses: [{ id: 1 }], stockTrades: [], settings: {} }; } },
        storage, getUrl: () => 'https://x/exec', getData: () => ({ expenses: [{ id: 1 }], settings: {}, stockTrades: [] }), debounceMs: 5, retryMs: 5, isOnline: () => net.online,
        hooks: { onState: (s) => calls.states.push(s), onFailure: () => { calls.failures++; } }
    });
    return { engine, calls, net, storage };
};

test('離線記帳：修改存本機並標記未同步，不發出任何網路請求、不顯示失敗', async () => {
    const { engine, calls, storage } = build({ online: false });
    engine.markEdited(); engine.markEdited();
    await sleep(30);
    assert.equal(engine.isDirty(), true); assert.equal(storage._s.findash_dirty_v1, '1');
    assert.equal(calls.push.length, 0); assert.equal(calls.fetch, 0); assert.equal(calls.failures, 0);
    assert.equal(calls.states.at(-1), 'offline');
});

test('離線時手動同步：回傳 offline、不連網；重新開啟時狀態是離線（未同步標記還在）', async () => {
    const { engine, calls } = build({ online: false });
    assert.equal(await engine.syncFromCloud({ silent: false }), 'offline');
    assert.equal(calls.fetch, 0);
    const again = build({ online: false, storage: memStorage({ findash_cloud_rev_v1: '4', findash_dirty_v1: '1' }) });
    assert.equal(again.engine.initialState(), 'offline'); assert.equal(again.engine.isDirty(), true);
});

test('恢復連線：先上傳離線期間的修改（帶原本的版本），再拉取；之後不再是未同步', async () => {
    const { engine, calls, net } = build({ online: false });
    engine.markEdited(); await sleep(20);
    net.online = true;
    assert.equal(await engine.syncFromCloud({ silent: true }), 'synced');
    assert.equal(calls.push.length, 1); assert.equal(calls.push[0].baseRev, 4);
    assert.equal(calls.fetch, 1); assert.equal(engine.isDirty(), false);
});

test('markOffline：瀏覽器回報斷線時把狀態換成離線', () => {
    const { engine, calls } = build({ online: true });
    engine.markOffline(); assert.equal(calls.states.at(-1), 'offline');
});

test('離線徽章與提示文字、彈窗自我修復不再輪詢', () => {
    const ui = read('js/features/sync-ui.js'); const modals = read('js/features/modals.js');
    assert.ok(ui.includes("offline:  { text: '離線・已存本機'") && ui.includes("isOnline: () =>") && ui.includes("window.addEventListener('offline'"));
    assert.ok(!/setInterval\(heal/.test(modals) && modals.includes("'transitionend', 'animationend', 'visibilitychange'"));
});

test('每一個 js 模組都登記在 importmap（才有 ?v= 版本、才會被預先快取以離線開啟）', () => {
    const imports = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
    const walk = (dir) => fs.readdirSync(rootUrl(dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir + '/' + e.name) : [dir + '/' + e.name]));
    const files = walk('js').filter((f) => f.endsWith('.js') && f !== 'js/theme-boot.js');
    const missing = files.filter((f) => !('./' + f in imports));
    assert.deepEqual(missing, []);
    assert.ok(html.includes('src="js/theme-boot.js'));
});

test('分頁圖示隨主題切換（深色＝綠、暖色＝橘），兩個圖示都預先快取', () => {
    const boot = read('js/theme-boot.js');
    assert.ok(boot.includes("dark: 'icons/favicon-64.png', light: 'icons/favicon-light-64.png'") && boot.includes("link[rel=\"icon\"]"));
    assert.deepEqual(pngSize('icons/favicon-light-64.png'), [64, 64]);
    const { extractShellUrls } = loadSw();
    const urls = extractShellUrls(html, 'https://u.github.io/app/');
    assert.ok(urls.includes('https://u.github.io/app/icons/favicon-64.png') && urls.includes('https://u.github.io/app/icons/favicon-light-64.png'));
});
