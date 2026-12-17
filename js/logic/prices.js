// 股價結果整理與提示文字（V27.7.7d）。純邏輯，不碰畫面與網路。
//   · normalizePrices：把後端回傳的報價整理成畫面用的格式
//   · summarizePriceRun：這次「更新市價」的結果 → 要跳出的提示文字與等級
//   抓價順序（stocks.js）：雲端 Edge Function → FinMind 收盤價（備援）

const r2 = (n) => Math.round(n * 100) / 100;

// 持股卡右上角的狀態標籤（V27.7.7e）：live 即時／close 收盤（24 小時內的收盤價，盤後與假日都算）／stale 舊價（昨收、FinMind、超過期限）／none 沒有報價
export const priceTagOf = (info, now = Date.now()) => {
    if (!info) return { tag: 'none', text: '無報價' };
    const age = info.fetchedAt ? now - info.fetchedAt : Infinity;
    if (info.isLive && age < 30 * 60 * 1000) return { tag: 'live', text: '即時' };
    if (info.isClose && age < 24 * 3600 * 1000) return { tag: 'close', text: '收盤' };
    return { tag: 'stale', text: '舊價' };
};

// raw：{ 代碼:{ price, isLive, source, time } }；cleanSym：代碼清理函式（symbol.js 的 cleanSymbol）
export const normalizePrices = (raw, cleanSym, now = Date.now(), defaultSource = '即時報價') => {
    const out = {};
    Object.entries(raw || {}).forEach(([sym, p]) => {
        const price = Number(p && p.price);
        if (price > 0) out[cleanSym(sym)] = { price: r2(price), isLive: !!p.isLive, isClose: !!p.isClose, source: p.source || defaultSource, time: p.time || '', date: p.date || '', fetchedAt: now };
    });
    return out;
};

// 後端（supabase.js fetchPrices）回報的錯誤種類 → 中文原因
export const edgeErrorText = (r) => {
    const byKind = { auth: '登入已失效，請重新登入', rate: '查詢太頻繁，請稍後再試', missing: '股價服務尚未部署', network: '網路連線失敗' }[r && r.kind];
    if (byKind) return byKind;
    return r && r.message ? `股價服務錯誤：${r.message}` : '股價服務暫時無法使用';
};

// 伺服器回報的各來源狀況 → 一句話（兩個來源都正常就回空字串）
export const diagText = (diag) => {
    if (!diag) return '';
    const parts = [];
    if (diag.mis && diag.mis.ok === false) parts.push(`證交所：${diag.mis.error || '無回應'}`);
    if (diag.yahoo && diag.yahoo.tried && diag.yahoo.ok < diag.yahoo.tried) parts.push(`Yahoo：${diag.yahoo.error || '無資料'}`);
    return parts.join('；');
};

// edge：supabase.js fetchPrices 的回傳（沒走這條路就是 null）
const liveFailReason = (edge) => {
    if (edge && edge.status === 'error') return edgeErrorText(edge);
    if (edge && edge.diag) { const t = diagText(edge.diag); if (t) return t; }
    return '';
};

// 回傳 { level:'ok'|'warn', text, live, close, missing, reason }
//   ok  → 全部取得，且沒有來源出錯（盤後、假日的收盤價也算正常）；只有手動更新才顯示
//   warn → 有些只拿到收盤價，或完全拿不到；自動更新時由呼叫端節流
export const summarizePriceRun = ({ symbols, got, edge = null }) => {
    const have = symbols.filter((s) => got[s]);
    const live = have.filter((s) => got[s].isLive).length;
    const close = have.length - live;
    const missing = symbols.filter((s) => !got[s]);
    const attempted = !!edge;   // 有沒有試過即時來源（沒試過就不算「連不上」）
    let reason = '';
    // 只有「確實有來源出錯」才算連不上；盤後、假日拿到收盤價是正常的，不當成失敗
    if (attempted && (close || missing.length)) reason = liveFailReason(edge);
    if (!missing.length && !reason) {
        return { level: 'ok', text: `已更新 ${have.length} 檔（即時 ${live}、收盤價 ${close}）`, live, close, missing, reason };
    }
    const parts = [];
    if (close && reason) parts.push(`即時報價連不上（${reason}），已改用收盤價（${close} 檔）`);
    if (missing.length) parts.push(`${missing.length} 檔（${missing.join('、')}）無法取得最新報價，已保留舊價並標示${reason && !close ? `（${reason}）` : ''}`);
    return { level: 'warn', text: parts.join('；') + '。', live, close, missing, reason };
};
