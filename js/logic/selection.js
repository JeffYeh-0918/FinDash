// FinDash 純邏輯模組（不依賴畫面、Vue、瀏覽器），可直接用 Node 測試。
// 篩選條件改變後，已經不在目前清單裡的勾選自動取消（合計也跟著更新）
export const dropHiddenSelection = (selRef, list) => {
    if (!selRef.value.length) return;
    const vis = new Set(list.map(x => String(x.id)));
    const keep = selRef.value.filter(id => vis.has(String(id)));
    if (keep.length !== selRef.value.length) selRef.value = keep;
};
// V27.7：已選名單與目前清單「完全相同」才算全選（被篩掉但還勾著的紀錄不算；少一筆也不算）
export const isExactSelection = (ids, list) => {
    if (!list.length || ids.length !== list.length) return false;
    const sel = new Set(ids.map(String));
    return list.every(x => sel.has(String(x.id)));
};
// V27.7：篩選條件改變時的選取同步。
//   看不到的勾選先移出「已選」（批次操作只會動到畫面上的紀錄），但記在 stash；
//   之後篩選放寬、這些紀錄又出現在清單裡，就自動補回已選。回傳新的 { ids, stash, changed }。
export const syncSelection = (ids, stash, list) => {
    const vis = new Set(list.map(x => String(x.id)));
    const keep = ids.filter(id => vis.has(String(id)));
    const hid = ids.filter(id => !vis.has(String(id)));
    const have = new Set(keep.map(String));
    const restore = [];
    const rest = [];
    const seen = new Set();
    for (const id of [...stash, ...hid]) {
        const k = String(id);
        if (seen.has(k)) continue;
        seen.add(k);
        if (vis.has(k)) { if (!have.has(k)) { have.add(k); restore.push(id); } } else rest.push(id);
    }
    return { ids: [...keep, ...restore], stash: rest, changed: hid.length > 0 || restore.length > 0 };
};
