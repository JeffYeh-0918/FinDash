import test from 'node:test';
import assert from 'node:assert/strict';
import { findPaymentMismatches, suggestPaymentFor, resolvePaymentFix, checkRecord } from '../js/logic/datacheck.js';
import { buildImportPreview } from '../js/logic/importer.js';

test('付款方式對不上：只抓「已被刪除」的付款方式，依筆數排序；空白不算', () => {
    const list = [{ id: 1, paymentMethod: '舊卡' }, { id: 2, paymentMethod: '舊卡' }, { id: 3, paymentMethod: '付現' }, { id: 4, paymentMethod: '' }, { id: 5, paymentMethod: '舊帳戶' }];
    const g = findPaymentMismatches(list, ['舊卡', '舊帳戶']);
    assert.deepEqual(g.map(x => [x.payment, x.count]), [['舊卡', 2], ['舊帳戶', 1]]);
    assert.deepEqual(g[0].ids, [1, 2]);
    assert.deepEqual(findPaymentMismatches(list, []), []);
});
test('付款方式建議與套用條件', () => {
    assert.equal(suggestPaymentFor('國泰 信用卡', ['國泰信用卡', '付現']), '國泰信用卡');   // 空白差異
    assert.equal(suggestPaymentFor('舊卡', ['國泰信用卡']), '');
    const g = { payment: '舊卡' };
    assert.deepEqual(resolvePaymentFix(g, ['付現'], '付現'), { payment: '付現', valid: true, changed: true });
    assert.equal(resolvePaymentFix(g, ['付現'], '').valid, false);          // 沒選
    assert.equal(resolvePaymentFix(g, ['付現'], '亂填').valid, false);       // 不是現有選項
    assert.equal(resolvePaymentFix(g, ['舊卡'], '舊卡').valid, false);       // 沒變
});
test('單筆檢查：類別／項目、付款方式各自提醒；都沒問題＝空陣列', () => {
    const ctx = { categoryItems: { 變動支出: ['午餐'], 其他: '*' }, hidden: ['舊卡'] };
    assert.deepEqual(checkRecord({ category: '變動支出', item: '午餐', paymentMethod: '付現' }, ctx), []);
    assert.equal(checkRecord({ category: '變動支出', item: '晚餐', paymentMethod: '付現' }, ctx).length, 1);
    assert.equal(checkRecord({ category: '其他', item: '任何', paymentMethod: '舊卡' }, ctx).length, 1);
    assert.equal(checkRecord({ category: '已刪類別', item: 'x', paymentMethod: '舊卡' }, ctx).length, 2);
    assert.deepEqual(checkRecord({}, ctx), []);
});
test('匯入預覽：付款方式已被刪除的列標 payBad（仍可匯入）', () => {
    const rows = [{ 日期: '2026-05-01', 類別: '變動支出', 項目: '午餐', 金額: 100, 付款方式: '舊卡' }, { 日期: '2026-05-02', 類別: '變動支出', 項目: '午餐', 金額: 80, 付款方式: '付現' }];
    const p = buildImportPreview(rows, [], [], [], { 變動支出: ['午餐'] }, '2026-05-30', undefined, ['舊卡']);
    assert.deepEqual(p.expenses.map(r => !!r.payBad), [true, false]);
    assert.equal(p.expenses[0].invalid, '');
    const q = buildImportPreview(rows, [], [], [], { 變動支出: ['午餐'] }, '2026-05-30', undefined);
    assert.deepEqual(q.expenses.map(r => !!r.payBad), [false, false]);
});
