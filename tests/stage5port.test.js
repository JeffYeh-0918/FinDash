// 從 stage5b 移植到 stage4h 的四項：呼吸外框、項目對照列排版、彈窗卡片高度與圓角底部、聚光燈出現時回到頂端
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = read('index.html'), css = read('css/app.css'), su = read('js/features/settings-ui.js');

test('聚光燈外框呼吸（框線外圈往外擴散），並尊重「減少動態效果」', () => {
    assert.match(css, /\.fd-spot-ring::after \{[^}]*animation: fd-spot-breath 1\.6s ease-out infinite/);
    assert.match(css, /@keyframes fd-spot-breath \{ 0% \{ box-shadow: 0 0 0 0 rgb\(var\(--g-hi\) \/ \.55\); \}/);
    assert.ok(css.includes('.fd-spot-card, .fd-spot-ring::after { animation: none; }'));
});

test('項目對照列：名稱｜幾項 ▾｜屬性下拉', () => {
    const i = html.indexOf('class="fd-acc-main" @click="openCat = openCat');
    const row = html.slice(i, html.indexOf('<div v-if="openCat === cat" class="fd-acc-body">', i));
    const iName = row.indexOf('fd-acc-name'), iCount = row.indexOf('fd-acc-count'), iChev = row.indexOf('fd-acc-chevd'), iSel = row.indexOf('<select');
    assert.ok(iName > 0 && iName < iCount && iCount < iChev && iChev < iSel, '順序：名稱 → 幾項 → ▾ → 屬性下拉');
    assert.ok(!row.includes('fd-acc-tog'), '舊的右側「項數 ›」按鈕已合併進左邊的列按鈕');
    assert.match(css, /\.fd-acc-main \.fd-acc-count \{ flex: none; margin-left: auto;/);
    assert.match(css, /\.fd-acc-item\.is-open \.fd-acc-chevd \{ transform: rotate\(180deg\); \}/);
});

test('彈窗卡片：限制在畫面高度內、上下各留 1rem、底部圓角保留、卡片內捲動不顯示捲軸', () => {
    assert.match(css, /\[data-modal\] > \.glass-modal:has\(\.fd-sticky-foot\) \{[^}]*max-height: calc\(100dvh - 2rem\)[^}]*overflow-y: auto[^}]*padding: var\(--fd-pad, var\(--sp-6\)\) var\(--fd-pad, var\(--sp-6\)\) 0; scrollbar-width: none; \}/);
    assert.match(css, /\[data-modal\]\.items-center > \.glass-modal:has\(\.fd-sticky-foot\) \{ margin-top: auto; margin-bottom: auto; \}/);
    assert.match(css, /fd-sticky-foot\.fd-sticky-foot \{ padding-bottom: calc\(var\(--sp-3\) \+ var\(--fd-pad, var\(--sp-6\)\)\);/);
    assert.match(css, /\.fd-sticky-foot \{[^}]*border-radius: 0 0 1rem 1rem;/, '底部圓角仍在');
    assert.match(css, /@media \(max-width: 639px\) \{ \[data-modal\] > \.glass-modal:has\(\.fd-sticky-foot\):not\(\.fd-form-card\) \{ --fd-pad: var\(--sp-4\); \} \}/);
});

test('聚光燈出現時先回到頁面頂端', () => {
    assert.ok(su.includes("if (mode === 'new' && !keep) spotToTop();"));
    assert.ok(su.includes('window.scrollTo(0, 0)') && su.includes("'.fd-side-scroll, .fd-main'"));
    assert.ok(su.indexOf("if (mode === 'new' && !keep) spotToTop();") < su.indexOf('spotRaf = requestAnimationFrame(spotLoop);', su.indexOf('const startSpot')), '先回頂端，再開始動畫');
});
