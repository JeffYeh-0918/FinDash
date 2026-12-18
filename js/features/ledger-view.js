// FinDash 功能模組：月收支表、頁面上方卡片、信用卡待結算、項目／付款管道圖表資料
// 由 index.html 的 setup() 原文搬出；ctx 是共用環境（其他模組提供的成員）。
import { deriveLedger, DEFAULT_CATEGORY_COLORS, aggregateItems, buildItemRows, aggregatePaymentsByCategory, chartCategoryTotals, excludeCategories, clipPlan, calcLedger } from '../logic/ledger.js';
import { ymd, cardPeriod } from '../logic/trades.js';
import { normDueDay, periodDue, googleCalendarUrl, cardDueIcs, icsFileName, androidCalendarIntentUrl, icsDataUrl } from '../logic/carddue.js';
import { rolesOf, isRoleItem } from '../logic/roles.js';
import { cleanSymbol } from '../logic/symbol.js';
import { themedHex, isLightTheme } from '../logic/palette.js';
import { savingsRate, shiftMonthKey, changeVsPrev, balanceSeries, trendGeometry } from '../logic/hero.js';

const { computed, ref, watch, nextTick } = Vue;

export const useLedgerView = (ctx) => {
    // 取用前面模組已建立的成員
    const {
        selectedYear, selectedMonth, expenses, appSettings, includeInvest, renderCharts,
        expenseMonthFilterScope, filterYears, filterMonths, activeTab,
        expenseSearch, selectedCategoryFilters, selectedItemFilters, selectedPaymentFilters, selectedTypeFilters, selectedExpenseIds, showToast
    } = ctx;

    const monthlyExpensesFiltered = computed(() => {
        const prefix = `${selectedYear.value}-${String(selectedMonth.value).padStart(2, '0')}`;
        return expenses.value.filter(e => e.date && e.date.startsWith(prefix));
    });
    // 頁面上方卡片：與「月收支表」同一套定義（收入不含 ETF賣出、代墊不算；支出為消費支出，不含投資與代墊）
    const monthKey = computed(() => `${selectedYear.value}-${String(selectedMonth.value).padStart(2, '0')}`);
    const monthlyLedger = computed(() => deriveLedger(ledger.value.months[monthKey.value] || { income: 0, consume: 0, buy: 0, sell: 0, other: 0, advanceOut: 0, advanceIn: 0 }));
    const monthlyTotalIncome = computed(() => monthlyLedger.value.income);
    const monthlyTotalExpense = computed(() => monthlyLedger.value.consume);
    const monthlyInvestNet = computed(() => monthlyLedger.value.invest);
    // V27.6：淨儲蓄率不再夾在 0（入不敷出時顯示負值）
    const monthlySavingsRate = computed(() => savingsRate(monthlyLedger.value.income, monthlyLedger.value.net));
    const monthlyNet = computed(() => monthlyLedger.value.net);
    // V27.6：主角區／KPI 的「較上月」與近 6 個月結餘趨勢（同一套月收支定義，上月沒有記錄就當 0）
    const prevLedger = computed(() => deriveLedger(ledger.value.months[shiftMonthKey(monthKey.value, -1)] || { income: 0, consume: 0, buy: 0, sell: 0, other: 0, advanceOut: 0, advanceIn: 0 }));
    const netVsPrev = computed(() => changeVsPrev(monthlyLedger.value.net, prevLedger.value.net));
    const incomeVsPrev = computed(() => changeVsPrev(monthlyLedger.value.income, prevLedger.value.income));
    const expenseVsPrev = computed(() => changeVsPrev(monthlyLedger.value.consume, prevLedger.value.consume));
    const balanceTrend = computed(() => trendGeometry(balanceSeries(ledger.value.months, monthKey.value, 6)));
    const setCardDay = (name, v) => {
        const d = parseInt(v, 10);
        const c = appSettings.value.creditCards.find(x => x.name === name);
        if (c && d) c.closingDay = Math.min(31, Math.max(1, d));
    };
    // V27.7.7（9-9）繳款截止日：存在每張卡的 dueDay；留空＝刪掉欄位（不提醒）。只是設定，不影響帳期與金額
    const setCardDue = (name, v) => {
        const c = appSettings.value.creditCards.find(x => x.name === name);
        if (!c) return;
        const d = normDueDay(v);
        if (d) c.dueDay = d; else delete c.dueDay;
    };
    // 加入行事曆（依裝置）：
    //   · 電腦：開 Google 日曆「新增活動」頁（新分頁；網址不能設提醒，會用 Google 日曆預設通知）
    //   · Android：intent 連結＝系統「新增活動」，交給手機上任何行事曆 App（Google／三星等）；沒有 App 時退回 Google 網址
    //   · iPhone／iPad：Safari 直接開日曆內容（不存檔），跳出內建行事曆的「加入活動」；
    //     「加到主畫面」的 PWA 或非 Safari 瀏覽器開不了這種網址，改用分享選單（選「加入行事曆」）
    const ua = () => navigator.userAgent || '';
    const isAndroid = () => /Android/i.test(ua());
    const isIOS = () => /iPhone|iPad|iPod/i.test(ua()) || (/Macintosh/i.test(ua()) && navigator.maxTouchPoints > 1);
    const isIOSSafari = () => isIOS() && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//i.test(ua()) && !navigator.standalone;
    const addCardDueToCalendar = async (name) => {
        const c = appSettings.value.creditCards.find(x => x.name === name);
        const now = new Date();
        const url = c && googleCalendarUrl({ name, dueDay: c.dueDay, now });
        if (!url) { showToast('請先設定這張卡的繳款截止日。', 'error'); return; }
        if (isAndroid()) { window.location.href = androidCalendarIntentUrl({ name, dueDay: c.dueDay, now }); return; }
        if (isIOS()) {
            if (isIOSSafari()) { window.location.href = icsDataUrl({ name, dueDay: c.dueDay, now }); return; }
            const file = new File([cardDueIcs({ name, dueDay: c.dueDay, now })], icsFileName(name), { type: 'text/calendar' });
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                try { await navigator.share({ files: [file], title: `${name} 繳款截止` }); return; }
                catch (e) { if (e && e.name === 'AbortError') return; }
            }
        }
        window.open(url, '_blank', 'noopener');   // 電腦，或 iPhone 上其他方式都不行時
    };
    // ---------- 信用卡待結算 ----------
    const cardOffset = ref(0);
    // V27.4：換期別的滑動方向——往更早一期＝'prev'（向右滑），往較新一期＝'next'（向左滑）；方向要在換期別「之前」先設定
    const cardSlide = ref('next');
    const goCardOlder = () => { cardSlide.value = 'prev'; cardOffset.value++; };
    const goCardNewer = () => { if (cardOffset.value === 0) return; cardSlide.value = 'next'; cardOffset.value = Math.max(0, cardOffset.value - 1); };
    const cardDetail = ref(null);
    const cardRows = (name, p) => expenses.value
        .filter(e => e.type === '支出' && e.paymentMethod === name && e.date >= p.start && e.date <= p.end && Number(e.amount || 0) !== 0)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const cardStatements = computed(() => {
        const today = new Date(), todayText = ymd(today);
        return appSettings.value.creditCards.map(c => {
            const periods = [1, 0].map(i => {  // 左邊較舊（上期）、右邊較新（本期）
                const k = cardOffset.value + i;
                const p = cardPeriod(c.closingDay, k, today);
                const rows = cardRows(c.name, p);
                const total = rows.reduce((sum, e) => sum + Number(e.amount || 0), 0);
                return {
                    key: k, ...p, count: rows.length, total,
                    due: periodDue({ dueDay: c.dueDay, end: p.end, today, rows }),   // V27.7.7：這一期自己的截止日與已繳狀態
                    closed: p.end < todayText,
                    title: cardOffset.value === 0 ? (i === 0 ? '本期累計' : '上期帳單') : `${p.end.slice(0, 7)} 帳單`
                };
            });
            return { name: c.name, closingDay: c.closingDay, dueDay: normDueDay(c.dueDay), periods };
        });
    });
    const openCardDetail = (card, p) => {
        const rows = cardRows(card.name, p);
        cardDetail.value = { name: card.name, title: p.title, start: p.start, end: p.end, rows, total: rows.reduce((s, e) => s + Number(e.amount || 0), 0) };
    };
    // 設定裡存的顏色（色票與檢色器顯示用）；圖表用 catChartColor（太暗的顏色自動提亮，深色底才看得清）
    const catColor = (cat) => {
        if (!cat) return '#64748b';
        const c = appSettings.value.categoryColors && appSettings.value.categoryColors[cat];
        return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c : (DEFAULT_CATEGORY_COLORS[cat] || '#64748b');
    };
    // V27.2：亮色改用大地色系對應色（深色不變）
    const catThemed = (cat) => themedHex(catColor(cat), isLightTheme(ctx));
    const swatchColor = (hex) => themedHex(hex, isLightTheme(ctx));   // 設定視窗的色票：亮色顯示對應的暖色（存檔色碼不變）
    const catChartColor = (cat) => {
        if (isLightTheme(ctx)) return catThemed(cat);
        const hex = catColor(cat), n = parseInt(hex.slice(1), 16);
        let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
        const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        if (lum < 0.3) { const t = 0.45; r = Math.round(r + (255 - r) * t); g = Math.round(g + (255 - g) * t); b = Math.round(b + (255 - b) * t); }
        return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
    };
    const lightColor = (hex, a = 0.35) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; };
    // V19：點圖例（類別）可從「項目圖」與「付款管道圖」一起隱藏／顯示；只是目前畫面的檢視狀態，不存檔、重新整理就恢復全部
    const chartHiddenCats = ref([]);
    const chartExpenses = computed(() => excludeCategories(monthlyExpensesFiltered.value, chartHiddenCats.value));
    const toggleChartCat = (name) => { chartHiddenCats.value = chartHiddenCats.value.includes(name) ? chartHiddenCats.value.filter(x => x !== name) : [...chartHiddenCats.value, name]; };
    const resetChartCats = () => { chartHiddenCats.value = []; };
    // 圖例：本月有支出的類別（金額大的在前）；已隱藏但本月沒有資料的類別也留著，才找得到地方取消隱藏
    const chartCategoryLegend = computed(() => {
        const names = chartCategoryTotals(monthlyExpensesFiltered.value, appSettings.value, includeInvest.value).map(x => x[0]);
        chartHiddenCats.value.forEach(n => { if (!names.includes(n)) names.push(n); });
        return names.map(name => ({ name, color: catChartColor(name), hidden: chartHiddenCats.value.includes(name) }));
    });
    const itemChartData = computed(() => aggregateItems(buildItemRows(chartExpenses.value, appSettings.value, includeInvest.value), 5));
    const paymentChartData = computed(() => aggregatePaymentsByCategory(chartExpenses.value, appSettings.value, includeInvest.value));   // { categories, rows }：付款管道依類別堆疊
    // V20：付款管道圖——金額／占比切換；金額模式下，有大額離群值時自動截斷（只是檢視狀態，不存檔）
    const payChartMode = ref('amount');
    const payChartClip = computed(() => (payChartMode.value === 'amount' ? clipPlan(paymentChartData.value.rows.map(r => r.total)) : { max: null, indexes: [] }));
    const payChartClipNote = computed(() => {
        const p = payChartClip.value, rows = paymentChartData.value.rows;
        if (!p.indexes.length) return '';
        return '長條已截斷，避免壓縮其他管道：' + p.indexes.map(i => `${rows[i].method} 實際 $ ${Math.round(rows[i].total).toLocaleString()}`).join('、') + '。切到「占比」可看完整構成。';
    });
    const itemDetail = ref(null);
    const openItemDetail = (it) => {
        if (!it) return;
        const rows = [...it.rows].sort((a, b) => String(b.e.date).localeCompare(String(a.e.date)));
        itemDetail.value = { title: it.item, self: it.self, prepaid: it.prepaid, total: it.total, rows, parts: it.parts || null };
    };
    watch([includeInvest, appSettings, chartHiddenCats, payChartMode], () => nextTick(() => renderCharts()), { deep: true });
    // 本月投資（獨立區塊，不進上面的圖表）
    const monthlyInvestSummary = computed(() => {
        const r = { buy: 0, sell: 0, dividend: 0, bySymbol: {} };
        const roles = rolesOf(appSettings.value);
        monthlyExpensesFiltered.value.forEach(e => {
            const amt = Number(e.amount || 0);
            const sym = cleanSymbol(e.content);
            if (isRoleItem(e, roles, 'etfBuy')) { const v = e.type === '收入' ? -amt : amt; r.buy += v; (r.bySymbol[sym] = r.bySymbol[sym] || { symbol: sym, buy: 0, sell: 0 }).buy += v; }
            else if (isRoleItem(e, roles, 'etfSell')) { const v = e.type === '支出' ? -amt : amt; r.sell += v; (r.bySymbol[sym] = r.bySymbol[sym] || { symbol: sym, buy: 0, sell: 0 }).sell += v; }
            else if (isRoleItem(e, roles, 'dividend') && e.type === '收入') r.dividend += amt;
        });
        r.list = Object.values(r.bySymbol).sort((a, b) => (b.buy + b.sell) - (a.buy + a.sell));
        return r;
    });
    // ---------- 月收支表 ----------
    const ledger = computed(() => calcLedger(expenses.value, appSettings.value));
    const ZERO_BUCKET = () => ({ income: 0, consume: 0, buy: 0, sell: 0, other: 0, advanceOut: 0, advanceIn: 0 });
    const bucketHasData = (b) => !!b && Object.values(b).some(v => v !== 0);
    const ledgerRow = (b) => deriveLedger(b || ZERO_BUCKET());
    const ymKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const ledgerMonthRows = computed(() => {
        const now = new Date(), rows = [], months = ledger.value.months;
        for (let i = 0; i < 12; i++) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const key = ymKey(d);
            const prevB = months[ymKey(new Date(d.getFullYear(), d.getMonth() - 1, 1))];
            const yoyB = months[ymKey(new Date(d.getFullYear() - 1, d.getMonth(), 1))];
            rows.push({ key, label: `${d.getFullYear()} 年 ${d.getMonth() + 1} 月`, isNow: i === 0, ...ledgerRow(months[key]),
                prev: bucketHasData(prevB) ? ledgerRow(prevB) : null, yoy: bucketHasData(yoyB) ? ledgerRow(yoyB) : null });
        }
        return rows;
    });
    const ledgerYearRows = computed(() => {
        const out = [], months = ledger.value.months;
        Object.keys(ledger.value.years).sort().reverse().forEach(y => {
            const total = ledgerRow(ledger.value.years[y]);
            const n = Object.keys(months).filter(k => k.startsWith(y + '-') && bucketHasData(months[k])).length;
            out.push({ key: y, kind: 'total', label: `${y} 年合計${y === String(new Date().getFullYear()) ? '（至今）' : ''}`, ...total });
            if (n > 0) {
                const avg = (v) => Math.round(v / n);
                out.push({ key: y + '-avg', kind: 'avg', label: `月均（${n} 個月有資料）`, income: avg(total.income), consume: avg(total.consume), net: avg(total.net),
                    invest: avg(total.invest), advance: avg(total.advance), other: avg(total.other), after: avg(total.after) });
            }
        });
        return out;
    });
    const showOtherCol = computed(() => ledgerMonthRows.value.some(r => r.other) || ledgerYearRows.value.some(r => r.other));
    const showAdvanceCol = computed(() => ((appSettings.value.passThroughCategories || []).length > 0) || ledgerMonthRows.value.some(r => r.advanceOut || r.advanceIn) || ledgerYearRows.value.some(r => r.advanceOut || r.advanceIn));
    // 點月收支表的某個月 → 切到日常收支，並把「年份／月份」篩選器填上該年月（其他篩選與勾選一併清掉，才看得到該月完整明細）
    const goToMonth = (key) => {
        const [y, m] = key.split('-').map(Number);
        selectedYear.value = y; selectedMonth.value = m;
        expenseMonthFilterScope.value = 'MONTH';
        filterYears.value = [String(y)]; filterMonths.value = [String(m)];
        expenseSearch.value = '';
        selectedCategoryFilters.value = []; selectedItemFilters.value = []; selectedPaymentFilters.value = []; selectedTypeFilters.value = [];
        selectedExpenseIds.value = [];
        activeTab.value = 'expenses';
        nextTick(() => {
            renderCharts();
            const el = document.getElementById('expense-list');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    };

    return {
        monthlyTotalIncome, monthlyTotalExpense, monthlyInvestNet, monthlySavingsRate, monthKey, monthlyNet, netVsPrev, incomeVsPrev, expenseVsPrev, balanceTrend, setCardDay, setCardDue, addCardDueToCalendar,
        cardOffset, cardSlide, goCardOlder, goCardNewer, cardDetail, cardStatements, openCardDetail, catColor, catThemed, swatchColor, catChartColor,
        lightColor, itemChartData, chartCategoryLegend, chartHiddenCats, toggleChartCat, resetChartCats, paymentChartData, payChartMode, payChartClip, payChartClipNote, itemDetail, openItemDetail,
        monthlyInvestSummary, ledgerMonthRows, ledgerYearRows, showOtherCol, showAdvanceCol, goToMonth
    };
};
