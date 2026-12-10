import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { savingsRate, shiftMonthKey, changeVsPrev, balanceSeries, kLabel, trendGeometry, etfReturn, etfView } from '../js/logic/hero.js';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');

test('V27.6 淨儲蓄率：整數、不再夾在 0（入不敷出顯示負值）、沒收入回 0', () => {
    assert.equal(savingsRate(82000, 40700), 50);
    assert.equal(savingsRate(10000, -800), -8);
    assert.equal(savingsRate(0, -500), 0);
});

test('V27.6 shiftMonthKey：跨年往前／往後', () => {
    assert.equal(shiftMonthKey('2026-01', -1), '2025-12');
    assert.equal(shiftMonthKey('2026-11', -5), '2026-06');
    assert.equal(shiftMonthKey('2026-12', 1), '2027-01');
});

test('V27.6 changeVsPrev：上月為 0 不給百分比；一位小數；方向', () => {
    assert.deepEqual(changeVsPrev(100, 0), { pct: null, dir: 'flat' });
    assert.deepEqual(changeVsPrev(40700, 37500), { pct: 8.5, dir: 'up' });
    assert.deepEqual(changeVsPrev(90, 100), { pct: -10, dir: 'down' });
    assert.deepEqual(changeVsPrev(-50, -100), { pct: 50, dir: 'up' });   // 虧損縮小算上升
});

test('V27.6 balanceSeries：近 6 個月舊→新；最早有資料之前不補空月；中間沒記錄算 0', () => {
    const months = { '2026-09': { income: 100, consume: 40 }, '2026-11': { income: 80, consume: 100 } };
    const s = balanceSeries(months, '2026-11', 6);
    assert.deepEqual(s.map(x => x.key), ['2026-09', '2026-10', '2026-11']);
    assert.deepEqual(s.map(x => x.value), [60, 0, -20]);
    assert.equal(s[0].label, '9月');
    assert.deepEqual(balanceSeries({}, '2026-11'), []);
    assert.equal(balanceSeries({ '2025-01': { income: 1, consume: 0 } }, '2026-11', 6).length, 6);
});

test('V27.6 kLabel：≥ 1 萬用 K，負數用減號', () => {
    assert.equal(kLabel(40700), '40.7K');
    assert.equal(kLabel(9800), '9,800');
    assert.equal(kLabel(-12500), '−12.5K');
    assert.equal(kLabel(0), '0');
});

test('V27.6 trendGeometry：最高在上、座標在 viewBox 內、跨 0 才有零線、單點／全相同畫中間', () => {
    const g = trendGeometry([{ key: 'a', label: 'a', value: 10 }, { key: 'b', label: 'b', value: 30 }, { key: 'c', label: 'c', value: 20 }]);
    assert.equal(g.dots.length, 3);
    assert.ok(g.dots[1].y < g.dots[2].y && g.dots[2].y < g.dots[0].y);
    assert.ok(g.dots.every(d => d.x >= 0 && d.x <= 440 && d.y >= 0 && d.y <= 130));
    assert.equal(g.dots[2].last, true); assert.equal(g.zeroY, null);
    assert.ok(trendGeometry([{ key: 'a', label: 'a', value: -5 }, { key: 'b', label: 'b', value: 5 }]).zeroY !== null);
    assert.equal(trendGeometry([{ key: 'a', label: 'a', value: 7 }]).dots[0].x, 220);
    assert.deepEqual(trendGeometry([]), { points: '', dots: [], zeroY: null });
});

test('V27.6 etfReturn：含息／不含息都以「仍持有」成本為分母；沒持股回 0.00', () => {
    const r = etfReturn([{ totalCost: 1000, unrealizedPL: 100, dividends: 20 }, { totalCost: 1000, unrealizedPL: -50, dividends: 30 }]);
    assert.equal(r.cost, 2000); assert.equal(r.unrealized, 50); assert.equal(r.dividends, 50);
    assert.equal(r.incAmount, 100); assert.equal(r.rateEx, '2.50'); assert.equal(r.rateInc, '5.00');
    assert.deepEqual(etfReturn([]), { cost: 0, unrealized: 0, dividends: 0, incAmount: 0, rateEx: '0.00', rateInc: '0.00' });
});

test('V27.6 範本：主角區只在日常收支與 ETF 分頁；月收支、信用卡沒有；KPI 是實色卡片', () => {
    assert.match(html, /<section v-show="activeTab === 'expenses'" data-fd-hero="expenses"/);
    assert.match(html, /<section v-show="activeTab === 'investments'" data-fd-hero="investments"/);
    assert.equal((html.match(/data-fd-hero=/g) || []).length, 2);
    const top = html.slice(html.indexOf('data-fd-hero="expenses"'), html.indexOf('<!-- TAB 1'));
    assert.ok(!/glass-card/.test(top), '頂部 KPI 不可用 glass-card');
    assert.equal((top.match(/class="fd-kcard( fd-kcard-link)?"/g) || []).length, 8);
    assert.match(top, /@click="showRealizedModal = true"/);
    assert.match(top, /當月淨儲蓄率/); assert.match(top, /持股報酬率（\{\{ etfView\.label \}\}）/); assert.match(top, /不含息/); assert.match(top, /持有成本/);
});

test('V27.6 趨勢圖：隱藏金額時數字也遮、換月重播動畫、手機版不顯示、新成員都在 TEMPLATE_MEMBERS', () => {
    assert.match(html, /hideAmt \? '\*\*\*\*' : d\.text/);
    assert.match(html, /class="fd-trend" :key="monthKey"/);
    assert.match(css, /\.fd-trend \{ display: none;/);
    assert.match(css, /@media \(min-width: 1024px\) \{[^}]*\.fd-hero \{ height: 12rem/s);
    assert.ok(!/\.fd-kcard[^{]*\{[^}]*backdrop-filter/.test(css), 'KPI 卡片不可用 backdrop-filter');
    for (const m of ['monthlyNet', 'netVsPrev', 'incomeVsPrev', 'expenseVsPrev', 'balanceTrend', 'monthKey', 'etfSummary']) assert.ok(html.includes(`'${m}'`), m + ' 不在 TEMPLATE_MEMBERS');
    assert.match(html, /"\.\/js\/logic\/hero\.js": "\.\/js\/logic\/hero\.js\?v=2"/);
    assert.match(html, /<div class="fd-top-wrap" v-show="activeTab === 'expenses' \|\| activeTab === 'investments'">/);
    assert.match(css, /\.fd-content > \[data-fd-tab\] \{ margin-top: 0 !important; \}/);
});

test('V27.6b 頂部區塊跟主題走：亮色卡片底與 glass-card 同為 slate-950、單一陶土橘、說明文字用 --t-slate-400、兩分頁主角區同高', () => {
    assert.match(css, /\[data-theme="light"\] \.fd-top-block \{[^}]*--fd-acc: var\(--c-emerald-700\)[^}]*--fd-card: rgb\(var\(--c-slate-950\)\)/);
    assert.match(css, /--fd-mute: rgb\(var\(--t-slate-400\)\)/);
    assert.ok(!/\.fd-hero-i\b/.test(css));
    assert.ok(!/\.fd-hero \{[^}]*min-height: 1[0-9]rem/.test(css), '電腦版主角區必須用固定 height，不能只有 min-height');
    assert.match(html, /viewBox="0 0 440 120"/);
    assert.deepEqual([trendGeometry([{ key: 'a', label: 'a', value: 1 }, { key: 'b', label: 'b', value: 2 }]).dots.every(d => d.y >= 28 && d.y <= 96)], [true]);
});

test('V27.6b ETF 頂部：累積值不用 ▲▼；金額六位數就簡寫；含息報酬率的副標拆成兩行；說明只留一行', () => {
    const etf = html.slice(html.indexOf('data-fd-hero="investments"'), html.indexOf('<!-- TAB 1'));
    assert.ok(!/fd-pl-arrow|plArrow/.test(etf), 'ETF 頂部不可有 ▲▼');
    for (const v of ['etfView.pl', 'etfSummary.cost', 'totalDividend', 'etfSummary.dividends', 'totalRealizedPL'])
        assert.ok(new RegExp(`<fd-num :value="${v.replace('.', '\\.')}" compact[^>]*:compact-from="100000"`).test(etf), v + ' 要在 10 萬就簡寫');
    assert.match(etf, /<p class="fd-kpi-note">以下數字不受月份影響<\/p>/);
    assert.ok(!/etfView\.otherLabel|etfView\.label \}\}金額/.test(etf), '卡片 4 不再放另一種報酬率與金額小標（已有 toggle）');
    assert.match(etf, /<div class="fd-hero-sub">持有成本 /, '主角區副標＝持有成本，損益只在卡片 1');
    const eco = html.slice(html.indexOf('data-fd-hero="expenses"'), html.indexOf('data-fd-hero="investments"'));
    assert.match(eco, /較上月 \{\{ netVsPrev\.dir === 'up' \? '▲'/);   // 日常收支的 ▲▼ 是與上月比較，保留
});

test('階段五 5a ETF 持股報酬率 toggle：不含息／含息切換損益與報酬率，另一種當小字', () => {
    const sum = etfReturn([{ totalCost: 1000, unrealizedPL: 100, dividends: 50 }]);
    const ex = etfView(sum, false), inc = etfView(sum, true);
    assert.deepEqual([ex.label, ex.pl, ex.rate, ex.otherLabel, ex.otherRate], ['不含息', 100, '10.00', '含息', '15.00']);
    assert.deepEqual([inc.label, inc.pl, inc.rate, inc.otherLabel, inc.otherRate, inc.inc], ['含息', 150, '15.00', '不含息', '10.00', true]);
    assert.equal(ex.inc, false);
});
test('階段五 5a ETF toggle 接線：預設不含息、記在本機、主角區副標／卡片 1／卡片 3／卡片 4／圓心跟著變', () => {
    const st = fs.readFileSync(new URL('../js/features/stocks.js', import.meta.url), 'utf8');
    const ch = fs.readFileSync(new URL('../js/features/charts.js', import.meta.url), 'utf8');
    assert.ok(st.includes("localStorage.getItem(ETF_DIV_KEY) === '1'") && st.includes("localStorage.setItem(ETF_DIV_KEY, v ? '1' : '0')"), '預設不含息、記在本機');
    assert.ok(st.includes('ctx.renderCharts && ctx.renderCharts()'), '切換後重畫甜甜圈');
    assert.ok(ch.includes('ev = ctx.etfView.value, pl = Number(ev.pl) || 0') && ch.includes("ev.inc ? '含息 ' : ''"), '圓心跟著切換');
    const etf = html.slice(html.indexOf('data-fd-hero="investments"'), html.indexOf('<!-- TAB 1'));
    assert.match(etf, /aria-label="持股報酬率是否含息"/);
    assert.match(etf, /\{\{ etfIncDiv \? '含息損益' : '未實現損益' \}\}/);
    assert.match(etf, /計入報酬：仍持有標的/);
});

test('階段五 ETF 頂部不重複；持股卡手機版摺疊；匯入可一併新增缺少的類別與項目', async () => {
    const etf = html.slice(html.indexOf('data-fd-hero="investments"'), html.indexOf('<!-- TAB 1'));
    assert.equal((etf.match(/未實現損益/g) || []).length, 1, '「未實現損益」在頂部只出現一次（卡片 1 的標題文字）');
    assert.ok(html.includes("<div class=\"fd-hold-detail space-y-3\">") && html.includes("openHold === holding.symbol ? '' : holding.symbol"));
    assert.match(css, /\.fd-hold:not\(\.is-open\) \.fd-hold-detail \{ display: none; \}/);
    const { importAdditions } = await import('../js/logic/importer.js');
    const recs = [
        { category: '新類別', item: '甲', mismatch: true }, { category: '新類別', item: '乙', mismatch: true },
        { category: '固定支出', item: '丙', mismatch: true }, { category: '固定支出', item: '房租', mismatch: false },
        { category: '已刪', item: '丁', mismatch: true }, { category: '重複', item: '戊', mismatch: true, dup: true }, { category: '壞', item: '己', mismatch: true, invalid: '日期' }
    ];
    const r = importAdditions(recs, { 固定支出: ['房租'], 全部: '*' }, ['已刪'], true);
    assert.deepEqual(r.map, { 新類別: ['甲', '乙'], 固定支出: ['丙'] });
    assert.deepEqual(r.newCats, ['新類別']);
    assert.deepEqual(r.newItems, ['甲', '乙', '丙']);
    assert.equal(r.pairs, 3);
    const ie = fs.readFileSync(new URL('../js/features/import-export.js', import.meta.url), 'utf8');
    assert.ok(ie.includes('addOptions: true') && ie.includes('assignCategoryColors(appSettings.value, add.newCats)'));
    assert.ok(html.includes('v-model="importPreview.addOptions"') && html.includes('importSummary.add.newCats.length'));
});

test('階段五 plus2：持股卡展開後摘要列只留「收合」；匯入選項獨立成「匯入前請確認」區塊、放在按鈕列正上方', () => {
    assert.match(css, /\.fd-hold\.is-open \.fd-hold-sum \.fd-hold-sum-k, \.fd-hold\.is-open \.fd-hold-sum \.fd-hold-sum-pl \{ display: none; \}/);
    assert.ok(html.includes('<span class="fd-hold-sum-close">收合詳細資料</span>'));
    const i = html.indexOf('<div class="fd-impopt" role="group" aria-label="匯入前請確認">'), j = html.indexOf('fd-sticky-foot fd-foot-row');
    assert.ok(i > 0 && j > i && j - i < 4500, '區塊就在按鈕列前面');
    assert.ok(html.slice(i, j).includes("importSummary.linkedPay") && !html.slice(i, j).includes('fd-hint-d'), '付款方式直接寫在選項下面（顯示實際名稱），不再藏在說明裡');
    assert.equal((html.slice(i, j).match(/<label /g) || []).length, 3);
});

test('階段五 plus3：持股卡摘要兩欄都「標題在上、數值在下」；匯入選項勾選框／標題／ⓘ 同一條線、標題一行、popover 分行', () => {
    assert.ok(html.includes('<span class="fd-hold-sum-k fd-hold-sum-pl">損益（百分比）<b'));
    assert.match(css, /\.fd-impopt-row \{ display: grid; grid-template-columns: 1rem minmax\(0, 1fr\) auto;/);
    assert.match(css, /\.fd-impopt-txt b \{[^}]*line-height: 1rem;[^}]*white-space: nowrap;/);
    assert.ok(!/\.fd-impopt-row > input\[type="checkbox"\] \{[^}]*width/.test(css), '勾選框維持預設大小，與其他地方一致');
    assert.ok(html.includes('<b>新類別與項目加入對照表</b>'));
    const i = html.indexOf('<fd-info label="重複判斷" list>'), k = html.indexOf('<fd-info label="連動收支說明" list>');
    assert.ok(html.slice(i, i + 400).includes('收支＝日期') && html.slice(i, i + 400).includes('股票＝日期'));
    assert.ok(html.slice(k, k + 500).indexOf('預設不勾') < html.slice(k, k + 500).indexOf('檔案裡已經有連動收支') && html.slice(k, k + 700).indexOf('檔案裡已經有連動收支') < html.slice(k, k + 700).indexOf('勾選後'));
});

test('階段五 plus4：持股卡摘要的損益金額與（百分比）放不下時整段換行靠右，不在數字中間斷開', () => {
    assert.ok(html.includes('<b class="fd-val fd-hold-sum-v"'));
    assert.match(css, /\.fd-hold-sum-v \{ display: flex; flex-direction: column; align-items: flex-end;/);
    assert.match(css, /\.fd-hold-sum-v > span \+ span \{ font-size: \.75rem; font-weight: 600; \}/);
    assert.match(css, /\.fd-hold-sum-v > span \{ white-space: nowrap; \}/);
    assert.match(css, /\.fd-hold-sum-pl \{ flex: 1 1 0; min-width: 0;/);
});
