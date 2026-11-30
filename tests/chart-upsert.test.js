import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { upsertChart } from '../js/logic/chart-upsert.js';

// 假的 Chart：記錄建立、更新、銷毀
const makeFake = () => {
    const log = [];
    class FakeChart {
        constructor(ctx, cfg) { this.ctx = ctx; this.canvas = ctx.canvas; this.data = cfg.data; this.options = cfg.options; log.push('new'); }
        update(mode) { log.push(mode ? 'update:' + mode : 'update'); }
        destroy() { log.push('destroy'); }
    }
    return { FakeChart, log };
};
const canvas = () => { const c = { getContext: () => ({ canvas: c }) }; return c; };
const cfg = (n) => () => ({ type: 'bar', data: { v: n }, options: { o: n } });

test('V27.5 upsertChart：第一次建立；同一個 canvas 之後只換資料與選項並 update（不重建）', () => {
    const { FakeChart, log } = makeFake(), store = {}, c = canvas();
    const a = upsertChart(store, 'k', c, cfg(1), FakeChart);
    assert.deepEqual(log, ['new']); assert.equal(store.k, a);
    const b = upsertChart(store, 'k', c, cfg(2), FakeChart);
    assert.deepEqual(log, ['new', 'update']);
    assert.equal(b, a); assert.deepEqual(a.data, { v: 2 }); assert.deepEqual(a.options, { o: 2 });
});
test('V27.5 upsertChart：canvas 被換掉＝銷毀舊圖再建立；canvas 不存在＝銷毀舊圖並清掉', () => {
    const { FakeChart, log } = makeFake(), store = {};
    upsertChart(store, 'k', canvas(), cfg(1), FakeChart);
    upsertChart(store, 'k', canvas(), cfg(2), FakeChart);                 // 新的 canvas 元素
    assert.deepEqual(log, ['new', 'destroy', 'new']);
    assert.equal(upsertChart(store, 'k', null, cfg(3), FakeChart), null);
    assert.deepEqual(log, ['new', 'destroy', 'new', 'destroy']); assert.equal(store.k, null);
    assert.equal(upsertChart(store, 'k', null, cfg(3), FakeChart), null); // 本來就沒有：不動作
    assert.equal(log.length, 4);
});
test('V27.5 charts.js：四個圖表都走 upsertChart、損益圖從 0 起算且 0 刻度加深、不再有每次重繪就 destroy 的寫法', () => {
    const src = fs.readFileSync(new URL('../js/features/charts.js', import.meta.url), 'utf8');
    for (const k of ['item', 'payment', 'stockPL', 'stockAlloc']) assert.ok(src.includes(`upsertChart(charts, '${k}'`), k);
    assert.ok(!/\.destroy\(\)/.test(src), 'charts.js 不該自己 destroy（交給 upsertChart）');
    assert.match(src, /y: valueAxisStyle\(\{ beginAtZero: true, grace: '12%' \}\)/);
    const css = fs.readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
    assert.ok(!/\.fd-seg2 > button:active \{ color: #fff/.test(css), '長按預告只長一小段，另一個選項的字不能變白');
});
test('V27.5c upsertChart：mode 會傳給 update（切換主題時用 none，不播動畫）', () => {
    const { FakeChart, log } = makeFake(), store = {}, c = canvas();
    upsertChart(store, 'k', c, cfg(1), FakeChart);
    upsertChart(store, 'k', c, cfg(2), FakeChart, 'none');
    assert.deepEqual(log, ['new', 'update:none']);
});
