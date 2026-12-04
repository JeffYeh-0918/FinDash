import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SYSTEM_ROLES, normalizeRoles, rolesOf, normName, findDuplicateName, validateRoleAssignment, recordsToConvert, rebindRole, renameRoles, unbindRoles, describeRemoval, ensureRoleItemsAllowed } from '../js/logic/roles.js';
import { withDefaultSettings, calcLedger, isInvestExpense } from '../js/logic/ledger.js';
import { calcDividends } from '../js/logic/trades.js';
import { renameInSettings, removeFromSettings } from '../js/logic/settings-ops.js';

const st0 = () => withDefaultSettings(null);

test('V27.7 預設值＝舊版寫死名稱；沒有 systemRoles 的舊設定補預設；明確存空字串維持未指定', () => {
    assert.deepEqual(st0().systemRoles, DEFAULT_SYSTEM_ROLES);
    assert.deepEqual(withDefaultSettings({ creditCards: [] }).systemRoles, DEFAULT_SYSTEM_ROLES);
    assert.equal(rolesOf({ systemRoles: { etfBuy: '', etfSell: 'X' } }).etfBuy, '');
    assert.equal(rolesOf({ systemRoles: { etfBuy: '', etfSell: 'X' } }).dividend, '股息');
    assert.deepEqual(normalizeRoles(null), DEFAULT_SYSTEM_ROLES);
});

test('V27.7 名稱重複比對：空白、全形半形、大小寫視為相同；改名排除自己', () => {
    assert.equal(normName(' ETF 賣出 '), normName('ＥＴＦ賣出'));
    assert.equal(findDuplicateName(['ETF賣出', '股息'], 'ETF 賣出'), 'ETF賣出');
    assert.equal(findDuplicateName(['ETF賣出', '股息'], 'ETF 賣出', 0), '');
    assert.equal(findDuplicateName(['a'], ''), '');
});

test('V27.7 三個項目用途不能綁到同一個項目；類別用途不受限', () => {
    const r = rolesOf(st0());
    assert.equal(validateRoleAssignment(r, 'etfSell', 'ETF投資').ok, false);
    assert.equal(validateRoleAssignment(r, 'etfSell', 'ETF 投資').ok, false);
    assert.equal(validateRoleAssignment(r, 'etfSell', '').ok, true);
    assert.equal(validateRoleAssignment(r, 'stockCategory', 'ETF投資').ok, true);
});

test('V27.7 計算改讀設定：換名後舊名稱不再計入；未指定不計', () => {
    const st = st0();
    const list = [{ type: '支出', date: '2026-01-05', category: '投資儲蓄', item: '買ETF', amount: 1000, paidAmount: 0, paymentMethod: '' }, { type: '支出', date: '2026-01-06', category: '投資儲蓄', item: 'ETF投資', amount: 500, paidAmount: 0, paymentMethod: '' }];
    st.systemRoles.etfBuy = '買ETF';
    const m = calcLedger(list, st).months['2026-01'];
    assert.equal(m.buy, 1000);
    assert.equal(isInvestExpense(list[0], st), true);
    st.systemRoles.etfBuy = '';
    assert.equal((calcLedger(list, st).months['2026-01'] || {}).buy || 0, 0);
});

test('V27.7 股息：跟著設定；沒指定回空；沒帶 roles 用預設', () => {
    const list = [{ item: '配息', category: '固定收入', content: '0050', amount: 100, type: '收入' }, { item: '股息', category: '固定收入', content: '0056', amount: 50, type: '收入' }];
    assert.deepEqual(Object.keys(calcDividends(list)), ['0056']);
    assert.deepEqual(Object.keys(calcDividends(list, { dividend: '配息' })), ['0050']);
    assert.deepEqual(calcDividends(list, { dividend: '' }), {});
});

test('V27.7 改名綁定跟著走；刪除綁定解除；類別與項目分開', () => {
    const st = st0();
    renameInSettings(st, 'item', 'ETF投資', '買進ETF');
    assert.equal(st.systemRoles.etfBuy, '買進ETF');
    renameInSettings(st, 'category', '投資儲蓄', '投資');
    assert.equal(st.systemRoles.stockCategory, '投資');
    assert.equal(st.systemRoles.dividend, '股息');
    removeFromSettings(st, 'item', '股息');
    assert.equal(st.systemRoles.dividend, '');
    assert.equal(st.systemRoles.etfSell, 'ETF賣出');
    const s2 = st0(); renameInSettings(s2, 'item', '投資儲蓄', 'x');   // 項目名稱和類別用途同名時不誤傷
    assert.equal(s2.systemRoles.stockCategory, '投資儲蓄');
});

test('V27.7 換綁定：convert 才改歷史；不改則保留；衝突時不動任何資料', () => {
    const st = st0();
    const mk = () => [{ item: 'ETF投資', category: '投資儲蓄' }, { item: 'ETF投資', category: '投資儲蓄' }, { item: '飲食費', category: '變動支出' }];
    let list = mk();
    assert.equal(recordsToConvert(list, st, 'etfBuy', 'ETF投資').length, 2);
    let r = rebindRole(st, list, 'etfBuy', '買ETF', true);
    assert.deepEqual([r.ok, r.converted], [true, 2]);
    assert.equal(list.filter(e => e.item === '買ETF').length, 2);
    assert.equal(st.systemRoles.etfBuy, '買ETF');
    const st2 = st0(); list = mk();
    r = rebindRole(st2, list, 'etfBuy', '買ETF', false);
    assert.equal(r.converted, 0);
    assert.equal(list.filter(e => e.item === 'ETF投資').length, 2);
    const st3 = st0(); list = mk();
    r = rebindRole(st3, list, 'etfBuy', 'ETF賣出', true);
    assert.equal(r.ok, false);
    assert.equal(st3.systemRoles.etfBuy, 'ETF投資');
    assert.equal(list.filter(e => e.item === 'ETF投資').length, 2);
});

test('V27.7 換記股票類別：只改 ETF 買賣／有連動的紀錄，其他同類別紀錄不動；新類別補上可選項目', () => {
    const st = st0();
    st.categoryItems['新投資'] = [];
    const list = [{ item: 'ETF投資', category: '投資儲蓄' }, { item: '定存', category: '投資儲蓄' }, { item: '買', category: '投資儲蓄', stockId: 5 }];
    const r = rebindRole(st, list, 'stockCategory', '新投資', true);
    assert.equal(r.converted, 2);
    assert.equal(list[1].category, '投資儲蓄');
    assert.ok(st.categoryItems['新投資'].includes('ETF投資') && st.categoryItems['新投資'].includes('ETF賣出'));
    ensureRoleItemsAllowed(st);   // 再跑一次不重複
    assert.equal(st.categoryItems['新投資'].filter(x => x === 'ETF投資').length, 1);
});

test('V27.7 刪除前影響：筆數、解除的用途、受影響的設定；不改資料', () => {
    const st = st0();
    const list = [{ item: 'ETF投資', category: '投資儲蓄', paymentMethod: '付現' }, { item: '飲食費', category: '變動支出', paymentMethod: '付現' }];
    const snap = JSON.stringify([st, list]);
    const a = describeRemoval(st, list, 'item', 'ETF投資');
    assert.equal(a.used, 1);
    assert.ok(a.lines.some(l => l.includes('股票買進的項目')));
    const b = describeRemoval(st, list, 'category', '投資儲蓄');
    assert.ok(b.lines.some(l => l.includes('股票收支的類別')));
    const c = describeRemoval(st, list, 'item', '飲食費');
    assert.equal(c.used, 1);
    assert.ok(!c.lines.some(l => l.includes('股票連動')));
    assert.equal(JSON.stringify([st, list]), snap);
    assert.equal(unbindRoles({ systemRoles: { etfBuy: 'a' } }, 'category', 'a').length, 0);
    assert.equal(renameRoles({}, 'item', 'zzz', 'y'), false);
});

import { heldSymbols } from '../js/logic/trades.js';
test('V27.7 抓報價只看還持有的代碼：已全數賣出的不算；部分賣出仍算；賣超不變負', () => {
    const t = (id, action, symbol, shares, date) => ({ id, action, symbol, shares, date });
    assert.deepEqual(heldSymbols([t(1, '買進', '0050', 100, '2026-01-01'), t(2, '買進', '020025', 1000, '2026-01-02'), t(3, '賣出', '020025', 1000, '2026-02-01')]), ['0050']);
    assert.deepEqual(heldSymbols([t(1, '買進', '0050', 100, '2026-01-01'), t(2, '賣出', '0050', 40, '2026-02-01')]), ['0050']);
    assert.deepEqual(heldSymbols([t(1, '買進', '0050', 100, '2026-01-01'), t(2, '賣出', '0050', 100, '2026-02-01'), t(3, '買進', '0050', 10, '2026-03-01')]), ['0050']);
    assert.deepEqual(heldSymbols([]), []);
});

import { findCategoryMismatches } from '../js/logic/ledger.js';
test('V27.7 項目被刪除後：紀錄保留原名並列為對不上；可用「改項目」對回（只動項目、不動類別）', () => {
    const st = st0();
    const list = [{ id: 1, category: '投資儲蓄', item: 'ETF投資' }, { id: 2, category: '投資儲蓄', item: 'ETF投資' }, { id: 3, category: '變動收入', item: '股息' }];
    removeFromSettings(st, 'item', 'ETF投資');
    const g = findCategoryMismatches(list, st.categoryItems);
    assert.equal(g.length, 1);
    assert.deepEqual([g[0].category, g[0].item, g[0].count], ['投資儲蓄', 'ETF投資', 2]);
    const ids = new Set(g[0].ids.map(String));
    list.forEach(e => { if (ids.has(String(e.id))) e.item = 'ETF賣出'; });   // 與畫面 applyItemFix 同一個動作
    assert.equal(findCategoryMismatches(list, st.categoryItems).length, 0);
    assert.equal(list[0].category, '投資儲蓄');
});

import { resolveMismatchFix } from '../js/logic/ledger.js';
test('V27.7 對不上的紀錄：類別、項目一起改；沒選的欄位維持原值；改完不符對照表不能套用', () => {
    const st = st0();
    const g = { category: '投資', item: 'ETF投資' };            // 舊類別「投資」已不在對照表
    const map = st.categoryItems;
    assert.deepEqual(resolveMismatchFix(g, map, '投資儲蓄', ''), { category: '投資儲蓄', item: 'ETF投資', valid: true, changed: true });
    assert.equal(resolveMismatchFix(g, map, '', '').valid, false);                       // 什麼都沒選：沒變動也不合法
    assert.equal(resolveMismatchFix(g, map, '', '').changed, false);
    assert.equal(resolveMismatchFix(g, map, '投資儲蓄', '飲食費').valid, false);           // 項目不屬於該類別
    assert.deepEqual(resolveMismatchFix(g, map, '變動收入', '股息'), { category: '變動收入', item: '股息', valid: true, changed: true });
    assert.equal(resolveMismatchFix({ category: '投資儲蓄', item: 'X' }, { 投資儲蓄: '*' }, '', '').valid, true);   // 允許全部項目的類別
});

import { deriveLedger } from '../js/logic/ledger.js';
test('V27.7 月收支表：「儲蓄投資」類別的收入不算收入，改為抵減其他儲蓄；股息、利息放收入類別才算收入', () => {
    const st = st0();
    assert.ok(st.nonConsumptionCategories.includes('投資儲蓄'));
    const rec = (type, category, item, amount) => ({ type, date: '2026-03-10', category, item, amount, paidAmount: 0, paymentMethod: '付現' });
    const d = deriveLedger(calcLedger([
        rec('收入', '固定收入', '薪資', 50000),
        rec('收入', '變動收入', '股息', 1000),        // 收入類別：算收入
        rec('收入', '變動收入', '利息', 200),
        rec('收入', '投資儲蓄', 'ETF賣出', 8000),      // 賣出所得：投資淨投入的減項
        rec('收入', '投資儲蓄', '定存', 30000),        // 定存解約拿回本金：不是收入，抵減其他儲蓄
        rec('支出', '變動支出', '飲食費', 20000),
        rec('支出', '投資儲蓄', 'ETF投資', 5000),
        rec('支出', '投資儲蓄', '定存', 2000)          // 存入定存：其他儲蓄 +
    ], st).months['2026-03']);
    assert.equal(d.income, 51200);          // 薪資 + 股息 + 利息
    assert.equal(d.consume, 20000);
    assert.equal(d.net, 31200);
    assert.equal(d.invest, -3000);          // 買 5000 − 賣 8000
    assert.equal(d.other, -28000);          // 存入 2000 − 領回 30000
    assert.equal(d.after, 31200 + 3000 + 28000);   // 結餘 − 投資淨投入 − 其他儲蓄：領回的錢讓現金增加
    // 股息若還放在儲蓄投資類別：不算收入（這就是要把它移到收入類別的原因）
    const d2 = deriveLedger(calcLedger([rec('收入', '投資儲蓄', '股息', 1000)], st).months['2026-03']);
    assert.equal(d2.income, 0);
    assert.equal(d2.other, -1000);
    // 代墊類別的收入維持不計
    assert.equal(deriveLedger(calcLedger([rec('收入', '墊付', '代墊', 500)], st).months['2026-03']).income, 0);
});
test('V27.7 把類別屬性改回「一般消費」：收入立刻改算收入（屬性只是分類，數字隨屬性連動）', () => {
    const st = st0();
    const rec = [{ type: '收入', date: '2026-03-10', category: '投資儲蓄', item: '股息', amount: 1000, paidAmount: 0, paymentMethod: '付現' }];
    assert.equal(deriveLedger(calcLedger(rec, st).months['2026-03']).income, 0);
    st.nonConsumptionCategories = [];
    assert.equal(deriveLedger(calcLedger(rec, st).months['2026-03']).income, 1000);
});

import { dividendInNonCons } from '../js/logic/roles.js';
test('V27.7 新使用者預設：股息、利息在「變動收入」；固定收入只有固定的；股息不在儲蓄投資類別底下', () => {
    const st = st0();
    assert.deepEqual(st.categoryItems['變動收入'], ['股息', '利息']);
    assert.ok(!st.categoryItems['固定收入'].includes('股息'));
    assert.deepEqual(dividendInNonCons(st), []);
});
test('V27.7 股息項目若放在儲蓄投資類別底下會被找出來（提醒用）；未指定股息則不提醒', () => {
    const st = st0();
    st.categoryItems['投資儲蓄'].push('股息');
    assert.deepEqual(dividendInNonCons(st), ['投資儲蓄']);
    st.systemRoles.dividend = '';
    assert.deepEqual(dividendInNonCons(st), []);
    const st2 = st0(); st2.categoryItems['投資儲蓄'] = '*';      // 允許全部項目的類別不算
    assert.deepEqual(dividendInNonCons(st2), []);
});

import { classifyRecord } from '../js/logic/ledger.js';
test('V27.7 classifyRecord 與 calcLedger 同一套分法：每種紀錄落在哪一欄、不會漏也不會重複', () => {
    const st = st0();
    const base = { date: '2026-03-10', amount: 1000, paidAmount: 0, paymentMethod: '付現' };
    const cases = [
        [{ type: '支出', category: '投資儲蓄', item: 'ETF投資' }, 'buy', 'buy'],
        [{ type: '收入', category: '投資儲蓄', item: 'ETF賣出' }, 'sell', 'sell'],
        [{ type: '支出', category: '墊付', item: '代墊' }, 'advance', 'advanceOut'],
        [{ type: '支出', category: '投資儲蓄', item: '定存' }, 'saving', 'other'],
        [{ type: '收入', category: '投資儲蓄', item: '定存' }, 'saving', 'other'],
        [{ type: '收入', category: '變動收入', item: '股息' }, 'income', 'income'],
        [{ type: '支出', category: '變動支出', item: '飲食費' }, 'consume', 'consume']
    ];
    cases.forEach(([rec, kind, bucket]) => {
        const e = { ...base, ...rec };
        assert.equal(classifyRecord(e, st), kind, `${rec.category}/${rec.item}`);
        const b = calcLedger([e], st).months['2026-03'];
        assert.notEqual(b[bucket], 0, `${kind} 應落在 ${bucket}`);
        ['income', 'consume', 'buy', 'sell', 'other', 'advanceOut'].filter(k => k !== bucket).forEach(k => assert.equal(b[k], 0, `${kind} 不該同時落在 ${k}`));
    });
});

import { isChecked, isAllChecked, flipValue, toggleAll, labelOf } from '../js/logic/multiselect.js';
test('V27.7 篩選下拉（Excel 式）：全部時全勾；點「全部」→全取消；再點→回全部；勾滿回全部；移到剩零個＝全取消', () => {
    const all = ['a', 'b', 'c'];
    assert.equal(isChecked([], 'b'), true);
    assert.equal(isChecked(['a'], 'b'), false);
    assert.equal(isChecked([], 'b', true), false);                       // none：每格都沒勾
    assert.equal(isAllChecked([]), true);
    assert.equal(isAllChecked([], true), false);
    assert.deepEqual(flipValue([], all, 'b'), { model: ['a', 'c'], none: false });   // 從全部取消 b
    assert.deepEqual(flipValue(['a', 'c'], all, 'b'), { model: [], none: false });   // 補勾回 b＝全部（已選 N 個要消失）
    assert.deepEqual(flipValue(['a'], all, 'c'), { model: ['a', 'c'], none: false });
    assert.deepEqual(flipValue(['a'], all, 'a'), { model: [], none: true });         // 取消最後一個＝全取消
    assert.deepEqual(flipValue([], all, 'b', true), { model: ['b'], none: false });  // 全取消後挑第一個
    assert.deepEqual(flipValue([], ['x'], 'x', true), { model: [], none: false });   // 只有一個選項：選它＝全部
    assert.deepEqual(flipValue(['a', 'c'], ['a', 'b', 'b', 'c'], 'b'), { model: [], none: false });   // 選項值重複也不影響
    assert.deepEqual(toggleAll([]), { model: [], none: true });                      // 全部 → 全取消
    assert.deepEqual(toggleAll([], true), { model: [], none: false });               // 全取消 → 全部
    assert.deepEqual(toggleAll(['a']), { model: [], none: false });                  // 部分 → 全部
});
test('V27.7 篩選下拉按鈕文字', () => {
    const lf = (v) => 'L' + v;
    assert.equal(labelOf([], false, '全部類別', '個類別', lf), '全部類別');
    assert.equal(labelOf([], true, '全部類別', '個類別', lf), '未選擇');
    assert.equal(labelOf(['a'], false, '全部類別', '個類別', lf), 'La');
    assert.equal(labelOf(['a', 'b'], false, '全部類別', '個類別', lf), '已選 2 個類別');
});
import { validateRoleAssignment as vra, canChangeKind as ckk } from '../js/logic/roles.js';
test('股票收支的類別：只能選屬性為「儲蓄投資」的類別；目前被指定的類別不能改成其他屬性', () => {
    const st = { nonConsumptionCategories: ['投資儲蓄'], passThroughCategories: [], systemRoles: { stockCategory: '投資儲蓄' } };
    const r = { stockCategory: '投資儲蓄', etfBuy: 'ETF投資', etfSell: 'ETF賣出', dividend: '股息' };
    assert.equal(vra(r, 'stockCategory', '投資儲蓄', st).ok, true);
    assert.equal(vra(r, 'stockCategory', '變動支出', st).ok, false);
    assert.equal(vra(r, 'stockCategory', '', st).ok, true);
    assert.equal(vra(r, 'etfBuy', '另一個項目', st).ok, true);
    assert.equal(ckk(st, '投資儲蓄', 'normal').ok, false);
    assert.equal(ckk(st, '投資儲蓄', 'pass').ok, false);
    assert.equal(ckk(st, '投資儲蓄', 'noncons').ok, true);
    assert.equal(ckk(st, '變動支出', 'noncons').ok, true);
});
