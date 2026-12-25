// 逐筆同步的純邏輯（V27.7.7c-2）：不碰畫面、不碰網路，可直接用 Node 測試。
//   · 本機紀錄 ⇄ 資料庫列 的轉換（欄位對照）
//   · 同一天內的順序＝sort_order：當天最下面（最舊）是 0，越上面越大；每次都由目前清單重算。
//     這樣「新增排在最上面」只會多一筆、其他筆的編號都不變
//   · 指紋＋快照比對：找出「新增／修改」與「刪除」，不必追蹤每個操作
//   · 拉取後把雲端的變動併進本機清單
import { cleanSymbol } from './symbol.js';

// ---------- 小工具 ----------
// hash53 與 ID 比較在 ids.js（7c-4）；這裡保留匯出，舊的引用不用改
import { hash53, idCompare } from './ids.js';
export { hash53 };
const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const dateOrNull = (v) => { const s = String(v == null ? '' : v).trim(); return s ? s : null; };
// 資料庫的 ID 是文字；本機的舊資料 ID 是數字。純數字字串轉回數字，其他維持文字
export const idFromDb = (s) => (/^\d{1,15}$/.test(String(s)) ? Number(s) : String(s));
const idToDb = (v) => String(v);

// ---------- 同一天內的順序 ----------
export const dayKey = (x) => String((x && x.date) || '');
// id → 這一筆在「當天」的名次：陣列裡越前面越上面；最下面＝0，越往上越大（新增放最上面時，其他筆的名次不變）
export const perDayRank = (list) => {
    const total = new Map(), seen = new Map(), out = new Map();
    for (const x of list) { const k = dayKey(x); total.set(k, (total.get(k) || 0) + 1); }
    for (const x of list) { const k = dayKey(x); const i = seen.get(k) || 0; out.set(String(x.id), total.get(k) - 1 - i); seen.set(k, i + 1); }
    return out;
};

// ---------- 欄位對照 ----------
// 指紋只看這些欄位（順序固定）；不含 user_id、device_id、updated_at
export const FIELDS = {
    e: ['id', 'type', 'date', 'category', 'item', 'content', 'amount', 'paid_amount', 'payment_method', 'payment_date', 'settlement_date', 'note', 'stock_id', 'sort_order'],
    t: ['id', 'trade_type', 'trade_date', 'symbol', 'name', 'price', 'shares', 'fee', 'tax', 'total', 'sort_order']
};
export const TABLE = { e: 'expenses', t: 'stock_trades' };

export const ADAPTERS = {
    e: {
        toRow: (e, ord, dev) => ({
            id: idToDb(e.id), type: e.type || '支出', date: dateOrNull(e.date), category: e.category || '', item: e.item || '', content: e.content || '',
            amount: num(e.amount), paid_amount: num(e.paidAmount), payment_method: e.paymentMethod || '',
            payment_date: dateOrNull(e.paymentDate), settlement_date: dateOrNull(e.settlementDate), note: e.note || '',
            stock_id: (e.stockId === '' || e.stockId == null) ? null : idToDb(e.stockId), sort_order: ord, device_id: dev || null
        }),
        fromRow: (r) => ({
            id: idFromDb(r.id), type: r.type || '支出', date: r.date || '', category: r.category || '', item: r.item || '', content: r.content || '',
            amount: num(r.amount), paidAmount: num(r.paid_amount), paymentMethod: r.payment_method || '',
            paymentDate: r.payment_date || '', settlementDate: r.settlement_date || '', note: r.note || '',
            stockId: r.stock_id == null ? '' : idFromDb(r.stock_id)
        })
    },
    t: {
        toRow: (t, ord, dev) => ({
            id: idToDb(t.id), trade_type: t.action || '買進', trade_date: dateOrNull(t.date), symbol: cleanSymbol(t.symbol) || '', name: t.name || '',
            price: num(t.price), shares: num(t.shares), fee: num(t.fee), tax: num(t.tax), total: num(t.totalAmount), sort_order: ord, device_id: dev || null
        }),
        fromRow: (r) => ({
            id: idFromDb(r.id), action: r.trade_type || '買進', date: r.trade_date || '', symbol: String(r.symbol || ''), name: r.name || '',
            price: num(r.price), shares: num(r.shares), fee: num(r.fee), tax: num(r.tax), totalAmount: num(r.total)
        })
    }
};
export const fpRow = (kind, row) => hash53(JSON.stringify(FIELDS[kind].map((k) => (row[k] === undefined ? null : row[k]))));
// 指紋忽略「空的 stockSplits」：它是新版自動補上的預設欄位，不是使用者改的。
// 不忽略的話，另一台更新 App 後會被當成「本機改過設定」：收不到別台的分割，還會用空清單蓋掉雲端。
export const settingsFp = (s) => hash53(JSON.stringify(s || {}, (k, v) => (k === 'stockSplits' && Array.isArray(v) && !v.length ? undefined : v)));
// 相容修正前存下的指紋（含空欄位）
export const sameSettings = (snapFp, s) => snapFp === settingsFp(s) || snapFp === hash53(JSON.stringify(s || {}));

// 目前清單 → [{ id, row, fp }]（id 為文字）
export const buildRows = (kind, list, deviceId) => {
    const ord = perDayRank(list), ad = ADAPTERS[kind];
    return list.map((x) => { const row = ad.toRow(x, ord.get(String(x.id)), deviceId); return { id: row.id, row, fp: fpRow(kind, row) }; });
};

// 與「上次同步成功時的快照」比對：snapMap＝{ id: 指紋 }
export const diffRows = (built, snapMap) => {
    const upserts = built.filter((b) => snapMap[b.id] !== b.fp);
    const ids = new Set(built.map((b) => b.id));
    const deletes = Object.keys(snapMap).filter((id) => !ids.has(id));
    return { upserts, deletes };
};

// ---------- 拉取後併入本機 ----------
// local：本機清單；changed：雲端變動的列；remoteIds：雲端所有 ID；snapMap：快照；unknownRows：本機沒有、快照也沒有的雲端列（補抓回來的）
// 規則：
//  · 快照有、雲端沒有、本機還有 ＝ 別台已刪除 → 本機也刪
//  · 本機已刪（快照有、本機沒有）但還沒上傳 → 忽略雲端同一筆的變動（保住使用者的刪除）
//  · 其餘雲端變動直接取代本機（同一個 ID 以雲端為準）；順序依 sort_order 由大到小重排
export const mergePulled = ({ kind, local, changed, remoteIds, snapMap }) => {
    const ad = ADAPTERS[kind];
    const remote = new Set(remoteIds.map(String));
    const map = new Map(local.map((x) => [String(x.id), x]));
    const pendingDelete = new Set(Object.keys(snapMap).filter((id) => !map.has(id)));
    const removed = [];
    for (const id of Object.keys(snapMap)) { if (!remote.has(id) && map.has(id)) { map.delete(id); removed.push(id); } }
    const ord = new Map(), touched = new Set();
    for (const r of changed) {
        const id = String(r.id);
        if (pendingDelete.has(id)) continue;
        map.set(id, ad.fromRow(r));
        ord.set(id, num(r.sort_order));
        touched.add(id);
    }
    const cur = perDayRank(local);
    const items = [...map.values()];
    items.sort((a, b) => {
        const da = dayKey(a), db = dayKey(b);
        if (da !== db) { if (!da) return 1; if (!db) return -1; return da < db ? 1 : -1; }   // 日期新→舊；沒日期的排最後
        const oa = ord.has(String(a.id)) ? ord.get(String(a.id)) : (cur.has(String(a.id)) ? cur.get(String(a.id)) : -1);
        const ob = ord.has(String(b.id)) ? ord.get(String(b.id)) : (cur.has(String(b.id)) ? cur.get(String(b.id)) : -1);
        if (oa !== ob) return ob - oa;                         // 名次大的在上面
        return idCompare(b.id, a.id);                          // 名次相同（例如兩台各自新增）：新的在上面（時間戳大的；新舊格式混用也明確，見 ids.js）
    });
    return { list: items, removed, touched: [...touched], changedCount: removed.length + touched.size };
};


// 第一次同步、兩邊都有資料時，用 ID 算出各有幾筆：雲端獨有／這台獨有／兩邊都有
export const compareIds = (localIds, remoteIds) => {
    const L = new Set(localIds.map(String)), R = new Set(remoteIds.map(String));
    let both = 0; L.forEach((id) => { if (R.has(id)) both++; });
    return { cloudOnly: R.size - both, localOnly: L.size - both, both };
};
