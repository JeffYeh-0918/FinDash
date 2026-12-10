// V27.7 階段三：初始版本（中性預設）、儲蓄投資類別的收入提醒、設定頁拖曳排序、勾選合計的 +/- 符號
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { withDefaultSettings, neutralSettings, initialSettings, isFreshStart, neutralCategories, neutralItems, NEUTRAL_PAYMENTS, calcLedger, classifyRecord } from '../js/logic/ledger.js';
import { isSavingIncome, savingIncomeNote, findSavingIncome, checkRecord } from '../js/logic/datacheck.js';
import { buildImportPreview } from '../js/logic/importer.js';
import { recordItemChoices } from '../js/logic/roles.js';
import { GUIDE_STEPS, defaultGuide, parseGuide, stepStatus, summarizeGuide, shouldShowGuide, markSeen, markSkipped } from '../js/logic/guide.js';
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
    assert.match(html, /formCheckOnlyNote \? '只是提醒，仍可儲存' : '仍可儲存，之後可到設定修正'/);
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
    for (const lab of ['進階屬性', '增刪選項說明', '股票連動設定是什麼', '付款方式說明', '屬性說明']) assert.ok(html.includes(`<fd-info label="${lab}" list>`), lab);
    assert.ok(read('js/features/info.js').includes("'fd-tip-bulleted': list"));
    const css = read('css/app.css');
    assert.match(css, /\.fd-tip-bulleted \.fd-tip-line::before \{ content: '•'/);
    assert.equal((html.match(/<ul class="fd-attr fd-hint-d">/g) || []).length, 0, 'stage4h：屬性說明改放在展開列裡的 ⓘ，電腦、手機一致');
    assert.ok(html.includes('支出：股票、ETF 買進計入月收支表「投資淨投入」') && html.includes('先替別人付款、之後會收回的款項'));
    assert.match(css, /\.fd-help-actions \{ justify-content: flex-start; \}/);
    assert.match(css, /@media \(min-width: 768px\) \{ \.fd-help-actions/);
    assert.match(css, /\.fd-hint-stat \{ margin-top: var\(--sp-3\); \}/);
    assert.ok(html.includes('<p class="fd-hint-stat">目前符合 {{ fundingMatchCount }} 筆。</p>'));
});
test('ⓘ 外觀跟著文字大小、點擊範圍不縮（::after 往外撐）、不撐高行距', () => {
    const css = read('css/app.css');
    assert.match(css, /\.fd-tip \{ width: 1\.1em; height: 1\.1em; min-width: 14px; min-height: 14px; margin-block: -\.25rem; \}/);
    assert.match(css, /\.fd-tip-btn::after \{[^}]*inset: -\.5rem/);
});

// ---------- V27.7 階段四：快速開始卡；電腦版逐行說明也用「•」 ----------
test('電腦版逐行說明（p.fd-hint-d）與手機 ⓘ 清單一致，用「•」；統計行不加', () => {
    const css = read('css/app.css');
    assert.match(css, /@media \(min-width: 640px\) \{ p\.fd-hint-d \{ position: relative; padding-left: 1rem; \} p\.fd-hint-d::before \{ content: '•'/);
    assert.ok(!/\.fd-hint-stat::before/.test(css));
    assert.equal((html.match(/<p class="fd-hint-d">/g) || []).length, 7, '增刪選項 3 行＋付款方式 4 行');
});
// ---------- 新手導覽（闖關路徑圖） ----------
test('導覽關卡：五關、只有「股票」是選用（沒有投資的人可以略過）', () => {
    assert.deepEqual(GUIDE_STEPS.map(x => x.id), ['first', 'pay', 'cat', 'stock', 'report']);
    assert.deepEqual(GUIDE_STEPS.map(x => x.required), [true, true, true, false, true]);
    GUIDE_STEPS.forEach(x => assert.ok(x.short.length <= 3 && x.title && x.desc && x.action && x.skip, x.id));
});
test('關卡狀態：記帳／股票看資料，其餘看有沒有開過畫面；通過優先於略過', () => {
    const g = defaultGuide(), none = { hasExpense: false, hasStock: false };
    assert.equal(stepStatus('first', none, g), 'todo');
    assert.equal(stepStatus('first', { hasExpense: true }, g), 'done');
    assert.equal(stepStatus('stock', { hasStock: true }, g), 'done');
    assert.equal(stepStatus('pay', none, g), 'todo');
    assert.equal(stepStatus('pay', none, markSeen(g, 'pay')), 'done');
    assert.equal(stepStatus('cat', none, markSkipped(g, 'cat')), 'skipped');
    assert.equal(stepStatus('cat', none, markSeen(markSkipped(g, 'cat'), 'cat')), 'done');
    const g2 = markSeen(g, 'pay'); assert.equal(markSeen(g2, 'pay'), g2, '重複標記回傳同一個物件');
    assert.deepEqual(g, defaultGuide(), '不改動原物件');
});
test('進度：必要關卡（含月收支表）處理完才算 requiredResolved；五關都處理完才 allResolved', () => {
    let g = defaultGuide();
    let s = summarizeGuide({ hasExpense: false, hasStock: false }, g);
    assert.deepEqual([s.total, s.doneCount, s.resolvedCount, s.requiredResolved, s.allResolved, s.firstTodoId], [5, 0, 0, false, false, 'first']);
    s = summarizeGuide({ hasExpense: true, hasStock: false }, markSkipped(markSeen(g, 'pay'), 'cat'));
    assert.deepEqual([s.doneCount, s.resolvedCount, s.requiredResolved, s.allResolved, s.firstTodoId], [2, 3, false, false, 'stock']);
    s = summarizeGuide({ hasExpense: true, hasStock: false }, markSkipped(['pay', 'cat', 'report'].reduce(markSeen, g), 'stock'));
    assert.deepEqual([s.requiredResolved, s.allResolved, s.firstTodoId], [true, true, '']);
    s = summarizeGuide({ hasExpense: true, hasStock: true }, ['pay', 'cat', 'report'].reduce(markSeen, g));
    assert.deepEqual([s.allResolved, s.firstTodoId, s.steps.map(x => x.n)], [true, '', [1, 2, 3, 4, 5]]);
});
test('顯示條件：空資料的新使用者看得到；開始後記了資料仍在；關閉、同步中、老使用者都不顯示', () => {
    const g = defaultGuide();
    assert.equal(shouldShowGuide({ g, syncing: false, isEmpty: true }), true);
    assert.equal(shouldShowGuide({ g, syncing: false, isEmpty: false }), false, '已有資料的老使用者');
    assert.equal(shouldShowGuide({ g: { ...g, started: true }, syncing: false, isEmpty: false }), true, '記了第一筆後導覽還在');
    assert.equal(shouldShowGuide({ g: { ...g, started: true, closed: true }, syncing: false, isEmpty: true }), false);
    assert.equal(shouldShowGuide({ g, syncing: true, isEmpty: true }), false, '第一次同步完成前不顯示');
});
test('讀取本機存的導覽進度：壞資料當全新；舊版快速開始卡關過就視為已關閉', () => {
    assert.deepEqual(parseGuide(null), defaultGuide());
    assert.deepEqual(parseGuide('{壞掉'), defaultGuide());
    assert.deepEqual(parseGuide('[]'), defaultGuide());
    assert.equal(parseGuide(null, true).closed, true);
    const ok = parseGuide(JSON.stringify({ started: true, closed: false, finished: false, seen: { pay: true, 亂寫: true }, skipped: { cat: 'yes' } }));
    assert.deepEqual([ok.started, ok.seen, ok.skipped], [true, { pay: true }, {}]);
});
test('依序闖關：第一個還沒處理的關卡之後都鎖住；前面的可以回頭看；全部處理完就都解鎖', () => {
    const none = { hasExpense: false, hasStock: false }, g = defaultGuide();
    let s = summarizeGuide(none, g);
    assert.deepEqual(s.steps.map(x => x.locked), [false, true, true, true, true]);
    s = summarizeGuide({ hasExpense: true }, markSeen(g, 'pay'));
    assert.deepEqual(s.steps.map(x => x.locked), [false, false, false, true, true], '第 3 關是目前的關卡，第 4、5 關鎖住');
    s = summarizeGuide({ hasExpense: true, hasStock: true }, ['pay', 'cat', 'report'].reduce(markSeen, g));
    assert.deepEqual(s.steps.map(x => x.locked), [false, false, false, false, false]);
    s = summarizeGuide({ hasExpense: true }, markSkipped(markSeen(g, 'pay'), 'cat'));
    assert.deepEqual(s.steps.map(x => x.locked), [false, false, false, false, true], '略過也算處理過，會解鎖下一關');
});
test('完成動畫要等回到路徑圖：held 的關卡先當作還沒通過（下一關維持鎖住），放開後才通過', () => {
    const none = { hasExpense: false, hasStock: false }, g = markSeen(defaultGuide(), 'pay');
    assert.equal(stepStatus('pay', none, g, { pay: true }), 'todo');
    assert.equal(stepStatus('pay', none, g, { pay: false }), 'done');
    assert.equal(stepStatus('pay', none, g), 'done');
    const facts = { hasExpense: true };
    let s = summarizeGuide(facts, g, { pay: true });
    assert.deepEqual([s.steps[1].status, s.steps[2].locked, s.firstTodoId], ['todo', true, 'pay']);
    s = summarizeGuide(facts, g, {});
    assert.deepEqual([s.steps[1].status, s.steps[2].locked, s.firstTodoId], ['done', false, 'cat']);
});
test('導覽畫面：新使用者強制進入（沒有 ✕、沒有守門與圓點氣泡）、說明卡疊放與按鈕固定、導覽換色', () => {
    assert.match(html, /<div v-if="showGuideOverlay" class="fd-guide-overlay" role="dialog" aria-modal="true" aria-label="新手導覽">/);
    assert.ok(!html.includes('fd-guide-tab'), 'logo 下方的導覽頁籤已移除（入口改放進「單次設定」群組）');
    assert.equal((html.match(/<button type="button" class="fd-tool" data-guide-target="entry" @click="openGuide">/g) || []).length, 2, '電腦側欄與手機選單的「單次設定」最上面各一個入口');
    for (const grp of html.split('<div class="fd-group">單次設定</div>').slice(1)) assert.ok(/^\s*<button type="button" class="fd-tool" data-guide-target="entry"/.test(grp), '入口是「單次設定」群組的第一項');
    assert.ok(!html.includes('<button v-if="!showGuide" type="button" class="fd-tool"'), '側欄內那份重複的入口已刪除');
    for (const gone of ['fd-hotspot', 'fd-coach', 'is-beacon', 'guideBeacon', 'guideCoach', 'guideGate', 'requestCloseGuide']) assert.ok(!html.includes(gone), gone + ' 已移除');
    assert.ok(html.includes('<button v-if="guideVoluntary" type="button" class="fd-guide-x" @click="closeGuideOverlay" aria-label="關閉新手導覽">'), '✕ 只有自願開啟（已完成或老使用者）時才有');
    assert.ok(html.includes("'fd-guide-min': showGuidePill"));
    assert.match(html, /<ol class="fd-map">/);
    assert.ok(html.includes('<span class="fd-node-num">{{ s.n }}</span>') && html.includes('class="fd-node-check"'));
    assert.ok(html.includes(':disabled="s.locked"') && html.includes("'is-locked': s.locked"));
    assert.ok(html.includes("'is-ready': guideSummary.requiredResolved, 'is-reached': guideSummary.allResolved"));
    assert.equal((html.match(/M7 20\.5V3\.5M7 3\.5h10l-2 4 2 4H7/g) || []).length, 2, '旗幟圖示（路徑以 x=12、y=12 為中心）');
    assert.match(html, /<div class="fd-guide-stage">/);
    assert.ok(html.includes("{ 'is-active': guideAtEnd }") && html.includes('<h4 class="fd-guide-h"><span>全部走完了！</span></h4>'));
    assert.ok(html.includes('@click="finishGuide">{{ guideVoluntary ? \'關閉導覽\' : \'完成導覽，開始記帳\' }}</button>'), '完成鈕在終點卡的按鈕位置');
    assert.match(html, /<p v-if="guideSummary\.allResolved" class="fd-guide-note">已經有舊資料？/, '備註在整張卡片最下方，五關處理完才出現');
    assert.ok(!html.includes('fd-guide-foot') && !html.includes('fd-guide-finish'));
    assert.match(html, /<button v-if="showGuidePill" type="button" class="fd-guide-pill" @click="returnToGuide">/);
    assert.equal((html.match(/<button type="button" class="fd-empty-btn fd-btn-primary" @click="openExpenseModal\(\)">記第一筆收支<\/button>/g) || []).length, 2);
    for (const lab of ['付款方式小提醒', '類別與項目小提醒']) assert.ok(html.includes(`<fd-info label="${lab}" list>`), lab);
    const su = read('js/features/settings-ui.js');
    assert.ok(su.includes('const guideForced = computed(() => shouldShowGuide('), '新使用者強制');
    assert.ok(su.includes('const showGuideOverlay = computed(() => guideShown.value && !guideMin.value);'));
    assert.ok(su.includes('const guideVoluntary = computed(() => guideOpen.value && !guideForced.value);'));
    assert.ok(su.includes('if (guideVoluntary.value) { closeGuideOverlay(); return; }'), '自願模式的完成／關閉不跳確認');
    assert.ok(su.includes("title: '都準備好了嗎？'") && !su.includes('要先收起導覽嗎'), '只有強制模式的完成才有對話式確認');
    assert.equal((su.match(/confirmText: '開始紀錄', cancelText: '再看看'/g) || []).length, 1);
    const msg = su.match(/message: '([^']+)'/)[1].split('\\n');
    assert.deepEqual(msg.map(x => x.length > 0), [true, true, false, true, true], '兩句一組，中間空一行');
    for (const part of msg) assert.ok(part.length <= 16, `對話文字每行不超過 16 字：${part}`);
    assert.ok(su.includes('const startGuide = () => { if (!guide.value.started && !guideVoluntary.value)'), '自願模式不記「開始過」，老使用者下次不會被強制');
    assert.ok(su.includes("guideSummary.value.allResolved && !guideSelected.value"));
    assert.ok(su.includes("watch(activeTab, (v) => { if (guideMin.value && v !== 'monthly') returnToGuide(); });"));
    assert.ok(read('js/features/sync-ui.js').includes("if (mode === 'all' && ctx.resetGuide) ctx.resetGuide();"));
    assert.ok(!read('js/features/expenses.js').includes('guideGate') && !read('js/features/stocks.js').includes('guideGate'));
    const css = read('css/app.css');
    for (const c of ['.fd-map-li::before', '.fd-node.is-done .fd-node-check', '@keyframes fd-node-pop', '@keyframes fd-node-draw', '@keyframes fd-node-pulse', 'prefers-reduced-motion', '.fd-guide-overlay {', '.fd-map-end.is-reached .fd-node-flag', '.fd-node.is-locked', '.fd-app.fd-guide-min .fd-side', '.fd-guide-stage > .fd-guide-panel { grid-area: 1 / 1; visibility: hidden; }']) assert.ok(css.includes(c), c);
    assert.ok(!css.includes('.fd-quick') && !css.includes('.is-beacon') && !css.includes('.fd-hotspot') && !css.includes('.fd-coach'), '舊的樣式已移除');
    // 換色（stage4h）：導覽相關規則用 --g-hi／--g-solid（深色＝emerald 綠；暖色＝主題色陶土橘 180 83 47），不再用 indigo
    for (const m of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) if (/\.fd-(guide|map|node|spot)/.test(m[1])) assert.ok(!m[2].includes('--c-indigo-'), `導覽規則不該用 indigo：${m[1].trim().slice(0, 50)}`);
    assert.match(css, /:root \{ --g-hi: 52 211 153; --g-solid: 4 120 87; \}/);
    assert.match(css, /:root\[data-theme="light"\] \{ --g-hi: 180 83 47; --g-solid: 180 83 47; \}/);
    assert.match(css, /\.fd-node\.is-current \{[^}]*color: #fff;/, '實心底上的字是白色');
    assert.match(css, /\.fd-guide-panel \{ display: flex; flex-direction: column;/);
    assert.match(css, /\.fd-guide-actions \{[^}]*margin-top: auto; padding-top: var\(--sp-3\);/, '按鈕固定在說明卡底部，各關位置一致');
    assert.match(css, /\.fd-node\.is-done \{ border-color: rgb\(var\(--g-hi\) \/ \.55\); background: linear-gradient\(rgb\(var\(--g-solid\) \/ \.14\), rgb\(var\(--g-solid\) \/ \.14\)\), rgb\(var\(--t-slate-950\)\);/, '通過的關卡是淡色，但底下仍是實心');
    assert.ok(!/\.fd-node\.is-locked \{[^}]*opacity/.test(css), '鎖住的關卡不用透明度');
    assert.match(css, /\.fd-node-flag svg \{ display: block;/, '旗幟圖示置中');
    assert.match(css, /\.fd-map \{ --node: 2rem;/, '手機節點縮小');
    assert.match(css, /\.fd-node::after \{ content: ''; position: absolute; inset: -6px;/, '縮小後點擊範圍仍夠大');
    const z = Number(css.match(/\.fd-guide-overlay \{[^}]*z-index: (\d+)/)[1]);
    assert.ok(z > 40 && z < 60, '在底部導覽列（40）之上、各設定視窗（60 以上）之下');
});
test('V27.7 4g：KPI 間距＝卡片間距、圖例離橫軸、股票連動卡版面、ETF 篩選抽屜、彈窗不被切掉、按鈕列固定底部', () => {
    const css = read('css/app.css');
    assert.match(css, /\.fd-kpis \{ gap: var\(--sp-4\); \}/);
    assert.match(css, /\.fd-chart-foot \{ margin-top: var\(--sp-4\); \}/);
    // 股票連動卡：名稱與筆數疊在左邊、下拉在右邊同一列
    assert.ok(html.includes('<div class="fd-role-head">') && html.includes('<div class="fd-role-main">') && html.includes('class="fd-role-sel '));
    assert.match(css, /\.fd-role-head \{ display: flex; align-items: flex-start; justify-content: space-between;/);
    // ETF 篩選抽屜：沿用日常收支的抽屜（同一組狀態與樣式），手機／平板才啟用
    assert.ok(html.includes('id="stock-filters"') && html.includes("filterOpenOn('investments')") === false);
    assert.ok(html.includes("<div v-if=\"filterDrawerMode && activeTab === 'investments'\" class=\"fd-fscrim\""));
    assert.ok(html.includes("<div v-if=\"filterDrawerMode && activeTab === 'expenses'\" class=\"fd-fscrim\""));
    assert.ok(html.includes("(activeTab === 'expenses' || activeTab === 'investments') && filterDrawerMode && !filterDrawerOpen"), '漏斗鈕兩個分頁都有');
    assert.ok(html.includes('@click="resetStockFilters">重設篩選器</button>') && html.includes('完成（{{ filteredStockTrades.length }} 筆）'));
    assert.equal((css.match(/:is\(#expense-filters, #stock-filters\)\.fd-fdrawer/g) || []).length, 3, '抽屜樣式也套用到 ETF');
    assert.ok(!/#expense-filters\.fd-fdrawer/.test(css));
    const mc = read('js/features/mobile-cards.js');
    assert.ok(mc.includes("activeTab.value === 'investments'") && mc.includes("document.querySelector('.fd-fdrawer.is-open .fd-fd-close')"));
    // 置中的彈窗：內容比螢幕高時不被切掉
    assert.match(css, /\[data-modal\]\.items-center \{ align-items: flex-start; \}\n\[data-modal\]\.items-center > :first-child \{ margin-top: auto; margin-bottom: auto; \}/);
    // 按鈕列固定在底部：8 個彈窗
    assert.equal((html.match(/ fd-sticky-foot[ "]/g) || []).length, 8);
    assert.match(css, /\.fd-sticky-foot \{ position: sticky; bottom: 0;/);
    // 範本沒有被重複貼上（曾因取錯結尾位置多出 390 行）
    assert.equal((html.match(/id="stock-filters"/g) || []).length, 1);
    assert.equal((html.match(/id="expense-filters"/g) || []).length, 1);
});

// ---------- stage4h：聚光燈 ----------
import { spotCandidates, spotCopy, spotCardPlace, SPOT_DELAY_MS } from '../js/logic/guide.js';
test('stage4h 聚光燈：目標順序、文字、說明卡位置', () => {
    assert.deepEqual(spotCandidates('new', 'help'), ['entry', 'tools']);
    assert.deepEqual(spotCandidates('import', 'help'), ['import-help', 'tools']);
    assert.deepEqual(spotCandidates('import', 'file'), ['import-file', 'tools']);
    assert.equal(spotCopy('entry', 'new').skip, '我已有資料，略過');
    assert.equal(spotCopy('import-file', 'import').skip, '先不匯入');
    assert.equal(SPOT_DELAY_MS, 2500);
    const below = spotCardPlace({ x: 20, y: 100, w: 100, h: 40 }, 390, 800);
    assert.equal(below.side, 'below'); assert.ok(below.left >= 12 && below.left + below.width <= 390 - 12);
    assert.equal(spotCardPlace({ x: 20, y: 740, w: 100, h: 40 }, 390, 800).side, 'above');
});
test('stage4h 聚光燈接線：新使用者先看原頁面、點入口才開導覽；略過＝完成，再指匯入說明→匯入檔案', () => {
    const su = read('js/features/settings-ui.js');
    assert.ok(su.includes('const guideShown = computed(() => (guideForced.value && (guide.value.started || guideEntered.value)) || guideOpen.value);'));
    assert.ok(su.includes('guideEntered.value = true; guideOpen.value = true;'));
    assert.ok(su.includes("setGuide({ ...g, started: true, closed: true, finished: true });") && su.includes("startSpot('import', cur &&"));
    assert.ok(su.includes("if (o === 0 && n > 0 && !isSyncing.value && !guide.value.closed && guideEntered.value) startGuide();"), '沒按過入口就記帳，不會突然蓋出導覽');
    assert.ok(su.includes('spotNudge(box, (r.top + r.height / 2) - (b.top + b.height / 2))'), '選單裡看不到的項目自動往中間捲（逐格靠近，不用 smooth 捲動）');
    for (const t of ['entry', 'tools', 'import-file', 'import-help']) assert.ok(html.includes(`data-guide-target="${t}"`), t);
    assert.ok(html.includes('<div v-if="guideSpot" class="fd-spot" :class="{ \'is-under\': guideSpot.under }"'));
    assert.match(read('css/app.css'), /\.fd-spot \{ position: fixed; inset: 0; z-index: 80; pointer-events: none; \}/, '外層不能接收點擊，否則洞裡的按鈕點不到');
    assert.match(read('css/app.css'), /\.fd-spot-block \{[^}]*pointer-events: auto/);
    assert.ok(su.includes("document.addEventListener('wheel', spotBlockScroll") && read('css/app.css').includes('html.fd-spot-lock'), '聚光燈顯示時鎖住捲動');
});

test('stage4h 聚光燈：框框固定、清單捲動；點背景不會關掉選單', () => {
    const su = read('js/features/settings-ui.js');
    assert.ok(su.includes("box.style.paddingBottom = box.clientHeight + 'px'") && su.includes('spotNudge(box, delta)'), '匯入階段：清單底部補空白、逐格把目標捲到框框原位');
    assert.ok(su.includes('hole = spotAnchor;'));
    assert.match(html, /<div v-if="guideSpot" class="fd-spot" :class="[^"]*" role="dialog" aria-label="新手導覽提示" @click\.stop>/, '點擋板不能冒泡到「點外面關閉選單」');
    assert.ok(!su.includes('if (ctx.closeAllDropdowns) ctx.closeAllDropdowns();'), '略過後選單維持開著');
});

// ---------- stage4h 第二階段：設定視窗 ----------
test('stage4h 設定視窗：快照還原（完成＝確認、取消／✕／Esc／點背景＝還原）、暫停上傳、視窗內不顯示復原', () => {
    const md = read('js/features/modals.js'), sy = read('js/data/sync.js');
    assert.ok(md.includes("const SETTING_MODALS = ['showCategoryMapModal', 'showCardSettingsModal'];"));
    assert.ok(md.includes('放棄這次的設定變更？') && md.includes('endSession(true)') && md.includes('endSession(false)'));
    assert.ok(md.includes("if (m.type === 'setting') {"), '點背景、Esc、✕、取消都走 requestClose＝還原');
    assert.ok(sy.includes('if (suppressDirty || hold) return;') && sy.includes('if (!getUrl() || pushing || hold) return false;'), '開著設定視窗時暫停上傳');
    assert.ok(read('js/features/sync-ui.js').includes('holdUpload: (v) => engine.setHold(v)'));
    assert.equal((html.match(/@click="finishSettings\('show(CategoryMap|CardSettings)Modal'\)"/g) || []).length, 2, '兩個設定視窗的「完成」');
    assert.equal((html.match(/@click="requestClose\('show(CategoryMap|CardSettings)Modal'\)" class="px-4 py-2 text-xs fd-btn-ghost">取消/g) || []).length, 2, '兩個設定視窗都有「取消」');
    assert.ok(html.includes('<div v-if="undoToast && !settingsSession"'), '設定視窗內不顯示 10 秒復原');
});
test('stage4h 設定視窗：精簡列表（一次開一個）、展開區不加內層捲軸、不符合卡片摺疊、按鈕列單行', () => {
    assert.ok(html.includes('<div v-if="openCat === cat" class="fd-acc-body">') && html.includes('openCat = openCat === cat ? \'\' : cat'));
    assert.ok(html.includes("openFix === g.key") && html.includes("openFix === 'pay:' + g.key") && html.includes('openPay === pm'));
    assert.ok(!html.includes('max-h-[55vh] overflow-y-auto" v-fd-sort'), '付款方式清單不再有內層捲軸');
    const css = read('css/app.css');
    const body = css.match(/\.fd-acc-body \{[^}]*\}/)[0];
    assert.ok(!/overflow|max-height/.test(body), '展開區用自然高度');
    assert.match(css, /\[data-modal\]\.overflow-y-auto \{ scrollbar-gutter: stable; \}/);
    assert.match(css, /\.fd-foot-btn \{ flex: 0 0 auto; white-space: nowrap; \}/);
    assert.ok(!html.includes('只是提醒，不會自動修改資料。'), '儲蓄投資類別警示不再有這句');
    assert.ok(html.includes('確認匯入 {{ importSummary.exp.will + importSummary.stock.will }} 筆'));
});

test('聚光燈：選單捲動區下方的目標（在畫面外）也要找得到；擋住超過 4 秒就放開', () => {
    const su = read('js/features/settings-ui.js');
    assert.ok(su.includes('const spotShown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };'));
    assert.ok(!/r\.top < window\.innerHeight && r\.left < window\.innerWidth/.test(su), '不能要求目標在畫面內');
    assert.ok(su.includes('Date.now() - spotBusyAt > 4000') && su.includes('endSpot(); return; }'));
});

test('plus4 匯入引導：點「匯入說明」選單與框框留在原位，說明視窗關閉後清單捲一格到「匯入檔案」', () => {
    const su = read('js/features/settings-ui.js');
    assert.ok(su.includes("const keepToolsOpen = () => spotMode.value === 'import' && spotImportStep.value === 'file';") && su.includes('const popBodyClick = () => { if (keepToolsOpen()) return; ctx.closeAllDropdowns(); };'));
    assert.ok(html.includes("if (!(ctx.keepToolsOpen && ctx.keepToolsOpen())) closeAllDropdowns();"), '全頁「點一下就收起選單」的監聽也要尊重匯入引導');
    assert.ok(html.includes('<div class="fd-pop-body" @click="popBodyClick">'));
    assert.ok(su.includes("{ ...spotHold, busy: false, under: true }") && su.includes("if (tgt && !tgt.under) spotHold = tgt;"), '說明視窗開著時遮罩與框框沉到視窗下面維持（元素與位置保留）');
    assert.ok(su.includes('!!guideSpot.value && !guideSpot.value.under'), '沉到視窗下面時不鎖捲動，說明視窗才捲得動');
});
test('plus4 篩選清單配色：日常收支綠、ETF 藍、暖色一律主題色；ETF 空狀態按鈕藍色', () => {
    const css = read('css/app.css');
    assert.equal((html.match(/<multi-select [^>]*tone="stock"/g) || []).length, 4, 'ETF 的四個篩選都標 stock');
    assert.ok(!/class="[^"]*fd-ms-btn[^"]*focus:border-emerald/.test(html) && !html.includes('text-emerald-500">\n                            <span>{{ o.label }}'), '篩選清單不再寫死 emerald');
    assert.match(css, /\.fd-ms\[data-tone="stock"\] \{ --ms-accent: var\(--c-indigo-500\)/);
    assert.match(css, /:root\[data-theme="light"\] \.fd-ms, :root\[data-theme="light"\] \.fd-ms\[data-tone="stock"\] \{ --ms-accent: 180 83 47; --ms-text: var\(--accent-text\); \}/);
    assert.equal((html.match(/class="fd-empty-btn fd-btn-primary is-stock"/g) || []).length, 2);
    assert.match(css, /\.fd-btn-primary\.is-stock \{ background-color: rgb\(var\(--c-indigo-600\)\); \}/);
});
test('plus4 切換開關按下預覽；縮小視窗（手機版面）滑鼠長按進入選取', () => {
    const mo = read('js/features/motion.js'), cd = read('js/features/card-drag.js');
    assert.ok(mo.includes("document.addEventListener('pointerdown'") && mo.includes("box.classList.add('is-pressing')") && mo.includes('pressTimer = setTimeout(clearPress, 500)'));
    assert.match(read('css/app.css'), /\.fd-seg2\.is-pressing::before \{ transition: left \.12s ease-out/);
    assert.ok(cd.includes("matchMedia('(max-width: 1023.98px)').matches") && cd.includes('g.timer = setTimeout(arm, LONG_MS);   // 縮小視窗'), '滑鼠在手機版面也有長按');
    assert.ok(cd.includes("clearTimeout(g.timer); g.timer = null;   // 滑鼠長按計時器"));
});

test('plus5 工具選單「資料」群組的順序＝匯入說明、匯入檔案、匯出 Excel（與引導順序一致，清單往下捲一格）', () => {
    const groups = html.split('<div class="fd-group">資料</div>').slice(1);
    assert.equal(groups.length, 2, '電腦側欄與手機選單各一份');
    for (const g of groups) {
        const a = g.indexOf('data-guide-target="import-help"'), b = g.indexOf('data-guide-target="import-file"'), c = g.indexOf('@click="exportToExcel"');
        assert.ok(a > 0 && a < b && b < c, '匯入說明 → 匯入檔案 → 匯出 Excel');
    }
});
test('plus5 初始化：還沒選範圍時按鈕文字是「確定初始化」（停用狀態），不再寫「請先選擇範圍」', () => {
    assert.ok(!read('js/features/settings-ui.js').includes('請先選擇範圍'));
    assert.ok(read('js/features/settings-ui.js').includes("RESET_LABELS[resetMode.value] || '確定初始化'"));
});
test('plus5 暖色模式：電腦版明細選取用主題色；類別與項目、付款與帳單的綠／藍文字改成記收支／記股票按鈕的顏色', () => {
    const css = read('css/app.css');
    assert.match(css, /:root\[data-theme="light"\] \.fd-desktop \{ --fdm-accent: #a9492a !important; --fdm-accent-bg: rgb\(180 83 47 \/ \.14\) !important; \}/);
    assert.match(css, /\.text-emerald-300, \.text-emerald-400, \.text-emerald-500\) \{ color: rgb\(var\(--c-emerald-700\)\); \}/, '綠＝記收支（.fd-add-e 用 --c-emerald-700）');
    assert.match(css, /\.text-indigo-300, \.text-indigo-400, \.text-indigo-500, \.hover\\:text-sky-300:hover\) \{ color: rgb\(var\(--c-indigo-600\)\); \}/, '藍＝記股票（.fd-add-k 用 --c-indigo-600）');
    assert.match(css, /\.fd-add-e \{ background: rgb\(var\(--c-emerald-700\)\)/);
    assert.match(css, /\.fd-add-k \{ background: rgb\(var\(--c-indigo-600\)\)/);
});

test('plus6 匯入引導：說明視窗開著時遮罩沉到視窗下面（z-49）；暖色模式選取統計欄用主題色', () => {
    const css = read('css/app.css');
    assert.match(css, /\.fd-spot\.is-under \{ z-index: 49; pointer-events: none; \}/);
    assert.equal((html.match(/class="fd-desktop fd-selstat /g) || []).length, 2, '日常收支與 ETF 的選取統計欄');
    assert.match(css, /:root\[data-theme="light"\] \.fd-selstat\.bg-emerald-500\\\/10, :root\[data-theme="light"\] \.fd-selstat\.bg-indigo-500\\\/10 \{ background-color: rgb\(180 83 47 \/ \.10\)/);
});
