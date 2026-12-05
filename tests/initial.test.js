// V27.7 階段三：初始版本（中性預設）、儲蓄投資類別的收入提醒、設定頁拖曳排序、勾選合計的 +/- 符號
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { withDefaultSettings, neutralSettings, initialSettings, isFreshStart, neutralCategories, neutralItems, NEUTRAL_PAYMENTS, calcLedger, classifyRecord } from '../js/logic/ledger.js';
import { isSavingIncome, savingIncomeNote, findSavingIncome, checkRecord } from '../js/logic/datacheck.js';
import { buildImportPreview } from '../js/logic/importer.js';
import { recordItemChoices } from '../js/logic/roles.js';
import { moveBefore, slotFromPoint, orderCategoryKeys, orderItemsWithin } from '../js/logic/sortlist.js';

const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8');
const html = read('index.html');

// ---------- 中性預設 ----------
test('中性預設：類別順序、沒有代墊類別、預付卡為預付類、股票連動名稱仍可對上', () => {
    const st = neutralSettings();
    assert.deepEqual(Object.keys(st.categoryItems), ['固定支出', '變動支出', '儲值', '投資儲蓄', '固定收入', '變動收入']);
    assert.deepEqual(st.passThroughCategories, []);
    assert.deepEqual(st.nonConsumptionCategories, ['投資儲蓄']);
    assert.deepEqual(st.prepaidMethods, ['預付卡']);
    assert.deepEqual(st.fundingRules, [{ category: '儲值', item: '預付卡儲值' }]);
    assert.ok(NEUTRAL_PAYMENTS.includes('預付卡') && NEUTRAL_PAYMENTS.length === 5);
    const r = st.systemRoles;   // 預設綁定的名稱都在對照表內
    assert.ok(st.categoryItems[r.stockCategory].includes(r.etfBuy) && st.categoryItems[r.stockCategory].includes(r.etfSell));
    assert.ok(Object.values(st.categoryItems).flat().includes(r.dividend));
    assert.ok(st.categoryItems['變動收入'].includes('股息') && st.categoryItems['變動收入'].includes('利息'));
    assert.deepEqual(neutralCategories(), Object.keys(st.categoryItems));
    assert.ok(neutralItems().includes('房租') && neutralItems().length === new Set(neutralItems()).size);
});
test('中性預設：不含任何個人化名稱；預設類別都有顏色', async () => {
    const txt = JSON.stringify(neutralSettings()) + JSON.stringify(NEUTRAL_PAYMENTS);
    for (const w of ['國泰', '玉山', '悠遊卡', '墊付', '全聯', '每月費用', '給家裡']) assert.ok(!txt.includes(w), w);
    const { DEFAULT_CATEGORY_COLORS } = await import('../js/logic/ledger.js');
    neutralCategories().forEach(c => assert.ok(DEFAULT_CATEGORY_COLORS[c], c + ' 沒有預設顏色'));
});
test('只有全新使用者才套用中性預設；有設定或有紀錄的一律不動', () => {
    assert.equal(isFreshStart(null, false), true);
    assert.equal(isFreshStart({}, false), true);
    assert.equal(isFreshStart({ creditCards: [] }, false), false, '已有設定');
    assert.equal(isFreshStart(null, true), false, '已有紀錄');
    assert.deepEqual(initialSettings(null, false).passThroughCategories, []);
    // 既有使用者：缺欄位時仍補舊預設（墊付），行為不變
    assert.deepEqual(initialSettings({ creditCards: [] }, false).passThroughCategories, ['墊付']);
    assert.deepEqual(initialSettings(null, true).passThroughCategories, ['墊付']);
    const mine = { categoryItems: { 我的類別: ['我的項目'] }, passThroughCategories: [], nonConsumptionCategories: ['我的類別'] };
    const out = initialSettings(mine, true);
    assert.deepEqual(out.categoryItems, mine.categoryItems);
    assert.deepEqual(out.nonConsumptionCategories, ['我的類別']);
});
test('中性預設算得出月收支：薪資是收入、投資儲蓄是儲蓄投資、其餘是消費', () => {
    const st = neutralSettings();
    const list = [
        { type: '收入', date: '2026-10-01', category: '固定收入', item: '薪資', amount: 50000 },
        { type: '收入', date: '2026-10-05', category: '變動收入', item: '股息', amount: 100 },
        { type: '支出', date: '2026-10-02', category: '固定支出', item: '房租', amount: 12000 },
        { type: '支出', date: '2026-10-03', category: '投資儲蓄', item: 'ETF投資', amount: 5000 }
    ];
    const m = calcLedger(list, st).months['2026-10'];
    assert.equal(m.income, 50100); assert.equal(m.consume, 12000); assert.equal(m.buy, 5000);
});

// ---------- 儲蓄投資類別的收入提醒 ----------
test('收入記在儲蓄投資類別（ETF 賣出除外）才提醒；一般收入、代墊、支出都不提醒', () => {
    const st = withDefaultSettings(null);
    const rec = (o) => ({ type: '收入', category: '投資儲蓄', item: '定存', amount: 1000, ...o });
    assert.equal(isSavingIncome(rec(), st), true);
    assert.equal(isSavingIncome(rec({ item: 'ETF賣出' }), st), false, 'ETF 賣出是正常的賣出收入');
    assert.equal(isSavingIncome(rec({ category: '變動收入', item: '股息' }), st), false);
    assert.equal(isSavingIncome(rec({ category: '墊付' }), st), false);
    assert.equal(isSavingIncome(rec({ type: '支出' }), st), false);
    assert.equal(isSavingIncome(rec(), null), false, '沒有設定就不判斷');
    // 與月收支表的歸類一致：提醒的，正是「儲蓄投資類別、不算收入」的那一批
    assert.equal(classifyRecord(rec(), st), 'saving');
});
test('提醒文字：說明股息利息移到一般消費屬性的類別、儲蓄項目可留在這裡', () => {
    const t = savingIncomeNote();
    assert.equal(t, '股息、利息請移到類別屬性為一般消費的類別；儲蓄項目則可歸納於此。');
    assert.ok(!t.includes('不會算進'), '存入／領回都是正常用法，不能暗示收入被忽略');
    const st = withDefaultSettings(null);
    const out = checkRecord({ type: '收入', category: '投資儲蓄', item: '定存', paymentMethod: '付現' }, { categoryItems: { 投資儲蓄: ['定存'] }, hidden: [], settings: st });
    assert.deepEqual(out, [savingIncomeNote()]);
    assert.deepEqual(checkRecord({ type: '收入', category: '變動收入', item: '股息', paymentMethod: '付現' }, { categoryItems: st.categoryItems, hidden: [], settings: st }), []);
    // 沒帶 settings（舊呼叫方式）不會多出這個提醒
    assert.deepEqual(checkRecord({ type: '收入', category: '投資儲蓄', item: '定存' }, { categoryItems: { 投資儲蓄: '*' }, hidden: [] }), []);
});
test('既有紀錄統計：筆數與合計', () => {
    const st = withDefaultSettings(null);
    const list = [{ id: 1, type: '收入', category: '投資儲蓄', item: '定存', amount: 800 }, { id: 2, type: '收入', category: '投資儲蓄', item: '股息', amount: 200 },
        { id: 3, type: '收入', category: '投資儲蓄', item: 'ETF賣出', amount: 9999 }, { id: 4, type: '支出', category: '投資儲蓄', item: 'ETF投資', amount: 5 }];
    const r = findSavingIncome(list, st);
    assert.deepEqual([r.count, r.total, r.ids], [2, 1000, [1, 2]]);
});
test('匯入預覽：標出收入記在儲蓄投資類別的列（仍可匯入）；空白欄位用傳入的預設', () => {
    const st = withDefaultSettings(null);
    const rows = [{ '收支類型': '收入', '日期': '2026-10-01', '類別': '投資儲蓄', '項目': '定存', '金額': 1000, '付款方式': '轉帳' },
        { '收支類型': '收入', '日期': '2026-10-01', '類別': '變動收入', '項目': '股息', '金額': 10, '付款方式': '轉帳' },
        { '金額': 5, '日期': '2026-10-02' }];
    const p = buildImportPreview(rows, [], [], [], st.categoryItems, '2026-10-30', null, [], st, { category: '固定支出', item: '房租', payment: '現金' });
    assert.equal(p.expenses[0].savingIncome, true); assert.equal(!!p.expenses[0].invalid, false);
    assert.equal(p.expenses[1].savingIncome, false);
    assert.deepEqual([p.expenses[2].category, p.expenses[2].item, p.expenses[2].paymentMethod], ['固定支出', '房租', '現金']);
    const p2 = buildImportPreview(rows.slice(2), [], [], [], st.categoryItems, '2026-10-30', null);   // 舊呼叫方式維持舊預設
    assert.deepEqual([p2.expenses[0].category, p2.expenses[0].item, p2.expenses[0].paymentMethod], ['變動支出', '其他', '付現']);
});

// ---------- 拖曳排序（純邏輯） ----------
test('moveBefore：往前、往後、原地不動（回傳同一個陣列）、越界不動', () => {
    const a = ['a', 'b', 'c', 'd'];
    assert.deepEqual(moveBefore(a, 0, 3), ['b', 'c', 'a', 'd']);
    assert.deepEqual(moveBefore(a, 3, 1), ['a', 'd', 'b', 'c']);
    assert.deepEqual(moveBefore(a, 1, 4), ['a', 'c', 'd', 'b']);
    assert.equal(moveBefore(a, 1, 1), a); assert.equal(moveBefore(a, 1, 2), a);
    assert.equal(moveBefore(a, 9, 0), a); assert.equal(moveBefore(a, 0, 9), a);
    assert.deepEqual(a, ['a', 'b', 'c', 'd'], '不改動原陣列');
});
test('slotFromPoint：橫向換行的標籤看左右半邊；直排清單看上下半邊；游標在空隙取最近的', () => {
    const r = (l, t, w = 40, h = 20) => ({ left: l, top: t, right: l + w, bottom: t + h });
    const rects = [r(0, 0), r(50, 0), r(100, 0), r(0, 30), r(50, 30)];
    assert.equal(slotFromPoint(rects, 5, 5), 0);
    assert.equal(slotFromPoint(rects, 35, 5), 1);
    assert.equal(slotFromPoint(rects, 145, 5), 3, '第一行最右邊之後 → 排在第三個之後（第四個之前）');
    assert.equal(slotFromPoint(rects, 5, 40), 3);
    assert.equal(slotFromPoint(rects, 95, 40), 5);
    assert.equal(slotFromPoint([], 1, 1), 0);
    const col = [r(0, 0, 100), r(0, 30, 100), r(0, 60, 100)];
    assert.equal(slotFromPoint(col, 50, 5, 'y'), 0); assert.equal(slotFromPoint(col, 50, 18, 'y'), 1); assert.equal(slotFromPoint(col, 50, 200, 'y'), 3);
});
test('類別順序同步寫回類別對照表的鍵；項目順序同步寫回各類別的項目（* 不動）', () => {
    const map = { A: ['x', 'y', 'z'], B: '*', C: ['z', 'x'] };
    assert.deepEqual(Object.keys(orderCategoryKeys(map, ['C', 'A', 'B'])), ['C', 'A', 'B']);
    assert.deepEqual(Object.keys(orderCategoryKeys(map, ['B'])), ['B', 'A', 'C'], '沒在清單裡的接在後面，不遺失');
    const o = orderItemsWithin(map, ['z', 'y', 'x']);
    assert.deepEqual(o.A, ['z', 'y', 'x']); assert.equal(o.B, '*'); assert.deepEqual(o.C, ['z', 'x']);
    assert.deepEqual(orderItemsWithin({ A: ['p', 'x'] }, ['x']).A, ['x', 'p'], '不在清單的接在後面');
});

// ---------- 選項模組：全新使用者與排序 ----------
const store = {};
globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
globalThis.Vue = { ref: v => ({ value: v }), computed: fn => ({ get value() { return fn(); } }), watch() {} };
const { useOptions } = await import('../js/features/options.js');
const mkOptions = ({ fresh, settings, expenses = [] }) => {
    Object.keys(store).forEach(k => delete store[k]);
    const r = (v) => ({ value: v });
    const ctx = { STORAGE_KEY_CATEGORIES: 'cats', STORAGE_KEY_ITEMS: 'items', STORAGE_KEY_PAYMENTS: 'pays', STORAGE_KEY_BLACKLIST: 'black',
        selectedCategoryFilters: r([]), selectedItemFilters: r([]), selectedPaymentFilters: r([]), appSettings: r(settings), expenses: r(expenses), showExpenseModal: r(false), expenseForm: r({}),
        askInput: async () => '', askConfirm: async () => true, pushToCloud() {}, freshStart: r(fresh) };
    const api = useOptions(ctx); api.refreshDynamicOptions();
    return { api, ctx };
};
test('全新使用者的選單清單＝中性預設；既有使用者（沒存過清單）仍是舊預設', () => {
    const a = mkOptions({ fresh: true, settings: neutralSettings() }).api;
    assert.deepEqual(a.categoriesList.value, ['固定支出', '變動支出', '儲值', '投資儲蓄', '固定收入', '變動收入']);
    assert.deepEqual(a.paymentMethodsList.value, ['現金', '信用卡', '轉帳', '行動支付', '預付卡']);
    assert.ok(a.itemsList.value.includes('房租') && !a.itemsList.value.includes('剪頭髮'));
    const b = mkOptions({ fresh: false, settings: withDefaultSettings(null) }).api;
    assert.ok(b.categoriesList.value.includes('墊付') && b.paymentMethodsList.value.includes('國泰信用卡'));
});
test('設定裡的信用卡、預付類付款方式一定出現在選單（不會指向不存在的名稱）', () => {
    const st = neutralSettings(); st.creditCards = [{ name: '我的卡', closingDay: 5 }]; st.prepaidMethods = ['我的預付'];
    const api = mkOptions({ fresh: true, settings: st }).api;
    assert.ok(api.paymentMethodsList.value.includes('我的卡') && api.paymentMethodsList.value.includes('我的預付'));
});
test('排序類別：清單與類別對照表的鍵同順序，並存進本機', () => {
    const { api, ctx } = mkOptions({ fresh: true, settings: neutralSettings() });
    api.sortOptions('category', 3, 0);   // 投資儲蓄 拖到最前面
    assert.equal(api.categoriesList.value[0], '投資儲蓄');
    assert.deepEqual(Object.keys(ctx.appSettings.value.categoryItems).slice(0, 2), ['投資儲蓄', '固定支出']);
    assert.equal(JSON.parse(store.cats)[0], '投資儲蓄');
});
test('排序項目：各類別的項目依同一順序；排序付款方式：第一個就是「記收支」預設', () => {
    const { api, ctx } = mkOptions({ fresh: true, settings: neutralSettings() });
    const at = api.itemsList.value.indexOf('水電瓦斯');
    api.sortOptions('item', at, api.itemsList.value.indexOf('房租'));
    assert.deepEqual(ctx.appSettings.value.categoryItems['固定支出'].slice(0, 2), ['水電瓦斯', '房租']);
    api.sortOptions('payment', 2, 0);
    assert.equal(api.paymentMethodsList.value[0], '轉帳');
    assert.equal(JSON.parse(store.pays)[0], '轉帳');
});
test('原地放下不動：不改清單、不改設定', () => {
    const { api, ctx } = mkOptions({ fresh: true, settings: neutralSettings() });
    const before = ctx.appSettings.value.categoryItems;
    api.sortOptions('category', 1, 1); api.sortOptions('category', 1, 2);
    assert.equal(ctx.appSettings.value.categoryItems, before);
});

// ---------- 畫面（範本與樣式的靜態檢查） ----------
test('勾選合計：儲蓄投資與代墊的金額有 +/- 符號（電腦版＋手機各一份）', () => {
    const cnt = (re) => (html.match(re) || []).length;
    assert.equal(cnt(/fd-xfer-out">-\{\{ formatCurrency\(selectedExpenseStats\.xferOut\)/g), 2);
    assert.equal(cnt(/fd-xfer-in">\+\{\{ formatCurrency\(selectedExpenseStats\.xferIn\)/g), 2);
    assert.equal(cnt(/fd-xfer-out">-\{\{ formatCurrency\(selectedExpenseStats\.advance\)/g), 2);
    assert.equal(cnt(/fd-xfer-(out|in)">\{\{/g), 0, '不能有沒帶符號的金額');
});
test('設定頁：拖曳排序接到三個清單、代墊屬性放進階、付款與帳單維持原本的兩個分頁', () => {
    assert.equal((html.match(/v-fd-sort="/g) || []).length, 3);
    assert.match(html, /\.directive\('fd-sort', FdSort\)/);
    assert.match(html, /"\.\/js\/features\/fd-sort\.js": "\.\/js\/features\/fd-sort\.js\?v=\d+"/);
    assert.match(html, /"\.\/js\/logic\/sortlist\.js": "\.\/js\/logic\/sortlist\.js\?v=\d+"/);
    assert.match(html, /<option v-if="showPassKind \|\| categoryKind\(cat\) === 'pass'" value="pass">代墊<\/option>/);
    assert.match(html, /v-show="payTab === 'rules'"/);
    assert.ok(!html.includes('payAdvOpen') && !html.includes('fd-adv-head'), '不再有進階摺疊區');
    assert.match(html, /<input type="checkbox" :checked="showPassKind" @change="kindAdvanced = \$event\.target\.checked" :disabled="appSettings\.passThroughCategories\.length > 0"/, '已有代墊屬性的類別時，進階屬性勾選要打勾（以屬性判斷）');
    assert.ok(/<span>預付類<\/span>/.test(html), '每張付款方式卡仍有預付類勾選');
    assert.ok(!html.includes('國泰帳戶'), '畫面文字不再寫死國泰帳戶');
    for (const f of ['js/features/state.js', 'js/features/stocks.js', 'js/features/import-export.js', 'js/features/options.js']) assert.ok(!/國泰|玉山/.test(read(f)) || f.endsWith('options.js'), f);
    assert.ok(!read('js/features/state.js').includes("'0050'") && !read('js/features/stocks.js').includes("symbol: '0050'"), '記股票的預設代碼留空');
});
test('每個拖曳把手都在有 data-sort-idx 的子項裡（指令靠它找位置）', () => {
    const containers = html.match(/v-fd-sort="[^"]*"[\s\S]{0,900}?:data-sort-idx="idx"/g) || [];
    assert.equal(containers.length, 3);
    const css = read('css/app.css');
    for (const c of ['.fd-grip', '.fd-sort-bx', '.fd-sort-by']) assert.ok(css.includes(c), c);
});

// ---------- 記收支不列股票買賣項目 ----------
test('記收支的項目選單：不列「股票連動」綁定的 ETF 買進／賣出項目；編輯舊紀錄時保留它原本的項目', () => {
    const st = withDefaultSettings(null);
    const all = ['ETF投資', 'ETF賣出', '定存', '股息'];
    assert.deepEqual(recordItemChoices(all, st), ['定存', '股息']);
    assert.deepEqual(recordItemChoices(all, st, 'ETF賣出'), ['ETF賣出', '定存', '股息'], '舊紀錄原本的項目仍在');
    // 依綁定判斷、不看名稱：改綁成別的名稱後，新名稱被排除、舊名稱就是一般項目
    const st2 = { ...st, systemRoles: { ...st.systemRoles, etfBuy: '買進ETF', etfSell: '賣出ETF' } };
    assert.deepEqual(recordItemChoices(['ETF投資', '買進ETF', '賣出ETF', '定存'], st2), ['ETF投資', '定存']);
    // 沒綁定（空字串）就不排除任何項目
    const st3 = { ...st, systemRoles: { ...st.systemRoles, etfBuy: '', etfSell: '' } };
    assert.deepEqual(recordItemChoices(all, st3), all);
    assert.deepEqual(recordItemChoices(null, st), []);
});
test('記收支預設項目與類別切換都走同一個過濾；表單結尾依警告類型', () => {
    const ex = read('js/features/expenses.js'), su = read('js/features/settings-ui.js');
    assert.ok(ex.includes('recordItems(Object.keys(appSettings.value.categoryItems)[0])[0]'), '預設項目不能是股票買賣項目');
    assert.ok(su.includes('const list = recordItems(ev.target.value, expenseForm.value.item);') && su.includes('list = recordItems(expenseForm.value.category, cur)'));
    assert.match(html, /formCheckOnlyNote \? '只是提醒，仍可儲存。'/);
    assert.ok(su.includes('formCheck.value.every(w => w === savingIncomeNote())'));
});

// ---------- 初始化 ----------
test('初始化視窗：兩個入口都改名、三種範圍、各自的確認字、手機單欄', () => {
    assert.equal((html.match(/<span>初始化<\/span>/g) || []).length, 2);
    assert.ok(!html.includes('<span>清空重來</span>'));
    for (const v of ['data', 'settings', 'all']) assert.ok(html.includes(`name=\"resetMode\" value=\"${v}\"`.replace(/\\/g, '')), v);
    for (const w of ['清除資料', '還原設定', '全部初始化']) assert.ok(html.includes(`<b class="block text-sm text-slate-100">${w}</b>`), w);
    assert.match(html, /:disabled="!resetMode \|\| resetConfirmText\.trim\(\) !== resetWord"/);
    const su = read('js/features/settings-ui.js');
    assert.ok(su.includes("{ data: '清空', settings: '還原', all: '初始化' }"));
    assert.ok(su.includes('resetAllData(mode)'));
    const css = read('css/app.css');
    for (const c of ['.fd-reset-opt', '.fd-reset-box', '.fd-reset-actions']) assert.ok(css.includes(c), c);
});
test('初始化流程：data 只清資料、settings 只還原設定、all 兩者；不動 API 連線設定', () => {
    const y = read('js/features/sync-ui.js');
    assert.ok(y.includes("if (mode !== 'settings') clearRecords();") && y.includes("if (mode !== 'data') restoreSettings();"));
    const body = y.slice(y.indexOf('const restoreSettings'), y.indexOf('const resetAllData'));
    assert.ok(!body.includes('STORAGE_KEY_GAS_URL') && !body.includes('gasApiUrl'), '不可動雲端連線設定');
    assert.ok(body.includes('neutralSettings()') && body.includes('refreshDynamicOptions()'));
    assert.ok(y.includes('pushNow(mode !== \'settings\')'));
});

test('提醒的三個位置都只用同一句話，不再說「不會算進收入」', () => {
    assert.ok(!html.includes('不會算進月收支表的收入'));
    assert.ok(html.includes('有 {{ importSummary.exp.savingIn }} 筆收入記在儲蓄投資類別（仍會匯入）：股息、利息請移到類別屬性為一般消費的類別；儲蓄項目則可歸納於此。'));
    assert.ok(html.includes('筆收入記在儲蓄投資類別（合計 {{ formatCurrency(savingIncomeInfo.total) }}）。股息、利息請移到類別屬性為一般消費的類別；儲蓄項目則可歸納於此。'));
});

// ---------- 階段三 e：文字、清單式 ⓘ、屬性說明手機版、預設項目 ----------
test('中性預設的投資儲蓄類別有「定存儲蓄」「定存提領」；它們不是股票買賣項目，記收支看得到', () => {
    const st = neutralSettings();
    assert.deepEqual(st.categoryItems['投資儲蓄'], ['ETF投資', 'ETF賣出', '定存儲蓄', '定存提領']);
    assert.deepEqual(recordItemChoices(st.categoryItems['投資儲蓄'], st), ['定存儲蓄', '定存提領']);
    const rec = (item, type) => ({ type, category: '投資儲蓄', item, amount: 100 });
    assert.equal(classifyRecord(rec('定存儲蓄', '支出'), st), 'saving');   // 存入
    assert.equal(classifyRecord(rec('定存提領', '收入'), st), 'saving');   // 領回
});
test('狀態文字與標題：當前記錄…、儲值事件標題不再有括號', () => {
    assert.ok(html.includes("'當前記錄都符合對照表'") && html.includes("'當前記錄的付款方式都存在於清單'"));
    assert.ok(!html.includes('所有既有紀錄都符合對照表') && !html.includes('所有既有紀錄的付款方式都還在清單內'));
    assert.ok(html.includes('<h4 class="text-sm font-semibold text-slate-200">儲值事件</h4>'));
    assert.ok(!html.includes('儲值事件（先出錢、之後才分項使用）'));
});
test('設定頁的 ⓘ 內容一律用清單；屬性說明（儲蓄投資、代墊）手機收進 ⓘ、電腦逐項顯示', () => {
    for (const lab of ['進階屬性', '增刪選項說明', '股票連動設定是什麼', '付款方式說明', '儲蓄投資屬性說明', '代墊屬性說明']) assert.ok(html.includes(`<fd-info label="${lab}" list>`), lab);
    assert.ok(read('js/features/info.js').includes("'fd-tip-bulleted': list"));
    const css = read('css/app.css');
    assert.match(css, /\.fd-tip-bulleted \.fd-tip-line::before \{ content: '•'/);
    assert.equal((html.match(/<ul class="fd-attr fd-hint-d">/g) || []).length, 2);
    assert.ok(html.includes('支出：股票、ETF 買進計入月收支表「投資淨投入」') && html.includes('先替別人付款、之後會收回的款項'));
    assert.match(css, /\.fd-help-actions \{ justify-content: flex-start; \}/);
    assert.match(css, /@media \(min-width: 768px\) \{ \.fd-help-actions/);
    assert.match(css, /\.fd-hint-stat \{ margin-top: \.75rem; \}/);
    assert.ok(html.includes('<p class="fd-hint-stat">目前符合 {{ fundingMatchCount }} 筆。</p>'));
});
test('ⓘ 外觀跟著文字大小、點擊範圍不縮（::after 往外撐）、不撐高行距', () => {
    const css = read('css/app.css');
    assert.match(css, /\.fd-tip \{ width: 1\.1em; height: 1\.1em; min-width: 14px; min-height: 14px; margin-block: -\.25rem; \}/);
    assert.match(css, /\.fd-tip-btn::after \{[^}]*inset: -\.5rem/);
});
