// 圖表「建立一次、之後更新」：同一個 canvas 已有圖表就只換資料與選項再 update()（保留動畫與狀態，不重建），
// canvas 被換掉（v-if 重新渲染）就銷毀舊圖重建，canvas 不存在（被移除）就銷毀舊圖。
// Ctor 傳入 Chart.js 的 Chart 類別（測試時傳假的）。
// mode：傳 'none' 表示「不要動畫、直接換」（切換主題時用：避免舊色新色漸變的過渡畫面）
export const upsertChart = (store, key, canvas, makeConfig, Ctor, mode) => {
    const prev = store[key];
    if (!canvas) { if (prev) { prev.destroy(); store[key] = null; } return null; }
    if (prev && prev.canvas === canvas) {
        const cfg = makeConfig();
        prev.data = cfg.data;
        prev.options = cfg.options;
        prev.update(mode);
        return prev;
    }
    if (prev) prev.destroy();
    store[key] = new Ctor(canvas.getContext('2d'), makeConfig());
    return store[key];
};
