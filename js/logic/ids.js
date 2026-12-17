// 記錄 ID 的產生與比較（V27.7.7c-4）。純邏輯，不碰畫面與網路。
//   · 新記錄的 ID＝「毫秒時間戳-裝置標籤」（例 1765500000000-k3f9），文字格式
//   · 舊資料的 ID 是純數字（Date.now()），原樣保留；Google 試算表舊流程也有 r12_1765… 這種
//   · 沒有 ID 的匯入列：ID 由「內容雜湊＋同內容第 n 筆」產生（h<雜湊>-<n>），
//     兩台裝置匯入同一個檔案會得到相同的 ID，同步後自動合併
//   · idCompare：同一天、同名次時決定誰排上面（新的在上面）；新舊格式混用也有明確的順序

// cyrb53：53 位元字串雜湊（只用來判斷「內容一不一樣」，不是安全用途）
export const hash53 = (str, seed = 0) => {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
};

// ---------- 裝置標籤 ----------
// 每個瀏覽器／已安裝的 PWA 第一次使用時隨機產生一次，存在本機（沿用同步引擎原本的 findash_device_v1）。
// 只含小寫英數，所以放進 ID 與資料庫篩選條件都安全
export const DEVICE_KEY = 'findash_device_v1';
const TAG_RE = /^[0-9a-z]{4,12}$/;
const randomTag = () => { let t = ''; while (t.length < 6) t += Math.random().toString(36).slice(2); return t.slice(0, 6); };
let memTag = '';   // 讀不到本機儲存時（例如瀏覽器擋住）退而求其次：這次開啟期間固定同一個
export const getDeviceTag = () => {
    try {
        let d = localStorage.getItem(DEVICE_KEY);
        if (!d || !TAG_RE.test(d)) { d = randomTag(); localStorage.setItem(DEVICE_KEY, d); }
        return d;
    } catch (e) {
        if (!memTag) memTag = randomTag();
        return memTag;
    }
};

// ---------- 產生新 ID ----------
// used：已被使用的 ID（Set<string>）。同一毫秒連續新增時時間戳往上加，確保不重複
export const makeId = (used, tag, now = Date.now()) => {
    const t = tag || getDeviceTag();
    let ts = Math.floor(now), id;
    do { id = `${ts}-${t}`; ts++; } while (used && used.has(id));
    return id;
};

// ---------- 比較 ----------
// 拆成「時間戳（數字字串）」與「其餘」。沒有數字開頭的（雜湊 ID、r12_… ）時間戳視為 0＝最舊
const parseId = (id) => {
    const s = String(id);
    const m = /^(\d+)(?:-(.*))?$/.exec(s);
    if (!m) return { ts: '0', rest: s };
    return { ts: m[1].replace(/^0+(?=\d)/, ''), rest: m[2] || '' };
};
// 回傳負數＝a 比 b 舊、正數＝a 比 b 新、0＝相同。時間戳用「位數、再字串」比，不會因數字過大失準
export const idCompare = (a, b) => {
    const pa = parseId(a), pb = parseId(b);
    if (pa.ts !== pb.ts) {
        if (pa.ts.length !== pb.ts.length) return pa.ts.length < pb.ts.length ? -1 : 1;
        return pa.ts < pb.ts ? -1 : 1;
    }
    if (pa.rest !== pb.rest) return pa.rest < pb.rest ? -1 : 1;
    return 0;
};

// ---------- 匯入：沒有 ID 的列 ----------
// 內容鍵：只放「使用者看得到的內容欄位」，順序固定
const CONTENT_FIELDS = {
    e: ['type', 'date', 'category', 'item', 'content', 'amount', 'paidAmount', 'paymentMethod', 'paymentDate', 'settlementDate', 'note'],
    t: ['action', 'date', 'symbol', 'name', 'price', 'shares', 'fee', 'tax', 'totalAmount']
};
export const contentKey = (kind, r) => JSON.stringify(CONTENT_FIELDS[kind].map((k) => (r[k] === undefined || r[k] === null ? '' : r[k])));
// kind：'e'＝收支、't'＝股票。同內容的第 n 筆得到 h<雜湊>-<n>；與 used 撞到就往後找空位
export const contentId = (kind, r, used) => {
    const h = hash53(kind + ':' + contentKey(kind, r));
    let n = 1, id;
    do { id = `h${h}-${n}`; n++; } while (used && used.has(id));
    return id;
};
// 股票交易所連動的收支：ID 由交易 ID 推導，兩台匯入同一個檔案會得到同一個連動收支 ID
export const linkedExpenseId = (tradeId, used, tag) => {
    const id = `${tradeId}-l`;
    return (used && used.has(id)) ? makeId(used, tag) : id;
};

// 匯入時替每一列決定 ID（依序處理，並把結果加進 used）：
//   檔案有 ID 且沒被用過 → 原樣保留；有 ID 但被用過 → 配發新 ID（時間戳＋裝置標籤）；沒有 ID → 內容雜湊 ID
export const assignImportIds = (kind, rows, used, tag) => rows.map((r) => {
    const id = r.id
        ? (used.has(String(r.id)) ? makeId(used, tag) : r.id)
        : contentId(kind, r, used);
    used.add(String(id));
    return id;
});
