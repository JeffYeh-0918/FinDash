// FinDash 純邏輯模組（不依賴畫面、Vue、瀏覽器），可直接用 Node 測試。
// V27.7 設定頁清單拖曳排序：類別、項目、付款方式的順序。

// 把第 from 個搬到「原順序第 slot 個之前」（slot 0～n；n＝最後）。順序沒變就回傳原陣列（同一個物件）。
export const moveBefore = (arr, from, slot) => {
    if (!Array.isArray(arr) || from < 0 || from >= arr.length || slot < 0 || slot > arr.length) return arr;
    if (slot === from || slot === from + 1) return arr;
    const out = arr.slice();
    const [x] = out.splice(from, 1);
    out.splice(slot > from ? slot - 1 : slot, 0, x);
    return out;
};
// 指標落在哪個位置之前？rects＝每個元素的 {left,top,right,bottom}（依原順序）；axis：'x' 看左右半邊（會換行的標籤）、'y' 看上下半邊（直排清單）
export const slotFromPoint = (rects, x, y, axis = 'x') => {
    if (!rects.length) return 0;
    let best = 0, bestD = Infinity;
    rects.forEach((r, i) => {
        const dx = x < r.left ? r.left - x : (x > r.right ? x - r.right : 0);
        const dy = y < r.top ? r.top - y : (y > r.bottom ? y - r.bottom : 0);
        // 換行排列時，先比「同一行」再比距離：垂直距離權重加大
        const d = axis === 'x' ? dx * dx + dy * dy * 4 : dy * dy * 4 + dx * dx;
        if (d < bestD) { bestD = d; best = i; }
    });
    const r = rects[best];
    const after = axis === 'x' ? x > (r.left + r.right) / 2 : y > (r.top + r.bottom) / 2;
    return after ? best + 1 : best;
};
// 指標是否還在清單範圍內（所有子項的外框再外擴 margin px）；放開時在範圍外＝取消，避免輕輕一滑就換位
export const insideList = (rects, x, y, margin = 12) => {
    if (!rects.length) return false;
    const L = Math.min(...rects.map(r => r.left)) - margin, R = Math.max(...rects.map(r => r.right)) + margin;
    const T = Math.min(...rects.map(r => r.top)) - margin, B = Math.max(...rects.map(r => r.bottom)) + margin;
    return x >= L && x <= R && y >= T && y <= B;
};
// 類別順序改了：類別對照表（categoryItems）的鍵也要同順序（「記收支」預設類別取第一個鍵）；沒在清單裡的鍵接在後面
export const orderCategoryKeys = (map, order) => {
    const out = {};
    order.forEach(c => { if (Object.prototype.hasOwnProperty.call(map, c)) out[c] = map[c]; });
    Object.keys(map).forEach(c => { if (!Object.prototype.hasOwnProperty.call(out, c)) out[c] = map[c]; });
    return out;
};
// 項目順序改了：每個類別底下的項目也依同一個順序排（「記收支」預設項目取第一個）；'*' 不動
export const orderItemsWithin = (map, order) => {
    const pos = new Map(order.map((x, i) => [x, i]));
    const rank = (x) => pos.has(x) ? pos.get(x) : order.length;
    const out = {};
    Object.keys(map).forEach(c => { out[c] = Array.isArray(map[c]) ? map[c].map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(p => p[0]) : map[c]; });
    return out;
};
