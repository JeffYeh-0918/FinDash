import { themedHex } from '../logic/palette.js';
import { upsertChart } from '../logic/chart-upsert.js';
import { assignColors, buildAlloc, ALLOC_DARK, ALLOC_LIGHT, OTHER_DARK, OTHER_LIGHT } from '../logic/alloc.js';
import { fmtMoney, fmtCompact } from '../logic/money.js';
import { hideAmt, MASK_TEXT } from './privacy.js';

const { ref, watch, nextTick } = Vue;
const COLOR_KEY = 'findash.stockColors';
// FinDash 功能模組：圖表（Chart.js）
// 由 index.html 的 setup() 原文搬出；ctx 是共用環境（其他模組提供的成員）。

// 圖表動畫縮短為 300ms；系統設為「減少動態」時不播
const CHART_ANIM = (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) ? false : { duration: 300 };

export const useCharts = (ctx) => {
    // 取用「較晚建立」的模組成員（模組之間互相呼叫）：用到的當下才去 ctx 找
    const itemChartData = { get value() { return ctx.itemChartData.value; }, set value(v) { ctx.itemChartData.value = v; } };
    const catChartColor = (...args) => ctx.catChartColor(...args);
    const lightColor = (...args) => ctx.lightColor(...args);
    const openItemDetail = (...args) => ctx.openItemDetail(...args);
    const paymentChartData = { get value() { return ctx.paymentChartData.value; }, set value(v) { ctx.paymentChartData.value = v; } };
    const payChartMode = { get value() { return ctx.payChartMode.value; } };
    const payChartClip = { get value() { return ctx.payChartClip.value; } };
    const stockHoldings = { get value() { return ctx.stockHoldings.value; }, set value(v) { ctx.stockHoldings.value = v; } };

    // V27.5：四個圖表各建立一次，之後只更新資料與選項（見 js/logic/chart-upsert.js）；進場動畫只在第一次建立時播
    const charts = { item: null, payment: null, stockPL: null, stockAlloc: null };
    const allocLegend = ref([]);
    const allocHover = ref(-1);                                   // 目前滑到的甜甜圈切片（圖例同步亮起）                                  // 甜甜圈右側（手機在下方）的圖例：代碼、名稱、占比、顏色
    watch(hideAmt, () => nextTick(() => renderCharts({ instant: true })));         // 切換「隱藏金額」：重畫（提示框與圓心的金額跟著遮）
    // ---------- 圖表共用樣式：格線、刻度顏色、數值標籤（所有長條圖一致） ----------
    // V27：圖表顏色從 CSS 色票（--c-*／--t-*）讀取，亮色／深色主題各自正確；切換主題時由 theme 模組呼叫 renderCharts 重畫
    const cssVar = (name) => { try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch (e) { return ''; } };
    const tok = (name, fallback, a = 1) => { const v = cssVar(name); const t = (v ? v.split(/\s+/) : fallback.split(' ')).join(','); return a === 1 ? `rgb(${t})` : `rgba(${t},${a})`; };
    const hexA = (name, fallback, a) => { const h = (cssVar(name) || fallback).replace('#', ''); const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16); return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; };
    const chartGrid = () => tok('--c-slate-400', '148 163 184', 0.1);
    const chartMuted = () => tok('--t-slate-400', '148 163 184');
    const chartStrong = () => tok('--t-slate-200', '226 232 240');
// V26.1：台股慣例紅漲綠跌（與 css 的 --gain／--loss 同色）
const plGainBg = () => hexA('--gain', '#ff6b7a', 0.8), plLossBg = () => hexA('--loss', '#34d399', 0.8);
// V26.1：圖表字型與文字色（繁中字型堆疊；沒有 Chart.defaults 的環境（測試）就略過）
if (typeof Chart !== 'undefined' && Chart.defaults && Chart.defaults.font) {
    Chart.defaults.font.family = 'system-ui, -apple-system, "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif';
    Chart.defaults.color = chartMuted();
}
    const valueAxisStyle = (extra = {}) => ({ beginAtZero: true, ticks: { color: chartMuted() }, grid: { color: chartGrid() }, ...extra });
    const categoryAxisStyle = (extra = {}) => ({ ticks: { color: chartStrong() }, grid: { display: false }, ...extra });
    const valueLabelPlugin = {
        id: 'valueLabels',
        afterDatasetsDraw(chart, args, opts) {
            if (!opts || opts.display === false) return;
            const { ctx, scales } = chart;
            const horizontal = chart.options.indexAxis === 'y';
            ctx.save();
            ctx.font = '12px sans-serif';
            ctx.fillStyle = chartStrong();
            ctx.textBaseline = 'middle';
            chart.data.labels.forEach((_, i) => {
                let total = 0, visible = false;
                chart.data.datasets.forEach((ds, di) => { if (chart.isDatasetVisible(di)) { total += Number(ds.data[i] || 0); visible = true; } });
                const bar = chart.getDatasetMeta(0).data[i];
                if (!visible || !bar || total === 0) return;
                // opts.totals：要顯示的實際總額（占比模式每條都是 100，但標籤仍要顯示金額）；長條超過刻度上限＝被截斷，標上斷線記號與「⫽」
                const real = opts.totals ? Number(opts.totals[i] || 0) : total;
                const clipped = horizontal && total > scales.x.max + 1e-6;   // 加一點容差：占比模式各段加總可能是 100.00000000000001
                const text = Math.round(real).toLocaleString() + (clipped ? ' ⫽' : '');
                if (horizontal && clipped) {
                    ctx.save(); ctx.strokeStyle = tok('--c-slate-840', '27 35 54'); ctx.lineWidth = 5;
                    [-16, -8].forEach(dx => { ctx.beginPath(); ctx.moveTo(chart.chartArea.right + dx + 4, bar.y - bar.height / 2 - 2); ctx.lineTo(chart.chartArea.right + dx - 4, bar.y + bar.height / 2 + 2); ctx.stroke(); });
                    ctx.restore();
                }
                if (horizontal) { ctx.textAlign = 'left'; ctx.fillText(text, scales.x.getPixelForValue(Math.min(total, scales.x.max)) + 6, bar.y); }
                else { ctx.textAlign = 'center'; ctx.fillText(text, bar.x, scales.y.getPixelForValue(total) + (total >= 0 ? -10 : 12)); }
            });
            ctx.restore();
        }
    };
    // 甜甜圈中心文字（總市值、未實現損益）。內容由 options.plugins.fdCenter.lines 提供，update() 時會跟著更新
    const centerPlugin = {
        id: 'fdCenter',
        afterDraw(chart, args, opts) {
            if (!opts) return;
            const act = chart.getActiveElements ? chart.getActiveElements() : [];
            const hi = act.length ? act[0].index : -1;
            const lines = (hi >= 0 && opts.hoverLines && opts.hoverLines[hi]) || opts.lines;
            if (!lines || !lines.length) return;
            const { ctx: c, chartArea: a } = chart;
            const cx = (a.left + a.right) / 2, cy = (a.top + a.bottom) / 2;
            c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
            lines.forEach(l => {
                c.font = l.font; c.fillStyle = l.color;
                let t = String(l.text);
                if (l.maxWidth && c.measureText(t).width > l.maxWidth) { while (t.length > 1 && c.measureText(t + '…').width > l.maxWidth) t = t.slice(0, -1); t += '…'; }
                c.fillText(t, cx, cy + l.dy);
            });
            c.restore();
        }
    };
    // opts.instant：不播動畫、直接換（切換主題或隱藏金額時用，避免舊色新色漸變的過渡畫面）
    const renderCharts = (opts) => {
        const mode = opts && opts.instant === true ? 'none' : undefined;
        if (typeof Chart !== 'undefined' && Chart.defaults) Chart.defaults.color = chartMuted();
        upsertChart(charts, 'item', document.getElementById('itemChart'), () => {
            const items = itemChartData.value;
            const base = items.map(x => x.isOther ? tok('--c-slate-500', '100 116 139') : catChartColor(x.category));
            return {
                type: 'bar',
                data: {
                    labels: items.map(x => x.item),
                    datasets: [
                        { label: '自己付', data: items.map(x => x.self), backgroundColor: base, borderRadius: 4 },
                        { label: '預付', data: items.map(x => x.prepaid), backgroundColor: base.map(c => lightColor(c)), borderColor: base, borderWidth: 1, borderRadius: 4 }
                    ]
                },
                options: {
                    animation: CHART_ANIM,
                    indexAxis: 'y', responsive: true, maintainAspectRatio: false,
                    layout: { padding: { right: 64 } },
                    plugins: {
                        legend: { display: false },
                        valueLabels: { display: true },
                        tooltip: { callbacks: { label: (c) => `${c.dataset.label}：$ ${Number(c.raw || 0).toLocaleString()}` } }
                    },
                    scales: { x: valueAxisStyle({ stacked: true }), y: categoryAxisStyle({ stacked: true }) },
                    onClick: (evt, els) => { if (els.length) openItemDetail(itemChartData.value[els[0].index]); },
                    onHover: (evt, els) => { if (evt.native && evt.native.target) evt.native.target.style.cursor = els.length ? 'pointer' : 'default'; }
                },
                plugins: [valueLabelPlugin]
            };
        }, Chart, mode);

        upsertChart(charts, 'payment', document.getElementById('paymentChart'), () => {
            const pay = paymentChartData.value;   // { categories, rows }：每個付款管道一條，條內依類別堆疊（顏色與項目圖的類別色一致）
            const share = payChartMode.value === 'share', clip = payChartClip.value;   // 占比：每條都當 100%；金額：有大額離群值時刻度上限截斷
            const totals = pay.rows.map(r => r.total);
            const rawOf = (c) => (c.dataset.raw ? c.dataset.raw[c.dataIndex] : c.raw);
            return {
                type: 'bar',
                data: {
                    labels: pay.rows.map(r => r.method),
                    datasets: pay.categories.map(cat => {
                        const raw = pay.rows.map(r => r.cats[cat] || 0);
                        return { label: cat, raw, data: share ? raw.map((v, i) => (totals[i] ? (v / totals[i]) * 100 : 0)) : raw, backgroundColor: catChartColor(cat), borderColor: tok('--c-slate-900', '15 23 42', 0.9), borderWidth: 1, borderRadius: 3, clip: { right: 0, left: false, top: false, bottom: false } };   // 只在右側裁切：超過刻度上限的長條在圖框邊緣截斷
                    })
                },
                options: {
                    animation: CHART_ANIM,
                    indexAxis: 'y', responsive: true, maintainAspectRatio: false,
                    layout: { padding: { right: 72 } },
                    plugins: {
                        legend: { display: false },
                        valueLabels: { display: true, totals },
                        tooltip: {
                            filter: (c) => Number(rawOf(c) || 0) > 0,
                            callbacks: {
                                label: (c) => share ? `${c.dataset.label}：${Math.round(c.raw)}%（$ ${Number(rawOf(c) || 0).toLocaleString()}）` : `${c.dataset.label}：$ ${Number(c.raw || 0).toLocaleString()}`,
                                footer: (items) => items.length ? `合計：$ ${Math.round(totals[items[0].dataIndex] || 0).toLocaleString()}` : ''
                            }
                        }
                    },
                    scales: { x: valueAxisStyle({ stacked: true, ...(share ? { max: 100, ticks: { color: chartMuted(), callback: (v) => v + '%' } } : (clip.max ? { max: clip.max } : {})) }), y: categoryAxisStyle({ stacked: true }) }
                },
                plugins: [valueLabelPlugin]
            };
        }, Chart, mode);

        upsertChart(charts, 'stockPL', document.getElementById('stockPLChart'), () => {
            const holdings = stockHoldings.value;
            return {
                type: 'bar',
                data: {
                    labels: holdings.map(h => h.symbol),
                    datasets: [{ label: '未實現損益', data: holdings.map(h => h.unrealizedPL), backgroundColor: holdings.map(h => h.unrealizedPL >= 0 ? plGainBg() : plLossBg()), borderRadius: 4 }]
                },
                options: {
                    animation: CHART_ANIM,
                    responsive: true, maintainAspectRatio: false,
                    layout: { padding: { top: 18, bottom: 6 } },
                    plugins: { legend: { display: false }, valueLabels: { display: true } },
                    scales: { x: categoryAxisStyle(), y: valueAxisStyle({ beginAtZero: true, grace: '12%' }) }
                },
                plugins: [valueLabelPlugin]
            };
        }, Chart, mode);

        upsertChart(charts, 'stockAlloc', document.getElementById('stockAllocationChart'), () => {
            const holdings = stockHoldings.value;
            // 顏色分配：每個代碼固定一色（記在這台裝置）；不再持有的代碼釋放顏色，給之後新增的股票
            let saved = {}; try { saved = JSON.parse(localStorage.getItem(COLOR_KEY) || '{}') || {}; } catch (e) { saved = {}; }
            const map = assignColors(holdings, saved);
            try { localStorage.setItem(COLOR_KEY, JSON.stringify(map)); } catch (e) { /* 無痕模式：略過 */ }
            const slices = buildAlloc(holdings, map);
            const light = document.documentElement.getAttribute('data-theme') === 'light';
            const pal = light ? ALLOC_LIGHT : ALLOC_DARK, other = light ? OTHER_LIGHT : OTHER_DARK;
            const colors = slices.map(x => (x.isOther ? other : pal[x.colorIndex]));
            allocLegend.value = slices.map((x, i) => ({ key: x.symbol, symbol: x.symbol, name: x.name, pct: (x.share * 100).toFixed(1), color: colors[i], isOther: !!x.isOther }));
            const hide = hideAmt.value;
            const money = (v) => (hide ? '$ ' + MASK_TEXT : fmtCompact(v));
            // 中心文字：總市值＋未實現損益（單位 $，100 萬以上用「萬」「億」）；損益用 --gain／--loss（紅漲綠跌）並帶 ▲▼ 與正負號
            const total = Number(ctx.totalInvestmentMarketValue.value) || 0, ev = ctx.etfView.value, pl = Number(ev.pl) || 0;   // 損益與報酬率跟著「不含息／含息」切換
            const plColor = (cssVar(pl >= 0 ? '--gain' : '--loss') || (pl >= 0 ? '#ff6b7a' : '#34d399'));
            const lines = slices.length ? [
                { text: '總市值', font: '12px sans-serif', color: chartMuted(), dy: -26 },
                { text: money(total), font: '600 20px sans-serif', color: chartStrong(), dy: -6 },
                { text: `${ctx.plArrow(pl)}${ctx.plSign(pl)}${hide ? '$ ' + MASK_TEXT : fmtCompact(pl)}`, font: '13px sans-serif', color: plColor, dy: 16 },
                { text: `${ev.inc ? '含息 ' : ''}(${ctx.plSign(pl)}${ev.rate}%)`, font: '12px sans-serif', color: plColor, dy: 34 }
            ] : [];
            // hover 某一塊：圓心改顯示該標的（代碼、名稱、金額、占比），取代會蓋住圓心文字的浮動提示框
            const hoverLines = slices.map(x => [
                { text: x.symbol, font: '600 14px sans-serif', color: chartStrong(), dy: -26, maxWidth: 120 },
                { text: x.isOther ? x.name : x.name, font: '11px sans-serif', color: chartMuted(), dy: -9, maxWidth: 120 },
                { text: money(x.value), font: '600 18px sans-serif', color: chartStrong(), dy: 14, maxWidth: 124 },
                { text: `占比 ${(x.share * 100).toFixed(1)}%`, font: '12px sans-serif', color: chartMuted(), dy: 35 }
            ]);
            return {
                type: 'doughnut',
                data: {
                    labels: slices.map(x => (x.isOther ? x.symbol : `${x.symbol} ${x.name}`)),
                    datasets: [{ data: slices.map(x => x.value), backgroundColor: colors, borderColor: light ? tok('--c-slate-950', '252 247 236') : tok('--c-slate-850', '19 30 50'), borderWidth: 2, hoverOffset: 6 }]
                },
                options: {
                    animation: CHART_ANIM, responsive: true, maintainAspectRatio: false, cutout: '64%',
                    layout: { padding: 6 },
                    plugins: {
                        legend: { display: false },
                        tooltip: { enabled: false },
                        fdCenter: { lines, hoverLines }
                    },
                    onHover: (evt, els) => { allocHover.value = els && els.length ? els[0].index : -1; }
                },
                plugins: [centerPlugin]
            };
        }, Chart, mode);
    };

    return {
        renderCharts, allocLegend, allocHover
    };
};
