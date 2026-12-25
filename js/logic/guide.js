// FinDash 純邏輯模組（不依賴畫面、Vue、瀏覽器），可直接用 Node 測試。
// V27.7 階段四：新手導覽（闖關路徑圖）的關卡、進度與顯示條件。

export const GUIDE_KEY = 'findash_guide_v1';
export const GUIDE_LEGACY_KEY = 'findash_quickstart_v1';   // 階段四初版快速開始卡的關閉記號

// required：記帳、付款、類別、報表是必要關卡；只有「股票」是選用（沒有投資的人可以略過）
export const GUIDE_STEPS = [
    { id: 'first', short: '記帳', required: true, title: '記第一筆收支', desc: '先來記一筆吧！不用先設定什麼，預設的類別和付款方式就能直接用，記完你就會看到畫面開始有變化。', action: '去記一筆', skip: '略過這關' },
    { id: 'pay', short: '付款', required: true, title: '看看付款方式', desc: '現金、信用卡、轉帳……有沒有符合你的習慣？有信用卡的話，可以在這裡填結帳日，之後就能看到每期要付多少。', action: '看付款方式', skip: '略過這關' },
    { id: 'cat', short: '類別', required: true, title: '看看類別與項目', desc: '類別和項目決定了報表怎麼分。看一下有沒有想增減的，也可以拖曳調整順序。', action: '看類別與項目', skip: '略過這關' },
    { id: 'stock', short: '股票', required: false, title: '有在投資嗎？', desc: '有買 ETF 或股票的話，記下買賣，系統會自動算出持股與損益；沒有的話直接略過就好。股票有分割或合併時，到設定選單的「股票分割」登記。', action: '去記股票', skip: '我沒有投資' },
    { id: 'report', short: '報表', required: true, title: '看看月收支表', desc: '記了幾筆之後，到月收支表看看每個月的收入、支出和結餘，會更清楚錢花到哪裡去了。', action: '去看看', skip: '先不用' }
];

export const defaultGuide = () => ({ started: false, closed: false, finished: false, seen: {}, skipped: {} });

// 讀本機存的內容；壞掉或不是物件就當全新。legacyClosed＝舊版快速開始卡被按過 ✕
export const parseGuide = (raw, legacyClosed = false) => {
    const base = defaultGuide();
    let v = null;
    try { v = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { v = null; }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return legacyClosed ? { ...base, started: true, closed: true } : base;
    const ids = GUIDE_STEPS.map(s => s.id);
    const pick = (o) => { const out = {}; if (o && typeof o === 'object') ids.forEach(id => { if (o[id] === true) out[id] = true; }); return out; };
    return { started: v.started === true, closed: v.closed === true, finished: v.finished === true, seen: pick(v.seen), skipped: pick(v.skipped) };
};

// facts：{ hasExpense, hasStock }。「記帳」「股票」看資料有沒有；其餘看有沒有開過對應畫面。通過優先於略過。
// held：{ 關卡id: true }＝這一關的畫面還開著（或人還在別的頁面看），先當作「還沒通過」；回到路徑圖才顯示通過（完成動畫才會在看得到的時候播）
export const stepStatus = (id, facts, g, held) => {
    const f = facts || {};
    const done = (id === 'first' && !!f.hasExpense) || (id === 'stock' && !!f.hasStock) || !!(g.seen && g.seen[id]);
    if (done && !(held && held[id])) return 'done';
    if (done) return 'todo';
    return g.skipped && g.skipped[id] ? 'skipped' : 'todo';
};

// 依序闖關：第一個還沒處理的關卡之後的關卡都是鎖住的（locked），前面的可以回頭再看
export const summarizeGuide = (facts, g, held) => {
    const base = GUIDE_STEPS.map((s, i) => ({ ...s, n: i + 1, status: stepStatus(s.id, facts, g, held) }));
    const firstTodoIdx = base.findIndex(s => s.status === 'todo');
    const steps = base.map((s, i) => ({ ...s, locked: firstTodoIdx !== -1 && i > firstTodoIdx }));
    const resolved = steps.filter(s => s.status !== 'todo').length;
    const firstTodo = steps.find(s => s.status === 'todo');
    return {
        steps,
        total: steps.length,
        doneCount: steps.filter(s => s.status === 'done').length,
        resolvedCount: resolved,
        requiredResolved: steps.filter(s => s.required).every(s => s.status !== 'todo'),
        allResolved: resolved === steps.length,
        firstTodoId: firstTodo ? firstTodo.id : ''
    };
};

// 顯示條件：沒關過、不在同步中，且（之前已經開始過 或 現在是空資料的新使用者）。
// 「開始過」要記下來，不然記了第一筆（資料不再是空的）導覽就消失了。
export const shouldShowGuide = ({ g, syncing, isEmpty }) => !g.closed && !syncing && (g.started || !!isEmpty);

export const markSeen = (g, id) => (g.seen && g.seen[id]) ? g : { ...g, seen: { ...g.seen, [id]: true } };
export const markSkipped = (g, id) => (g.skipped && g.skipped[id]) ? g : { ...g, skipped: { ...g.skipped, [id]: true } };

// ===== stage4h：聚光燈（先顯示原頁面，再用聚光燈引導點「新手導覽」；略過後接著引導匯入）=====
export const SPOT_DELAY_MS = 2500;          // 「減少動態效果」時沒有開場動畫，維持原本的等待時間
export const SPLASH_MS = 1700;              // 開場動畫長度
export const SPOT_AFTER_SPLASH_MS = 700;    // 開場動畫結束後，停一下才出現聚光燈
// 要指的目標，依序找第一個「看得見」的：入口／匯入項目還沒出現（選單沒打開）時，先指向「工具與設定」按鈕
export const spotCandidates = (mode, importStep) => mode === 'import' ? [importStep === 'file' ? 'import-file' : 'import-help', 'tools'] : ['entry', 'tools'];
export const spotCopy = (id, mode) => {
    const skip = mode === 'import' ? '先不匯入' : '我已有資料，略過';
    if (id === 'entry') return { title: '從這裡開始', sub: '點一下「新手導覽」，帶你走一遍。', skip };
    if (id === 'import-help') return { title: '先看看匯入說明', sub: '了解能匯入哪種檔案、格式怎麼準備。', skip };
    if (id === 'import-file') return { title: '再從這裡匯入檔案', sub: '選好檔案，就能把舊資料帶進來。', skip };
    return { title: '先點這裡', sub: mode === 'import' ? '打開「工具與設定」，找到匯入。' : '打開「工具與設定」，裡面有新手導覽。', skip };
};
// 說明卡的位置：預設放在目標下方，下方放不下就放上方；左右貼齊目標中心但不超出畫面
export const spotCardPlace = (rect, vw, vh, cardH = 132) => {
    const width = Math.min(288, vw - 24);
    const left = Math.max(12, Math.min(vw - width - 12, rect.x + rect.w / 2 - width / 2));
    const below = rect.y + rect.h + 14 + cardH <= vh - 8;
    return below ? { side: 'below', top: Math.round(rect.y + rect.h + 14), left: Math.round(left), width } : { side: 'above', bottom: Math.round(vh - rect.y + 14), left: Math.round(left), width };
};
