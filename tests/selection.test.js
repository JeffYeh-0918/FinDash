import test from 'node:test';
import assert from 'node:assert/strict';
import { dropHiddenSelection as f } from '../js/logic/selection.js';
const ref = (v) => ({ value: v });
test('不在清單內的勾選被釋放（id 型別不同也能比對）', () => { const s = ref([1, '2', 3]); f(s, [{ id: 1 }, { id: 2 }]); assert.deepEqual(s.value, [1, '2']); });
test('沒有變動就不重設陣列', () => { const s = ref([1]); const b = s.value; f(s, [{ id: 1 }, { id: 9 }]); assert.equal(s.value, b); });
test('空勾選不處理', () => { const s = ref([]); f(s, []); assert.deepEqual(s.value, []); });
import { isExactSelection as ex } from '../js/logic/selection.js';
test('全選判斷：已選名單必須與清單完全相同（含被篩掉但仍勾著的不算）', () => {
    const list = [{ id: 1 }, { id: 2 }];
    assert.equal(ex([1, '2'], list), true);
    assert.equal(ex([1], list), false);
    assert.equal(ex([1, 2, 3], list), false);       // 多了一筆看不到的
    assert.equal(ex([1, 3], list), false);          // 數量相同但內容不同
    assert.equal(ex([], []), false);
});
import { syncSelection as sync } from '../js/logic/selection.js';
test('篩選同步：看不到的勾選暫存，篩選放寬後自動補回；其餘不受影響', () => {
    const all = [1, 2, 3, 4].map(id => ({ id }));
    // 全選 → 篩掉 3、4：已選剩 1、2，暫存 3、4
    let r = sync([1, 2, 3, 4], [], all.slice(0, 2));
    assert.deepEqual(r, { ids: [1, 2], stash: [3, 4], changed: true });
    // 條件不變再跑一次：不動
    r = sync(r.ids, r.stash, all.slice(0, 2));
    assert.equal(r.changed, false);
    assert.deepEqual(r.stash, [3, 4]);
    // 放寬一半：只補回出現的那一筆
    r = sync(r.ids, r.stash, all.slice(0, 3));
    assert.deepEqual(r.ids, [1, 2, 3]); assert.deepEqual(r.stash, [4]);
    // 全部放寬：全部補回，暫存清空
    r = sync(r.ids, r.stash, all);
    assert.deepEqual(r.ids, [1, 2, 3, 4]); assert.deepEqual(r.stash, []);
    // id 型別不同（數字 vs 字串）也能對上；沒有任何勾選時不會憑空選取
    assert.deepEqual(sync(['1'], [], [{ id: 1 }]).ids, ['1']);
    assert.deepEqual(sync([], [], all), { ids: [], stash: [], changed: false });
});
test('篩選同步：手動點掉一筆（保險）不影響其他暫存——補回後是 99 筆，保險仍未選', () => {
    const all = Array.from({ length: 100 }, (_, i) => ({ id: i + 1 }));
    const visible = all.slice(0, 80);                                  // 篩掉最後 20 筆（投資儲蓄）
    let r = sync(all.map(x => x.id), [], visible);                     // 全選 100 → 篩掉 20
    assert.equal(r.ids.length, 80); assert.equal(r.stash.length, 20);
    const ids = r.ids.filter(id => id !== 5);                          // 手動點掉 5 號（保險）：已選 79；暫存不動
    r = sync(ids, r.stash, all);                                       // 篩選補回：清單回到 100
    assert.equal(r.ids.length, 99);
    assert.equal(r.ids.includes(5), false);
    assert.deepEqual(r.stash, []);
});
