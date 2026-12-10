import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { assignColors, buildAlloc, ALLOC_SIZE, ALLOC_DARK, ALLOC_LIGHT } from '../js/logic/alloc.js';

const H = (symbol, marketValue, name = symbol + '名') => ({ symbol, marketValue, name });

test('V27.5b 配色：色盤各 9 色且互不重複（亮色／深色）', () => {
    assert.equal(ALLOC_DARK.length, ALLOC_SIZE); assert.equal(ALLOC_LIGHT.length, ALLOC_SIZE);
    assert.equal(new Set(ALLOC_DARK).size, ALLOC_SIZE); assert.equal(new Set(ALLOC_LIGHT).size, ALLOC_SIZE);
});
test('V27.5b assignColors：第一次依市值大到小分配最小空色序；之後同一代碼顏色不變', () => {
    const m1 = assignColors([H('A', 100), H('B', 300), H('C', 200)], {});
    assert.deepEqual(m1, { B: 0, C: 1, A: 2 });
    const m2 = assignColors([H('A', 999), H('B', 1), H('C', 50), H('D', 70)], m1);     // 市值排序變了，舊代碼顏色仍不變
    assert.equal(m2.A, 2); assert.equal(m2.B, 0); assert.equal(m2.C, 1); assert.equal(m2.D, 3);
});
test('V27.5b assignColors：不再持有的代碼自動釋放顏色，空出的色序給之後新增的股票', () => {
    const m1 = assignColors([H('A', 100), H('B', 90), H('C', 80)], {});           // A0 B1 C2
    const m2 = assignColors([H('A', 100), H('C', 80)], m1);                       // B 賣光
    assert.deepEqual(m2, { A: 0, C: 2 }); assert.ok(!('B' in m2));
    const m3 = assignColors([H('A', 100), H('C', 80), H('N', 10)], m2);           // 新股拿到被釋放的 1
    assert.equal(m3.N, 1);
});
test('V27.5b assignColors：持股超過 9 檔時，沒有色的併入「其他」；損壞的舊資料不當掉', () => {
    const many = Array.from({ length: 11 }, (_, i) => H('S' + i, 1000 - i));
    const m = assignColors(many, {});
    assert.equal(Object.keys(m).length, ALLOC_SIZE); assert.ok(!('S9' in m) && !('S10' in m));
    assert.deepEqual(assignColors([H('A', 1)], { A: 99 }), { A: 0 });             // 色序超出範圍：重新分配
    assert.deepEqual(assignColors([H('A', 1), H('B', 1)], { A: 0, B: 0 }), { A: 0, B: 1 });   // 兩個撞同一色序：後者重新分配
    assert.deepEqual(assignColors([], null), {});
});
test('V27.5b buildAlloc：占比 < 3% 併「其他」、大到小排序、其他放最後、占比加總為 1', () => {
    const hs = [H('A', 500), H('B', 300), H('C', 190), H('D', 6), H('E', 4)];     // D 0.6%、E 0.4% → 其他
    const map = assignColors(hs, {});
    const s = buildAlloc(hs, map);
    assert.deepEqual(s.map(x => x.symbol), ['A', 'B', 'C', '其他']);
    assert.equal(s[3].isOther, true); assert.equal(s[3].name, '2 檔'); assert.equal(s[3].value, 10);
    assert.ok(Math.abs(s.reduce((a, x) => a + x.share, 0) - 1) < 1e-9);
    assert.equal(s[0].colorIndex, map.A);
});
test('V27.5b buildAlloc：沒有色序的併入其他、市值 ≤ 0 不列入、空資料回空陣列', () => {
    const s = buildAlloc([H('A', 500), H('B', 500)], { A: 0 });                    // B 沒有色序
    assert.deepEqual(s.map(x => x.symbol), ['A', '其他']);
    assert.deepEqual(buildAlloc([H('A', 0), H('B', -5)], { A: 0, B: 1 }), []);
    assert.deepEqual(buildAlloc([], {}), []);
    assert.deepEqual(buildAlloc(null, {}), []);
});
test('V27.5b 隱藏金額：只有指定的金額加 mask；眼睛按鈕、圖例、元件接線都在', () => {
    const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    assert.equal((html.match(/<fd-num [^>]*\bmask>/g) || []).length, 20);          // V27.6 頂部：日常收支 4＋ETF 8（階段五 5a：含息時卡片 3 副標多 1）；本月投資 4＋持股卡 4
    assert.ok(!/<fd-num :value="r\.(income|consume)"[^>]*mask/.test(html), '月收支表不遮');
    assert.match(html, /@click="toggleHideAmt\(\)"/);
    assert.match(html, /<li v-for="\(a, i\) in allocLegend"/);
    for (const m of ['hideAmt', 'toggleHideAmt', 'allocLegend']) assert.ok(html.includes(`'${m}'`), m + ' 不在 TEMPLATE_MEMBERS');
    const mo = fs.readFileSync(new URL('../js/features/motion.js', import.meta.url), 'utf8');
    assert.match(mo, /<span v-if="mask && hideAmt">\$ \{\{ MASK_TEXT \}\}<\/span>/);
    const pv = fs.readFileSync(new URL('../js/features/privacy.js', import.meta.url), 'utf8');
    assert.match(pv, /MASK_TEXT = '\*\*\*\*'/); assert.match(pv, /findash\.hideAmt/);
});
