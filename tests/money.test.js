import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fmtMoney, fmtCompact, COMPACT_FROM } from '../js/logic/money.js';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('V26.2 金額前綴只留「$ 」（不加 NT）；100 萬以下維持完整數字', () => {
    assert.equal(fmtMoney(202920), '$ 202,920');
    assert.equal(fmtMoney(-28020.4), '$ -28,020');
    assert.equal(fmtMoney(null), '$ 0');
    assert.equal(COMPACT_FROM, 1000000);
    assert.equal(fmtCompact(999999), '$ 999,999');
    assert.equal(fmtCompact(-12345), '$ -12,345');
});
test('V26.2 100 萬以上用萬、1 億以上用億（保留正負號）', () => {
    assert.equal(fmtCompact(1000000), '$ 100萬');
    assert.equal(fmtCompact(1234567), '$ 123.5萬');
    assert.equal(fmtCompact(-1500000), '$ -150萬');
    assert.equal(fmtCompact(12345678), '$ 1,235萬');   // 千萬以上不顯示小數
    assert.equal(fmtCompact(99999999), '$ 1億');       // 進位後滿 1 億
    assert.equal(fmtCompact(123456789), '$ 1.23億');
    assert.equal(fmtCompact(-250000000), '$ -2.5億');
    assert.equal(fmtCompact(150000, 100000), '$ 15萬');   // 累積已實現損益卡：前面多了箭頭與正負號，門檻降到 10 萬
    assert.equal(fmtCompact(99999, 100000), '$ 99,999');
});
test('V26.2 全站沒有 NT$，但金額前綴保留「$ 」', () => {
    assert.match(read('../js/features/state.js'), /formatCurrency = \(val\) => '\$ ' \+/);
    assert.ok(html.includes('已付: $ {{') && html.includes('$ {{ calculatedStockTotal'));
    for (const p of ['../index.html', '../js/features/charts.js', '../js/features/motion.js', '../js/features/state.js', '../js/features/ledger-view.js']) {
        assert.ok(!read(p).includes('NT$'), p + ' 還有 NT$');
    }
});
test('V26.2 頂部四張卡的數字都標 compact，窄螢幕才縮寫', () => {
    assert.ok((html.match(/<fd-num :value="[^"]+" compact[^>]*><\/fd-num>/g) || []).length >= 7);
    assert.match(css, /@media \(max-width: 479px\) \{ \.fd-amt-full \{ display: none; \} \.fd-amt-short \{ display: inline; \} \}/);
    assert.match(read('../js/features/motion.js'), /compact: \{ type: Boolean/);
});
test('V27.6c 已付金額說明改用統一的 fd-info 元件（不再有舊的 activeDropdown 氣泡）；金額與已付金額的標籤列同高', () => {
    assert.match(html, /<div class="fd-lbl-row"><label class="text-slate-400">已付金額<\/label><fd-info label="已付金額">/);
    assert.match(html, /<div class="fd-lbl-row"><label class="text-slate-400">金額<\/label><\/div>/);
    assert.ok(html.includes('預付類付款方式：使用的金額記在這裡'));
    assert.ok(!html.includes('fd-info-btn') && !html.includes('fd-info-pop') && !html.includes("'paidHint'"), '舊氣泡要整套拆掉');
    assert.ok(!/\.fd-info-(btn|pop)/.test(css), '舊氣泡的樣式要一起拆掉');
    assert.ok(!/paidHint/.test(read('../js/features/modals.js')));
    assert.match(css, /\.fd-lbl-row \{[^}]*height: 1\.5rem/);
});
test('V26.2 焦點外框統一（input／textarea／select 同一個 --focus 色）；彈窗只在開啟時自動聚焦一次', () => {
    assert.match(css, /select:focus-visible, input:focus-visible, textarea:focus-visible[^{]*\{ outline: 2px solid var\(--focus\)/);
    assert.match(css, /--focus: #34d399/);
    const m = read('../js/features/modals.js');
    assert.match(m, /if \(!top\.hasAttribute\('data-fd-focused'\)\)/);
    assert.match(m, /top\.setAttribute\('data-fd-focused'/);
});

test('V26.2 切換按鈕兩格等寬（滑塊才會對齊）；ETF 付款方式沒有「（不指定）」', () => {
    assert.match(css, /\.fd-seg2 \{[^}]*grid-auto-columns: minmax\(0, 1fr\)/);
    assert.match(css, /\.fd-seg2 > button \{[^}]*min-width: 0/);
    assert.ok(!html.includes('（不指定）'));
    assert.match(read('../js/features/stocks.js'), /payMethod: \(linked && linked\.paymentMethod\) \|\| lastStockPay\(\)/);
});

test('stage4h 記收支：預付類付款方式顯示「已付金額」、其餘顯示「金額」；儲存時整理兩欄', () => {
    assert.match(html, /<template v-if="expensePrepaid">/);
    assert.ok(html.indexOf('<label class="block text-slate-400">付款方式</label>') < html.indexOf('<template v-if="expensePrepaid">'), '順序：付款方式 → 金額 → 備註');
    assert.ok(html.indexOf('<template v-if="expensePrepaid">') < html.indexOf('<label class="block text-slate-400 mb-1">備註</label>'));
    const ex = read('../js/features/expenses.js');
    assert.ok(ex.includes('if (paid > 0) amount = 0;') && ex.includes('prepaidList.includes(orig.paymentMethod)'));
    assert.match(html, /fd-form-wrap[^"]*"/);
    assert.match(css, /\[data-modal\]\.fd-form-wrap \{ padding-top: max\(var\(--sp-4\)/);
    assert.ok(!html.includes('儲存後會自動新增一筆收支'), '記股票表單不再放這段說明');
});
