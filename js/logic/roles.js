// FinDash 純邏輯（V27.7）：系統用途綁定——哪個項目＝ETF 買進／賣出／股息，哪個類別＝記股票用
// 不依賴畫面、Vue、瀏覽器，可直接用 Node 測試。
// 設定存在 appSettings.systemRoles；預設值＝舊版寫死的名稱，既有使用者零影響。空字串＝未指定。

export const DEFAULT_SYSTEM_ROLES = { etfBuy: 'ETF投資', etfSell: 'ETF賣出', dividend: '股息', stockCategory: '投資儲蓄' };
export const ROLE_KEYS = ['stockCategory', 'etfBuy', 'etfSell', 'dividend'];   // 也是設定頁的顯示順序
export const ROLE_ITEM_KEYS = ['etfBuy', 'etfSell', 'dividend'];            // 這三個是「項目」，彼此不能綁到同一個
export const ROLE_LABELS = { stockCategory: '股票收支的類別', etfBuy: '股票買進的項目', etfSell: '股票賣出的項目', dividend: '股息項目' };
// 各用途沒綁定時，會讓什麼失效（顯示在設定頁與刪除前的提醒）
export const ROLE_EFFECTS = {
    etfBuy: '月收支表的「投資淨投入」、本月投資區，以及記股票時自動建立的收支',
    etfSell: '月收支表的「投資淨投入」、本月投資區，以及記股票時自動建立的收支',
    dividend: '股息不再計入 ETF 持股的累積股息與含息報酬率',
    stockCategory: '記股票時自動建立收支'
};

// 取出目前的系統用途；設定沒有這項（舊資料、雲端還沒有）→ 補預設；明確存成空字串 → 維持未指定
export const normalizeRoles = (v) => {
    const out = {};
    ROLE_KEYS.forEach(k => { out[k] = (v && typeof v === 'object' && typeof v[k] === 'string') ? v[k].trim() : DEFAULT_SYSTEM_ROLES[k]; });
    return out;
};
export const rolesOf = (st) => normalizeRoles(st && st.systemRoles);
// 這筆紀錄的項目是否為某個用途（未指定的用途永遠不符合）
export const isRoleItem = (e, roles, key) => !!roles[key] && e.item === roles[key];

// 「記收支」的項目選單：股票買賣（ETF 買進／賣出）的項目是「記股票」同步時自動產生的，手動記會重複計入，所以不列出；
// current＝編輯舊紀錄時它原本的項目，仍要保留。依「股票連動」綁定的項目判斷，不看名稱。
export const recordItemChoices = (list, st, current = '') => {
    const roles = rolesOf(st);
    return (list || []).filter(x => x === current || !(isRoleItem({ item: x }, roles, 'etfBuy') || isRoleItem({ item: x }, roles, 'etfSell')));
};

// 名稱比對用：去除所有空白、全形轉半形、不分大小寫（避免「ETF賣出」與「ETF 賣出」並存）
export const normName = (s) => String(s == null ? '' : s).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
// 在清單裡找與 name 重複的既有名稱（exceptIndex＝改名時排除自己）；沒有重複回傳 ''
export const findDuplicateName = (list, name, exceptIndex = -1) => {
    const n = normName(name);
    if (!n) return '';
    const hit = list.find((x, i) => i !== exceptIndex && normName(x) === n);
    return hit === undefined ? '' : hit;
};

// 指定用途前的檢查：三個項目用途不能綁到同一個項目
export const validateRoleAssignment = (roles, key, value, st) => {
    if (!value) return { ok: true };
    if (key === 'stockCategory' && st && !(st.nonConsumptionCategories || []).includes(value)) return { ok: false, error: `「${value}」的屬性不是「儲蓄投資」。股票收支的類別只能選屬性為「儲蓄投資」的類別；請先到「項目對照」把它的屬性改成「儲蓄投資」，或改選其他類別。` };
    if (ROLE_ITEM_KEYS.includes(key)) {
        const clash = ROLE_ITEM_KEYS.find(k => k !== key && roles[k] && normName(roles[k]) === normName(value));
        if (clash) return { ok: false, error: `「${value}」已經是「${ROLE_LABELS[clash]}」，三個項目用途不能綁到同一個項目。` };
    }
    return { ok: true };
};

// 類別屬性要改時：目前被指定為「股票收支的類別」的類別，屬性必須維持「儲蓄投資」
export const canChangeKind = (st, cat, kind) => {
    const roles = rolesOf(st);
    if (roles.stockCategory && cat === roles.stockCategory && kind !== 'noncons') return { ok: false, error: `「${cat}」目前是「股票收支的類別」，屬性必須是「儲蓄投資」。要改屬性，請先到「股票連動」改指定其他類別（或取消指定）。` };
    return { ok: true };
};

// 換綁定時，原名稱底下有哪些紀錄可以「一併改成新名稱」
//   項目用途：項目＝原名稱的紀錄；記股票類別：類別＝原名稱、且是 ETF 買賣（或有 stockId 連動）的紀錄
export const recordsToConvert = (expenses, st, key, oldName) => {
    if (!oldName) return [];
    const roles = rolesOf(st);
    if (key === 'stockCategory') return expenses.filter(e => e.category === oldName && (isRoleItem(e, roles, 'etfBuy') || isRoleItem(e, roles, 'etfSell') || (e.stockId !== undefined && e.stockId !== '')));
    return expenses.filter(e => e.item === oldName);
};

// 確保「記股票用的類別」允許 ETF 買進／賣出項目（否則記股票建立的收支會被判成「不在對照表內」）
export const ensureRoleItemsAllowed = (st) => {
    const roles = rolesOf(st);
    const m = st.categoryItems && st.categoryItems[roles.stockCategory];
    if (!roles.stockCategory || !Array.isArray(m)) return;
    ['etfBuy', 'etfSell'].forEach(k => { if (roles[k] && !m.includes(roles[k])) m.push(roles[k]); });
};

// 重新指定用途。convert=true 時，原名稱的紀錄一併改成新名稱。回傳 { ok, error?, converted, old }
export const rebindRole = (st, expenses, key, newVal, convert) => {
    const roles = rolesOf(st);
    const value = String(newVal || '').trim();
    const check = validateRoleAssignment(roles, key, value);
    if (!check.ok) return { ...check, converted: 0, old: roles[key] };
    const old = roles[key];
    let converted = 0;
    if (convert && old && value && old !== value) {
        recordsToConvert(expenses, st, key, old).forEach(e => { if (key === 'stockCategory') e.category = value; else e.item = value; converted++; });
    }
    st.systemRoles = { ...roles, [key]: value };
    ensureRoleItemsAllowed(st);
    return { ok: true, converted, old };
};

// 改名時，綁定跟著走（規則 A）
export const renameRoles = (st, type, oldVal, clean) => {
    const roles = rolesOf(st);
    let changed = false;
    ROLE_KEYS.forEach(k => {
        const hit = roles[k] === oldVal && ((type === 'item' && ROLE_ITEM_KEYS.includes(k)) || (type === 'category' && k === 'stockCategory'));
        if (hit) { roles[k] = clean; changed = true; }
    });
    if (changed) st.systemRoles = roles;
    return changed;
};
// 刪除時，綁定解除（規則 B）；回傳被解除的用途
export const unbindRoles = (st, type, val) => {
    const roles = rolesOf(st);
    const gone = [];
    ROLE_KEYS.forEach(k => {
        const hit = roles[k] === val && ((type === 'item' && ROLE_ITEM_KEYS.includes(k)) || (type === 'category' && k === 'stockCategory'));
        if (hit) { roles[k] = ''; gone.push(k); }
    });
    if (gone.length) st.systemRoles = roles;
    return gone;
};

// 股息項目目前放在哪些「儲蓄投資」類別底下（那些類別的收入不計入月收支表的收入；股息是真正增加的收入，應放收入類別）
export const dividendInNonCons = (st) => {
    const div = rolesOf(st).dividend, map = st.categoryItems || {}, nc = st.nonConsumptionCategories || [];
    if (!div) return [];
    return Object.keys(map).filter(c => nc.includes(c) && Array.isArray(map[c]) && map[c].includes(div));
};

// 刪除前的影響清單（規則 B）：不改任何資料，只回報「會發生什麼」
// 回傳 { used: 歷史紀錄筆數, lines: [說明文字…], hasImpact }
export const describeRemoval = (st, expenses, type, val) => {
    const roles = rolesOf(st);
    const lines = [];
    const field = type === 'category' ? 'category' : (type === 'item' ? 'item' : 'paymentMethod');
    const used = expenses.filter(e => e[field] === val).length;
    ROLE_KEYS.forEach(k => {
        const hit = roles[k] === val && ((type === 'item' && ROLE_ITEM_KEYS.includes(k)) || (type === 'category' && k === 'stockCategory'));
        if (hit) lines.push(`「${ROLE_LABELS[k]}」會變成未指定，影響：${ROLE_EFFECTS[k]}。之後請到「類別與項目 → 股票連動設定」重新指定。`);
    });
    if (type === 'category') {
        const n = (st.fundingRules || []).filter(r => r.category === val).length;
        if (n) lines.push(`${n} 條儲值事件規則的類別會失效，請到「付款與帳單」確認。`);
        if ((st.nonConsumptionCategories || []).includes(val)) lines.push('「儲蓄投資」的屬性設定會被移除。');
        if ((st.passThroughCategories || []).includes(val)) lines.push('「代墊」的屬性設定會被移除。');
        if (st.categoryItems && st.categoryItems[val] !== undefined) lines.push('這個類別在「項目對照」的設定會被移除。');
    } else if (type === 'item') {
        const n = (st.fundingRules || []).filter(r => r.item === val).length;
        if (n) lines.push(`${n} 條儲值事件規則的項目會失效，請到「付款與帳單」確認。`);
        const cats = Object.keys(st.categoryItems || {}).filter(c => Array.isArray(st.categoryItems[c]) && st.categoryItems[c].includes(val));
        if (cats.length) lines.push(`會從這些類別的可選項目中移除：${cats.join('、')}。`);
    } else {
        if ((st.prepaidMethods || []).includes(val)) lines.push('「預付類」的設定會被移除。');
        if ((st.creditCards || []).some(c => c.name === val)) lines.push('信用卡的結帳日設定會被移除。');
    }
    return { used, lines, hasImpact: lines.length > 0 };
};
