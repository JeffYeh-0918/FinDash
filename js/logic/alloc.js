// FinDash 純邏輯：持股配置甜甜圈的「顏色分配」與「切片整理」
// 規則：每個股票代碼固定對應一個顏色（記在這台裝置）；不再持有的代碼自動釋放，顏色讓給之後新增的股票；
// 占比 < 3%（或沒有顏色可分配）的併成「其他」。

export const ALLOC_SIZE = 9;   // 有色切片最多 9 個，加上「其他」共 10 色
export const ALLOC_DARK = ['#60a5fa', '#a78bfa', '#fbbf24', '#f472b6', '#22d3ee', '#fb923c', '#a3e635', '#2dd4bf', '#818cf8'];
export const ALLOC_LIGHT = ['#5b8db8', '#a0689e', '#e0a030', '#d4768c', '#3fa08f', '#e0813a', '#8fa83f', '#c0683f', '#6f7fb8'];
export const OTHER_DARK = '#64748b', OTHER_LIGHT = '#a08a70';
export const MIN_SHARE = 0.03;

// saved：{ 代碼: 色序 }（上次的分配）；held：目前持有的 [{ symbol, marketValue }]
// 回傳新的分配：仍持有且有舊色的保留；新代碼依市值大到小取「最小的空色序」；沒有空色就不分配（會併入「其他」）。
// 不在 held 裡的代碼自然不會出現在結果＝釋放它的顏色。
export const assignColors = (held, saved, size = ALLOC_SIZE) => {
    const next = {}, used = new Set();
    (held || []).forEach(h => {
        const i = saved ? saved[h.symbol] : undefined;
        if (Number.isInteger(i) && i >= 0 && i < size && !used.has(i)) { next[h.symbol] = i; used.add(i); }
    });
    (held || []).filter(h => !(h.symbol in next)).sort((a, b) => (b.marketValue || 0) - (a.marketValue || 0)).forEach(h => {
        let i = 0; while (i < size && used.has(i)) i++;
        if (i < size) { next[h.symbol] = i; used.add(i); }
    });
    return next;
};

// 整理成切片：大到小排列，「其他」放最後。share 是 0～1。市值 ≤ 0 的不列入
export const buildAlloc = (holdings, colorMap, minShare = MIN_SHARE) => {
    const rows = (holdings || []).filter(h => Number(h.marketValue) > 0);
    const total = rows.reduce((s, h) => s + Number(h.marketValue), 0);
    if (!total) return [];
    const slices = [], rest = [];
    rows.forEach(h => {
        const share = Number(h.marketValue) / total;
        if (share < minShare || !(h.symbol in colorMap)) rest.push(h);
        else slices.push({ symbol: h.symbol, name: h.name || '', value: Number(h.marketValue), share, colorIndex: colorMap[h.symbol] });
    });
    slices.sort((a, b) => b.value - a.value);
    if (rest.length) {
        const value = rest.reduce((s, h) => s + Number(h.marketValue), 0);
        slices.push({ symbol: '其他', name: `${rest.length} 檔`, value, share: value / total, isOther: true });
    }
    return slices;
};
