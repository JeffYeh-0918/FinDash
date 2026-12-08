// stage5 後續：開場動畫、匯入階段的捲動與選單、初始化按鈕文字、暖色版配色、導覽按鈕對比
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SPLASH_MS, SPOT_AFTER_SPLASH_MS, SPOT_DELAY_MS } from '../js/logic/guide.js';
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = read('index.html'), css = read('css/app.css'), su = read('js/features/settings-ui.js');

test('開場動畫：新使用者（含初始化後）先播，淡出後停一下才出現聚光燈；減少動態效果時略過', () => {
    assert.ok(SPLASH_MS >= 1200 && SPLASH_MS <= 2500 && SPOT_AFTER_SPLASH_MS >= 400 && SPOT_AFTER_SPLASH_MS <= 1200 && SPOT_DELAY_MS === 2500);
    assert.ok(su.includes('showSplash.value = true;') && su.includes('}, SPLASH_MS + SPOT_AFTER_SPLASH_MS);'));
    assert.ok(su.includes("matchMedia('(prefers-reduced-motion: reduce)')"));
    assert.match(html, /<div v-if="showSplash" class="fd-splash" role="status"/);
    assert.ok(html.indexOf('class="fd-splash"') < html.indexOf('class="fd-spot"'), '開場動畫在聚光燈之前');
    assert.match(css, /\.fd-splash \{[^}]*z-index: 90/);
    assert.match(css, /\.fd-splash-leave-active \{ transition: opacity \.5s ease/);
    assert.match(css, /\.fd-splash-mark\.fd-logo-mark, \.fd-splash-name, \.fd-splash-sub, \.fd-splash-bar > i \{ animation: none; \}/);
});

test('匯入階段：匯入說明視窗開著時框框位置保留（回來是捲動不是重新聚焦）；選單被收起時自動打開；逐格捲動', () => {
    assert.ok(su.includes("if (!tgt) { if (spotMode.value !== 'import') spotRing = null; }"));
    assert.ok(su.includes("id === 'tools' && spotMode.value === 'import' && spotFind('tools')"));
    assert.ok(su.includes("ctx.activeDropdown.value = 'tools'"));
    assert.ok(su.includes('copy: spotCopy(cands[0], \'import\')') && su.includes('busy: true, card:'));
    assert.ok(su.includes('const spotNudge = (box, delta) => {') && !su.includes("behavior: 'smooth'"), '不再用 smooth 捲動與 1 秒補正');
    assert.ok(su.includes('++spotStuck < 10'), '捲到盡頭不會卡住');
    // 逐格捲動的數學：每格靠近一部分、一定會收斂、不會超過目標
    const run = (delta0, dt = 16) => { let d = delta0, n = 0; while (Math.abs(d) > 1.5 && n < 400) { const k = 1 - Math.exp(-dt / 110); let step = d * k; if (Math.abs(step) < 1) step = d > 0 ? 1 : -1; if (Math.abs(step) > Math.abs(d)) step = d; d -= step; n++; } return n; };
    assert.ok(run(600) < 120 && run(-600) < 120 && run(3) <= 3, '約 1~2 秒內到位');
});

test('初始化按鈕文字隨選擇的範圍改變', () => {
    assert.ok(su.includes("const RESET_LABELS = { data: '確定清除資料', settings: '確定還原設定', all: '確定初始化' };"));
    assert.ok(html.includes('{{ resetActionLabel }}</button>') && !html.includes('disabled:cursor-not-allowed">確定初始化</button>'));
});

test('暖色版配色與導覽按鈕對比', () => {
    assert.match(css, /:root\[data-theme="light"\] \.fd-empty-btn \{ background: rgb\(180 83 47 \/ \.1\); \}/);
    assert.match(css, /:root\[data-theme="light"\] \.fd-link-accent \{ color: var\(--accent-text\); \}/);
    assert.ok((html.match(/text-emerald-400 fd-link-accent hover:underline/g) || []).length >= 4, '「＋ 新增」連結');
    assert.match(css, /\.fd-guide-btn\.is-primary \{[^}]*background: rgb\(var\(--g-solid\)\); color: #fff;/, '導覽主按鈕：實心底＋白字');
    assert.match(css, /\.fd-guide-panel \{[^}]*background: rgb\(var\(--c-slate-800\) \/ \.92\)/, '說明卡比外層更明顯');
});
