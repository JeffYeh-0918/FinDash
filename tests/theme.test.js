import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { REVERSE, triplet, eachColor, canon } from '../tools/theme_lib.mjs';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = read('index.html'), app = read('css/app.css'), tw = read('css/tailwind.css'), map = read('css/theme-map.css');

// ---- 小工具：解析「.class{decl;decl}」（含一層 @media） ----
const rulesOf = (css) => {
    const out = new Map(); let at = ''; css = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/(@media[^{]+\{)|([^{}]+)\{([^{}]*)\}|(\})/g)) {
        if (m[1]) at = m[1]; else if (m[4]) at = ''; else out.set(at + '|' + m[2].trim(), m[3]);
    }
    return out;
};
const declMap = (body) => Object.fromEntries(body.split(';').filter(Boolean).map(d => { const i = d.indexOf(':'); return [d.slice(0, i).trim(), d.slice(i + 1).trim()]; }));
const darkResolve = (v) => v.replace(/rgb\(var\(--[ct]-([a-z]+-\d+|fg|hoverfg)\)\/([^)]+(?:\([^)]*\))?[^)]*)\)/g, (s, n, a) => {
    const t = n === 'hoverfg' ? '255 255 255' : triplet(n); const [r, g, b] = t.split(' '); return `rgba(${r},${g},${b},${a})`;
}).replace(/rgb\(var\(--[ct]-([a-z]+-\d+|fg|hoverfg)\)\)/g, (s, n) => { const [r, g, b] = (n === 'hoverfg' ? '255 255 255' : triplet(n)).split(' '); return `rgba(${r},${g},${b},1)`; });
const normTw = (v) => v.replace(/rgb\((\d+) (\d+) (\d+)\/(var\([^)]*\)|[\d.]+)\)/g, (s, r, g, b, a) => `rgba(${r},${g},${b},${a})`)
    .replace(/rgba\((\d+),(\d+),(\d+),([\d.]+)\)/g, (s, r, g, b, a) => `rgba(${r},${g},${b},${Number(a)})`)
    .replace(/#([0-9a-f]{6})\b/gi, (s, h) => `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},1)`)
    .replace(/rgb\((\d+) (\d+) (\d+)\)/g, (s, r, g, b) => `rgba(${r},${g},${b},1)`);

test('V27 theme-map.css：每條規則在「深色」代入後，與 tailwind.css 原本的宣告完全相同（深色外觀不變）', () => {
    const orig = rulesOf(tw), over = rulesOf(map);
    assert.ok(over.size > 100, '映射規則太少：' + over.size);
    let checked = 0;
    for (const [key, body] of over) {
        const o = orig.get(key);
        assert.ok(o !== undefined, '原始 tailwind.css 沒有這條規則：' + key);
        const od = declMap(o);
        for (const [k, v] of Object.entries(declMap(body))) {
            if (v.includes('--t-hoverfg')) continue;            // hover 白字（深色＝白）另測
            assert.equal(normTw(darkResolve(v)), normTw(od[k]), `${key} ${k}`);
            checked++;
        }
    }
    assert.ok(checked > 100);
});
test('V27 theme-map.css：tailwind.css 裡所有用到調色盤的顏色規則都有被映射（沒有漏網之魚）', () => {
    const over = rulesOf(map); const missing = [];
    for (const [key, body] of rulesOf(tw)) {
        if (key.includes('|.') === false && !key.startsWith('|')) { /* @media 內也要檢查 */ }
        const hits = [...body.matchAll(/rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/g)].filter(m => !(m[1] === '255' && m[2] === '255' && m[3] === '255') && REVERSE.has(`${m[1]},${m[2]},${m[3]}`));
        const hasProp = /(^|;)(color|background-color|border-color|border-top-color|border-bottom-color|border-left-color|border-right-color|--tw-gradient-from|--tw-gradient-to|--tw-ring-color):/.test(body);
        if (hits.length && hasProp && !over.has(key) && !/^\|?\*|:before|:after|backdrop/.test(key)) missing.push(key);
    }
    assert.deepEqual(missing, []);
});
test('V27 色票：app.css 用到的每個 --c-*／--t-* 都在深色 :root 定義過；亮色也覆寫了整條灰階', () => {
    const used = new Set([...app.matchAll(/var\(--([ct]-[a-z]+-\d+|c-fg|t-hoverfg)\)/g)].map(m => m[1]));
    for (const m of map.matchAll(/var\(--([ct]-[a-z]+-\d+|t-hoverfg)\)/g)) used.add(m[1]);
    for (const m of html.matchAll(/var\(--([ct]-[a-z]+-\d+)\)/g)) used.add(m[1]);
    const root = app.match(/:root \{([\s\S]*?)\n\}/)[1], light = app.match(/:root\[data-theme="light"\] \{([\s\S]*?)\n\}/)[1];
    const missing = [...used].filter(n => !new RegExp('--' + n + ':').test(root));
    assert.deepEqual(missing, [], '深色 :root 沒定義的色票');
    const slate = [...used].filter(n => /^[ct]-slate-/.test(n));
    const miss2 = slate.filter(n => !new RegExp('--' + n + ':').test(light));
    assert.deepEqual(miss2, [], '亮色沒有覆寫的灰階色票（亮色會顯示成深色版的顏色）');
    for (const n of ['--gain', '--loss', '--focus']) assert.ok(new RegExp(n + ':').test(light), '亮色缺 ' + n);
});
test('V27 app.css：不再有調色盤色碼寫死（#fff、純黑陰影、--gain／--loss 的預設值除外）', () => {
    const body = app.replace(/\/\* THEME-TOKENS:BEGIN[\s\S]*?THEME-TOKENS:END \*\//, '');
    const bad = [];
    eachColor(body, (s, c) => {
        if (c.r === 255 && c.g === 255 && c.b === 255 && c.a === 1) return s;
        if (c.r === 0 && c.g === 0 && c.b === 0) return s;
        if (REVERSE.has(`${c.r},${c.g},${c.b}`) && !/^#(ff6b7a|34d399)$/i.test(s)) bad.push(s);
        return s;
    });
    assert.deepEqual(bad, [], '還有寫死的調色盤色碼，請改用 rgb(var(--c-…))／rgb(var(--t-…))');
});
// ---- 對比：亮色文字色在亮色底色上 ≥ 4.5:1 ----
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const lightVal = (n) => { const m = app.match(/:root\[data-theme="light"\] \{([\s\S]*?)\n\}/)[1].match(new RegExp('--' + n + ': (\\d+) (\\d+) (\\d+);')); assert.ok(m, n); return [+m[1], +m[2], +m[3]]; };
test('V27 亮色對比：灰階與強調色文字在奶油底（slate-900／950）與卡片（slate-850）上 ≥ 4.5:1', () => {
    const bgs = ['c-slate-900', 'c-slate-950', 'c-slate-850'].map(lightVal);
    const texts = ['t-slate-500', 't-slate-100', 't-slate-200', 't-slate-300', 't-slate-400', 't-emerald-400', 't-rose-400', 't-indigo-400', 't-amber-400', 't-sky-400', 't-teal-400', 't-emerald-300', 't-rose-300', 't-indigo-300', 't-amber-300', 't-sky-300'];
    const low = [];
    for (const t of texts) { if (!new RegExp('--' + t + ':').test(app.match(/:root\[data-theme="light"\] \{([\s\S]*?)\n\}/)[1])) continue; for (const b of bgs) { const r = ratio(lightVal(t), b); if (r < 4.5) low.push(`${t} ${r.toFixed(2)}`); } }
    assert.deepEqual(low, []);
});
// ---- 啟動腳本（在假瀏覽器環境執行）----
const boot = (store, prefersLight) => {
    const listeners = {}; const attrs = {}; let metaContent = '';
    const meta = { set content(v) { metaContent = v; }, get content() { return metaContent; } };
    const win = {
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
        matchMedia: () => ({ matches: prefersLight, addEventListener: (e, f) => { listeners[e] = f; } }),
        dispatchEvent: (e) => { (win._ev = win._ev || []).push(e.detail); }, CustomEvent: class { constructor(n, o) { this.detail = o.detail; } },
    };
    const link = { href: 'icons/favicon-64.png', getAttribute(k) { return this[k]; }, setAttribute(k, v) { this[k] = v; } };
    const doc = { documentElement: { setAttribute: (k, v) => { attrs[k] = v; }, classList: { toggle: (c, on) => { attrs['class:' + c] = on; } } }, querySelector: (sel) => (/^link/.test(sel) ? link : meta), createElement: () => meta, head: { appendChild() {} } };
    const ctx = { window: win, document: doc, localStorage: win.localStorage, matchMedia: win.matchMedia, CustomEvent: win.CustomEvent };
    vm.runInNewContext(read('js/theme-boot.js'), ctx);
    return { win, attrs, meta: () => metaContent, icon: () => link.href, listeners, FdTheme: win.FdTheme };
};
test('V27 theme-boot：預設深色；偏好 light／dark／system 正確解析並寫入 data-theme 與 theme-color', () => {
    let b = boot({}, false);
    assert.equal(b.FdTheme.DEFAULT, 'system');                     // 第一次開啟＝跟隨系統
    assert.equal(b.attrs['data-theme'], 'dark'); assert.equal(b.meta(), '#0f172a');
    b = boot({}, true); assert.equal(b.attrs['data-theme'], 'light');
    b = boot({ 'findash.theme': 'light' }, false); assert.equal(b.attrs['data-theme'], 'light'); assert.equal(b.meta(), '#faf3e6'); assert.equal(b.icon(), 'icons/favicon-light-64.png');   // 暖色：橘色分頁圖示
    b = boot({ 'findash.theme': 'dark' }, true); assert.equal(b.icon(), 'icons/favicon-64.png');   // 深色：綠色分頁圖示 assert.equal(b.attrs['class:dark'], false);
    b = boot({ 'findash.theme': 'system' }, true); assert.equal(b.attrs['data-theme'], 'light');
    b = boot({ 'findash.theme': 'system' }, false); assert.equal(b.attrs['data-theme'], 'dark');
    b = boot({ 'findash.theme': '亂寫' }, true); assert.equal(b.attrs['data-theme'], 'light');         // 壞值退回預設（跟隨系統）
});
test('V27 theme-boot：set() 會存檔、套用並通知；跟隨系統時系統主題改變會通知', () => {
    const store = {}; const b = boot(store, false);
    b.FdTheme.set('light');
    assert.equal(store['findash.theme'], 'light'); assert.equal(b.attrs['data-theme'], 'light'); assert.deepEqual(b.win._ev, ['light']);
    b.FdTheme.set('system'); assert.equal(b.attrs['data-theme'], 'dark');
    b.listeners.change(); assert.equal(b.win._ev.length, 3);
});
test('V27 接線：啟動腳本在 CSS 之前、theme-map 在 tailwind 與 app.css 之間、外觀切換元件與模組都已接上', () => {
    const i = (s) => html.indexOf(s);
    assert.ok(i('js/theme-boot.js') > 0 && i('js/theme-boot.js') < i('css/tailwind.css'), '啟動腳本要在 CSS 之前');
    assert.ok(i('css/tailwind.css') < i('css/theme-map.css') && i('css/theme-map.css') < i('css/app.css'), '載入順序：tailwind → theme-map → app');
    assert.match(html, /"\.\/js\/features\/theme\.js": "\.\/js\/features\/theme\.js\?v=\d+"/);
    assert.match(html, /Object\.assign\(ctx, useTheme\(ctx\)\)/);
    for (const m of ['themeResolved', 'toggleTheme']) assert.ok(html.includes(`'${m}'`), m + ' 不在 TEMPLATE_MEMBERS');
    assert.equal((html.match(/class="fd-theme-switch"/g) || []).length, 2);           // 側欄與手機面板各一個日／夜開關
    assert.equal((html.match(/role="switch"/g) || []).length >= 2, true);
});

test('V27.2 亮色資料色：類別色票全部有大地色對應；自訂色往暖褐靠；深色原樣', async () => {
    const { themedHex, LIGHT_HEX } = await import('../js/logic/palette.js');
    const led = await import('../js/logic/ledger.js');
    const all = new Set([...Object.values(led.DEFAULT_CATEGORY_COLORS), ...led.EXTRA_PALETTE, ...led.COLOR_CHOICES]);
    const miss = [...all].filter(h => !LIGHT_HEX[h.toLowerCase()]);
    assert.deepEqual(miss, [], '這些色票沒有亮色對應');
    assert.equal(themedHex('#6366f1', false), '#6366f1');
    assert.equal(themedHex('#6366f1', true), '#5b8db8');
    const c = themedHex('#123456', true); assert.match(c, /^#[0-9a-f]{6}$/); assert.notEqual(c, '#123456');
    assert.equal(themedHex('bad', true), 'bad');
});
test('V27.2 切換按鈕全部是膠囊型（fd-seg／fd-seg2）；亮色主按鈕是陶土橘', () => {
    for (const re of [/\.fd-seg \{[^}]*border-radius: 999px/, /\.fd-seg button \{[^}]*border-radius: 999px/, /\.fd-seg2 \{[^}]*border-radius: 999px/, /\.fd-seg2::before \{[^}]*border-radius: 999px/]) assert.match(app, re);
    const light = app.match(/:root\[data-theme="light"\] \{([\s\S]*?)\n\}/)[1];
    assert.match(light, /--c-emerald-700: 180 83 47;/);           // 主按鈕（記收支）＝陶土橘
    assert.match(light, /--c-indigo-600: 40 105 131;/);           // 記股票＝松石藍（Rosé Pine Dawn 的 pine）
    assert.ok(!/#fde68a/i.test(html), '賣出圖示的淺黃字色要走色票，亮色才看得到');
});

test('V27.4 接線：日／夜開關點哪裡都切換、設定色票亮色顯示暖色、側欄圖示亮色統一', async () => {
    assert.equal((html.match(/@click\.stop="onThemeClick\(\$event\)"/g) || []).length, 2);
    for (const m of ['onThemeClick', 'swatchColor', 'themeKnob']) assert.ok(html.includes(`'${m}'`), m + ' 不在 TEMPLATE_MEMBERS');
    assert.equal((html.match(/:aria-checked="themeKnob === 'dark'"/g) || []).length, 2);   // 開關看「滑塊」狀態（點擊當下就動）
    assert.match(app, /:root\[data-theme="light"\] \.fd-tool > svg/);
    const th = read('js/features/theme.js');
    assert.match(th, /const onThemeClick = \(\) => toggleTheme\(\);/);              // 一般開關：點哪裡都切換
    assert.ok(!/clientX/.test(th), '不再依點擊位置判斷');
    assert.match(th, /THEME_APPLY_DELAY = 220/);                                       // 滑塊先動，整頁 220ms 後才換色
    const { inkOf } = await import('../js/logic/palette.js');
    assert.notEqual(inkOf('#5b8db8'), '#5b8db8');
    assert.match(read('js/features/motion.js'), /\}, true\);\s+\/\/ capture/);
});
test('V27.4c：按下只預告一小段（不是整段）、手機底部導覽不做預告、深色月亮＝深黃', () => {
    assert.match(app, /\.fd-seg2:has\(> button:nth-child\(2\):active\) \{ --j: 1; --ext: var\(--ext-press\); \}/);
    assert.match(app, /var\(--ext\) \* clamp\(0, var\(--i\) - var\(--j\), 1\)/);
    assert.ok(!/min\(var\(--i\), var\(--j\)\)/.test(app), '不再把滑塊拉到按下位置');
    assert.ok(!/\.fd-bottom:has\(> \.fd-bn-item/.test(app), '手機底部導覽不做按下預告');
    assert.match(app, /\.fd-theme-switch\[aria-checked="true"\] \.fd-theme-ic\.is-moon \{ color: #b8860b; \}/);
    assert.match(app, /\.fd-theme-switch\[aria-checked="true"\]:active \.fd-theme-knob \{ left: 23px; \}/);
});
test('V27.4c：導覽點擊指示條先動、換頁晚兩個畫面；信用卡／月份依方向滑動', () => {
    const nav = read('js/features/nav.js');
    assert.match(nav, /const navGo = /); assert.match(nav, /requestAnimationFrame\(\(\) => requestAnimationFrame/);
    assert.equal((html.match(/@click="navGo\(/g) || []).length, 8);
    assert.match(html, /'--ni': navVisual/);
    assert.match(html, /<div class="fd-cs-box" :data-slide="cardSlide"><Transition name="fd-cs" mode="out-in"><div :key="cardOffset"/);
    assert.match(html, /@click="goCardOlder\(\)"/); assert.match(html, /@click="goCardNewer\(\)"/);
    const lv = read('js/features/ledger-view.js');
    assert.match(lv, /goCardOlder = \(\) => \{ cardSlide\.value = 'prev'; cardOffset\.value\+\+; \}/);   // 方向先設、再換期別
    for (const [a, b] of [['next', 'translateX\\(-40px\\)'], ['prev', 'translateX\\(40px\\)']]) assert.match(app, new RegExp('\\[data-slide="' + a + '"\\] \\.fd-cs-leave-to \\{ transform: ' + b));
    assert.match(read('js/features/motion.js'), /n > o \? 'r' : 'l'/);               // 往較新月份＝新內容從右邊進來
    assert.ok(!/data-fd-refresh="card"/.test(html));
});
test('V27.4c：自製下拉（v-fd-select）接到 12 個原生 select；篩選下拉走 MultiSelect 的 CSS transition；V27.5f 起已沒有任何 fd-dd', async () => {
    assert.equal((html.match(/<select\b[^>]*v-fd-select>/g) || []).length, 12);
    assert.match(html, /\.directive\('fd-select', FdSelect\)/);
    assert.match(html, /class="fd-ms-pop absolute left-0 top-full/);
    assert.ok(!/<Transition name="fd-ms">/.test(html), 'MultiSelect 不再用 v-if + Transition（開關都走同一套 CSS transition）');
    assert.ok(!/fd-dd/.test(app) && !/fd-dd/.test(html), '.fd-dd-* 已清除，不得再出現');
    assert.match(app, /\.fd-ms-pop\.is-open \{ clip-path: inset\(0 -24px -40px -24px round \.75rem\); opacity: 1; visibility: visible;/);
    assert.match(app, /\.fd-ms-pop \{ clip-path: inset\(0 -24px 100% -24px round \.75rem\);[^}]*transition: clip-path \.22s var\(--ease-menu\)/);   // 關也是減速曲線（方向相反）
    assert.match(app, /\.fd-sel-pop\.is-open\.is-settled \{ clip-path: none; \}/);
    const { nextIndex } = await import('../js/features/fd-select.js');
    assert.equal(nextIndex(0, 'ArrowDown', [false, false, false]), 1);
    assert.equal(nextIndex(2, 'ArrowDown', [false, false, false]), 0);          // 到底回頭
    assert.equal(nextIndex(0, 'ArrowUp', [false, false, false]), 2);
    assert.equal(nextIndex(0, 'ArrowDown', [false, true, false]), 2);           // 跳過 disabled
    assert.equal(nextIndex(1, 'Home', [true, false, false]), 1);
    assert.equal(nextIndex(0, 'End', [false, false, true]), 1);
    assert.equal(nextIndex(0, 'ArrowDown', []), -1);
});

test('V27.5b：長按預告只長 8px（小於按鈕左右內距 12px，不會蓋到另一個選項的文字）', () => {
    assert.ok(!/--ext: 14px/.test(app));
    assert.match(app, /\.fd-seg2 > button \{[^}]*padding: \.25rem \.75rem;/);       // 內距 .75rem＝12px
});

test('V27.5c：電腦版長按預告 8px、觸控／窄螢幕依格子寬度（10～28px）；頂欄手機與桌面都有眼睛；版本 V27.7', () => {
    assert.match(app, /\.fd-seg2 \{ --ext-press: 8px; \}/);
    assert.match(app, /@media \(pointer: coarse\), \(max-width: 640px\) \{ \.fd-seg2 \{ --ext-press: clamp\(10px, calc\(\(100% - 2 \* var\(--pad\)\) \/ var\(--n\) \* \.2\), 28px\); \} \}/);
    assert.equal((html.match(/@click="toggleHideAmt\(\)"/g) || []).length, 2);      // 手機頂欄（fd-mhead）＋桌面頂欄
    assert.match(html, /var APP = 'V27\.7'/);
    const header = html.slice(html.indexOf('<header class="fd-top">'), html.indexOf('</header>'));
    assert.ok(header.indexOf('toggleHideAmt()', header.indexOf('fd-mrow2') + 1) > 0);
    const desktop = header.slice(header.lastIndexOf('<div class="fd-top-sp"></div>'));
    assert.ok(desktop.includes('toggleHideAmt()'), '桌面頂欄要有眼睛按鈕');
});
test('V27.5c 圖表：切換主題／隱藏金額立刻換色（update none，不播漸變）；甜甜圈 hover 顯示在圓心、關掉會蓋住圓心的提示框；圖例欄位對齊', () => {
    const ch = read('js/features/charts.js'), th = read('js/features/theme.js'), up = read('js/logic/chart-upsert.js');
    assert.match(ch, /opts\.instant === true \? 'none' : undefined/);
    assert.equal((ch.match(/\}, Chart, mode\);/g) || []).length, 4);
    assert.match(ch, /watch\(hideAmt, \(\) => nextTick\(\(\) => renderCharts\(\{ instant: true \}\)\)\)/);
    assert.match(th, /ctx\.renderCharts\(\{ instant: true \}\)/); assert.ok(!/setTimeout\(\(\) => nextTick/.test(th), '不再延遲 380ms 重畫');
    assert.match(up, /prev\.update\(mode\)/);
    assert.match(ch, /tooltip: \{ enabled: false \}/); assert.match(ch, /hoverLines/); assert.match(ch, /allocHover\.value = /);
    assert.match(ch, /grace: '12%'/);                                  // 損益圖上下留白，數字不壓到刻度文字
    assert.match(app, /\.fd-alloc-legend li \{ display: contents; \}/);
});

test('V27.5d：隱藏金額時股數、平均成本、已領股息也遮；手機頂欄不換行；圖例離甜甜圈更遠', () => {
    assert.match(html, /\{\{ hideAmt \? '\*\*\*\*' : holding\.shares\.toLocaleString\(\) \}\} 股/);
    assert.match(html, /\$ \{\{ hideAmt \? '\*\*\*\*' : holding\.avgCost\.toFixed\(2\) \}\}/);
    assert.match(html, /已領股息 \{\{ hideAmt \? '\$ \*\*\*\*' : formatCurrency\(holding\.dividends\) \}\}/);
    assert.match(app, /\.fd-mrow2 \{ flex-wrap: nowrap; \}/);
    assert.match(app, /@container \(min-width: 500px\) \{ \.fd-alloc \{ flex-direction: row; gap: 3rem; \}/);
    const ch = read('js/features/charts.js');
    assert.ok(!/chartZero/.test(ch), '損益圖 0 線與其他格線相同');
});

test('V27.5e：下拉開／關同一條減速曲線；手機月份選擇器寬度固定、文字置中、≤480px 短寫法', () => {
    assert.match(app, /:root \{ --ease-menu: cubic-bezier\(\.25, \.46, \.45, \.94\); \}/);
    assert.ok(!/cubic-bezier\(\.4, 0, 1, 1\)[^;]*;[^}]*visibility 0s linear/.test(app), '多選下拉關閉不再用 ease-in');
    assert.match(app, /\.fd-sel-pop:not\(\.is-open\) \{ transition: clip-path \.22s var\(--ease-menu\), opacity \.2s ease-out;/);
    assert.match(app, /\.fd-mrow2 \.fd-month-text \{ display: block; flex: none; width: 7\.25rem; padding: 0; text-align: center; \}/);
    assert.match(app, /@media \(max-width: 480px\) \{\s+\.fd-mrow2 \.fd-mt-long \{ display: none; \}/);
    assert.equal((html.match(/class="fd-mt-short"/g) || []).length, 1);                 // 只有手機頂欄有短寫法
    assert.match(read('js/features/fd-select.js'), /setTimeout\(\(\) => p\.remove\(\), 260\)/);
});
