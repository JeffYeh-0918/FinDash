// V27.7 間距規範：刻度（4px 為基礎）＋單位分工（rem／em／px）。只減不增：離群值的數量不能比基準多。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8');
const html = read('index.html');
const css = read('css/app.css');

test('間距刻度：:root 定義 6 級（rem），單位分工寫在 app.css 開頭說明', () => {
    assert.match(css, /:root \{ --sp-1: \.25rem; --sp-2: \.5rem; --sp-3: \.75rem; --sp-4: 1rem; --sp-6: 1\.5rem; --sp-8: 2rem; \}/);
    assert.ok(css.includes('rem＝版面與間距') && css.includes('em＝元件內部') && css.includes('px＝需要精準固定的細節'));
    assert.match(css, /\.fd-panel \{ padding: var\(--sp-4\); \}\n@media \(min-width: 640px\) \{ \.fd-panel \{ padding: var\(--sp-6\); \} \}/, '面板內距：手機 16px、≥640px 24px');
    assert.match(css, /\.fd-mb-2 \{ margin-bottom: var\(--sp-2\); \}/, 'Tailwind 沒有 mb-2，用自寫類別補（8px）');
});

// ---- 範本（index.html）：不在刻度內的類別不能再出現；有原因保留的有明確的數量上限 ----
const count = (re) => (html.match(re) || []).length;
test('範本：已吸附到刻度的值不得再出現', () => {
    const FORBIDDEN = ['space-y-0.5', 'space-y-1.5', 'space-y-2.5', 'space-y-5', 'gap-0.5', 'gap-2.5', 'gap-5', 'gap-y-0.5', 'mt-0.5', 'mt-1.5', 'mb-0.5', 'mb-1.5', 'p-2.5', 'p-5', 'py-2.5', 'pt-1', 'pt-2', 'pb-1', 'pb-2'];
    const found = FORBIDDEN.filter(t => new RegExp('(?<![\\w:-])' + t.replace(/\./g, '\\.') + '(?![\\w.-])').test(html));
    assert.deepEqual(found, []);
});
// 保留的例外：水平排列／元件內部的間距，統一反而可能破版，所以不動（上限只減不增）
const EXCEPTIONS = [
    { re: /(?<![\w:-])gap-1\.5(?![\w.-])/g, max: 10, why: '不換行的橫向小排列（圖示＋文字、按鈕群）' },
    { re: /(?<![\w:-])space-x-1\.5(?![\w.-])/g, max: 5, why: '核取方塊／圖示與文字並排' },
    { re: /(?<![\w:-])gap-x-5(?![\w.-])/g, max: 1, why: '勾選合計列的水平排版' },
    { re: /(?<![\w:-])p-1\.5(?![\w.-])/g, max: 2, why: '小圖示按鈕' }
];
test('範本：保留的例外有上限（只減不增）', () => {
    for (const e of EXCEPTIONS) assert.ok(count(e.re) <= e.max, `${e.re} 超過上限 ${e.max}（${e.why}）：${count(e.re)}`);
});
test('表格儲存格統一 px-4 py-3；勾選框的窄欄（w-10／px-2）只統一上下；空狀態的大留白不動', () => {
    let n = 0;
    for (const m of html.matchAll(/<(th|td)\b([^>]*)>/g)) {
        const cls = ((m[2].match(/(?<![:\w-])class="([^"]*)"/) || [])[1] || '').split(/\s+/);
        n++;
        if (cls.includes('py-6') || cls.includes('py-8')) continue;
        if (cls.includes('px-2')) { assert.ok(cls.includes('py-3'), m[0]); continue; }
        assert.ok(cls.includes('px-4') && cls.includes('py-3'), `儲存格內距不一致：${m[0].slice(0, 120)}`);
        assert.ok(!cls.some(c => /^p[xy]-(?!4$|3$)/.test(c)), `儲存格有多餘的內距：${m[0].slice(0, 120)}`);
    }
    assert.ok(n > 100);
});
test('面板（glass-card）內距走 .fd-panel，不再用 p-5', () => {
    assert.equal(count(/class="glass-card[^"]*\bp-5\b/g), 0);
    assert.equal(count(/class="glass-card rounded-2xl fd-panel/g), 8);
});

// ---- 自寫 CSS：離群的間距宣告只減不增 ----
const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
const SCALE_REM = new Set([0.25, 0.5, 0.75, 1, 1.5, 2]);
const audit = () => {
    let off = 0, pxBig = 0;
    for (const m of stripped.matchAll(/(margin(?:-top|-bottom|-left|-right|-block|-inline)?|padding(?:-top|-bottom|-left|-right|-block|-inline)?|(?:row-|column-)?gap)\s*:\s*([^;}]+)/g)) {
        const val = m[2].trim();
        if (/calc|env\(|var\(|auto|%|!important/.test(val)) continue;
        let bad = false, big = false;
        for (const t of val.matchAll(/(-?[\d.]+)(rem|px|em)?/g)) {
            const n = parseFloat(t[1]), u = t[2];
            if (!n || u === 'em' || !u) continue;
            if (u === 'px') { if (Math.abs(n) <= 3) continue; big = true; bad = true; }
            else if (n > 0 && !SCALE_REM.has(Math.round(n * 10000) / 10000)) bad = true;
        }
        if (bad) off++;
        if (big) pxBig++;
    }
    return { off, pxBig };
};
const BASELINE = { off: 110, pxBig: 56 };   // V27.7 階段五套用完的數字；之後每一輪整理只會變小
test('自寫 CSS：離群間距宣告（不在刻度內）與 px 版面間距只減不增', () => {
    const a = audit();
    assert.ok(a.off <= BASELINE.off, `離群間距宣告增加了：${a.off} > ${BASELINE.off}（請用 var(--sp-*) 或刻度內的 rem）`);
    assert.ok(a.pxBig <= BASELINE.pxBig, `用 px 寫的版面間距增加了：${a.pxBig} > ${BASELINE.pxBig}（版面間距用 rem；px 留給邊線、陰影、固定尺寸）`);
});
test('本輪吸附的文字階層：標題→說明 4px、說明→統計行 12px', () => {
    for (const sel of ['.fd-attr', '.fd-guide-d', '.fd-guide-h', '.fd-guide-sub']) assert.match(css, new RegExp(sel.replace('.', '\\.') + ' \\{ margin: var\\(--sp-1\\) 0 0;'), sel);
    assert.match(css, /\.fd-hint-box > p \+ p \{ margin-top: var\(--sp-1\); \}/);
    assert.match(css, /\.fd-hint-stat \{ margin-top: var\(--sp-3\); \}/);
    assert.match(css, /\.fd-role-head \{ margin-bottom: var\(--sp-1\); \}/);
});
