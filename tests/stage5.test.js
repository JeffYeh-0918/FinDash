// V27.7 階段五：防誤拖、導覽聚光燈、短版提醒、彈窗版面、設定視窗「完成才生效」
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { movedPast, insideList, DRAG_MOVE_PX, DRAG_HOLD_MS, DRAG_EDGE_PX } from '../js/logic/sortlist.js';
import { spotBlocks, spotTipPos, GUIDE_INTRO_MS } from '../js/logic/guide.js';
import { shortCheck, savingIncomeNote } from '../js/logic/datacheck.js';

const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = read('index.html'), css = read('css/app.css');

test('防誤拖：移動門檻、清單外放開取消', () => {
    assert.equal(movedPast(DRAG_MOVE_PX - 1, 0), false);
    assert.equal(movedPast(DRAG_MOVE_PX, 0), true);
    assert.equal(movedPast(6, 6), true, '斜著移動用距離判斷（8.48px）');
    assert.equal(movedPast(5, 5), false);
    const rects = [{ left: 0, right: 100, top: 0, bottom: 40 }, { left: 0, right: 100, top: 44, bottom: 84 }];
    assert.equal(insideList(rects, 50, 20), true);
    assert.equal(insideList(rects, 50, 84 + DRAG_EDGE_PX), true, '邊界內');
    assert.equal(insideList(rects, 50, 84 + DRAG_EDGE_PX + 1), false, '離清單太遠＝取消');
    assert.equal(insideList(rects, 100 + DRAG_EDGE_PX + 1, 20), false);
    assert.equal(insideList([], 0, 0), false);
    assert.ok(DRAG_HOLD_MS >= 200 && DRAG_HOLD_MS <= 400);
    const src = read('js/features/fd-sort.js');
    assert.ok(src.includes("pend.touch") && src.includes('setTimeout(() => activate(null), DRAG_HOLD_MS)'), '觸控長按才抓起');
    assert.ok(src.includes('if (movedPast(dx, dy)) activate(ev);'), '滑鼠要移動才開始拖');
    assert.ok(src.includes('commit && inside &&'), '放開時在清單外不通知');
});

test('聚光燈：四塊遮罩圍住入口、中間留空；氣泡位置夾在畫面內', () => {
    const r = { x: 100, y: 200, w: 120, h: 40, vw: 1000, vh: 800 };
    const [t, b, l, rt] = spotBlocks(r);
    assert.deepEqual(t, { left: '0px', top: '0px', width: '1000px', height: '200px' });
    assert.deepEqual(b, { left: '0px', top: '240px', width: '1000px', height: '560px' });
    assert.deepEqual(l, { left: '0px', top: '200px', width: '100px', height: '40px' });
    assert.deepEqual(rt, { left: '220px', top: '200px', width: '780px', height: '40px' });
    // 四塊加起來的面積＝整個畫面減掉入口
    const area = spotBlocks(r).reduce((a, s) => a + parseInt(s.width) * parseInt(s.height), 0);
    assert.equal(area, 1000 * 800 - 120 * 40);
    assert.deepEqual(spotBlocks(null), []);
    // 入口超出畫面邊緣時夾住，不產生負數
    const e = spotBlocks({ x: -6, y: -6, w: 60, h: 60, vw: 400, vh: 300 });
    e.forEach(s => assert.ok(parseInt(s.width) >= 0 && parseInt(s.height) >= 0));
    const tipBelow = spotTipPos(r);
    assert.equal(tipBelow.above, false);
    assert.equal(tipBelow.style.top, '252px');
    const tipAbove = spotTipPos({ x: 10, y: 760, w: 40, h: 40, vw: 400, vh: 800 });
    assert.equal(tipAbove.above, true);
    assert.equal(tipAbove.style.left, '12px', '靠左邊緣時氣泡不超出畫面');
    assert.ok(tipAbove.arrow >= 16 && tipAbove.arrow <= 224);
    assert.equal(spotTipPos(null), null);
    assert.ok(GUIDE_INTRO_MS >= 2000 && GUIDE_INTRO_MS <= 4000, '等幾秒後才出現');
});

test('聚光燈範本與樣式：入口在「單次設定」群組、略過捷徑、深色綠／暖色主題色', () => {
    assert.match(html, /<div v-if="guideSpotlight" class="fd-spot"/);
    assert.ok(html.includes('class="fd-spot-skip" @click="skipGuideIntro">我已有資料，略過導覽'));
    const side = html.slice(html.indexOf('<aside class="fd-side"'), html.indexOf('</aside>'));
    assert.ok(/<div class="fd-group">單次設定<\/div>\n<button type="button" class="fd-tool" data-guide-entry @click="openGuide">/.test(side), '電腦版：新手導覽是單次設定的第一項');
    assert.equal((html.match(/data-guide-tools/g) || []).length, 2, '側欄齒輪與手機頂欄「⋯」');
    assert.match(css, /\.fd-spot \{[^}]*z-index: 70/);
    assert.match(css, /\.fd-spot-blk \{ position: absolute;/);
    assert.match(css, /\.fd-spot-ring \{[^}]*pointer-events: none/, '框線不擋點擊，點得到入口');
    assert.match(css, /:root\[data-theme="light"\] \{ --gd-400: 169 73 42/);
    const z = (re) => Number(css.match(re)[1]);
    assert.ok(z(/\.fd-spot \{[^}]*z-index: (\d+)/) > z(/\.fd-guide-overlay \{[^}]*z-index: (\d+)/), '聚光燈在導覽畫面之上');
    const su = read('js/features/settings-ui.js');
    assert.ok(su.includes('const skipGuideIntro = () => { setGuide({ ...guide.value, closed: true, finished: true });'));
    assert.ok(su.includes('guideEntered.value = true; guideOpen.value = true;'), '點入口才進導覽');
});

test('短版提醒：每則一行', () => {
    assert.deepEqual(shortCheck([savingIncomeNote()]), ['股息、利息請改記在一般消費類別']);
    assert.deepEqual(shortCheck(['「固定支出 ／ 交通費」不在類別對照表內', '付款方式「現金」已被刪除']), ['「固定支出／交通費」不在對照表內', '付款方式「現金」已刪除']);
    assert.deepEqual(shortCheck(['其他']), ['其他']);
    assert.deepEqual(shortCheck(null), []);
});

test('記收支表單：付款方式與金額同一列（預付類改顯示已付金額）、備註在後；換付款方式時搬數字', () => {
    const i1 = html.indexOf('<label class="text-slate-400 whitespace-nowrap">付款方式</label>');
    const i2 = html.indexOf("{{ formPrepaid ? '已付金額' : '金額' }}");
    const i3 = html.indexOf('<input v-model="expenseForm.note"');
    assert.ok(i1 > 0 && i1 < i2 && i2 < i3, '順序：付款方式 → 金額（已付金額）→ 備註');
    assert.ok(html.includes('v-model.number="formAmount"'));
    assert.ok(html.includes('@change="onFormPaymentChange"'));
    // 以同樣的規則模擬（與 expenses.js 同一段邏輯）
    const ex = read('js/features/expenses.js');
    assert.ok(ex.includes("get: () => formPrepaid.value ? expenseForm.value.paidAmount : expenseForm.value.amount"));
    const move = (f, toPrepaid) => { const amt = Number(f.amount || 0), paid = Number(f.paidAmount || 0); if (toPrepaid && amt > 0 && !paid) { f.paidAmount = f.amount; f.amount = 0; } else if (!toPrepaid && paid > 0 && !amt) { f.amount = f.paidAmount; f.paidAmount = 0; } return f; };
    assert.deepEqual(move({ amount: 15, paidAmount: 0 }, true), { amount: 0, paidAmount: 15 });
    assert.deepEqual(move({ amount: 0, paidAmount: 15 }, false), { amount: 15, paidAmount: 0 });
    assert.deepEqual(move({ amount: 20, paidAmount: 15 }, true), { amount: 20, paidAmount: 15 }, '兩邊都有值（舊資料）就不動');
    assert.ok(ex.includes("else if (!toPrepaid && paid > 0 && !amt)"));
});

test('彈窗版面：卡片限制在畫面高度內、上下各留 1rem；按鈕列在卡片內固定；手機內距縮小', () => {
    assert.match(css, /\[data-modal\] > \.glass-modal:has\(\.fd-sticky-foot\) \{[^}]*max-height: calc\(100dvh - 2rem\)[^}]*overflow-y: auto/);
    assert.match(css, /\[data-modal\]\.items-center > \.glass-modal:has\(\.fd-sticky-foot\) \{ margin-top: auto; margin-bottom: auto; \}/);
    assert.match(css, /@media \(max-width: 639px\) \{ \[data-modal\] > \.glass-modal:has\(\.fd-sticky-foot\) \{ --fd-mp: var\(--sp-4\); \} \}/);
    assert.equal((html.match(/fd-sticky-foot/g) || []).length, 8);
});

test('設定視窗：取消還原、完成才生效、開窗時暫停上傳', () => {
    const su = read('js/features/settings-ui.js'), sy = read('js/features/sync-ui.js'), mo = read('js/features/modals.js');
    assert.ok(su.includes('const openCategorySettings = (tab = \'map\') => { settingsBegin();') && su.includes('const openPaymentSettings = (tab = \'methods\') => { settingsBegin();'));
    assert.ok(su.includes('ctx.releaseSync(true)') && su.includes('ctx.releaseSync(false)'));
    assert.ok(su.includes('await nextTick();'), '還原後等監聽跑完才放開上傳');
    assert.ok(mo.includes("close: () => ctx.settingsDiscard('showCategoryMapModal')") && mo.includes("dirty: () => ctx.settingsDirty()"));
    assert.ok(sy.includes('if (hold) { hold.pending = true; return; }'));
    assert.ok(sy.includes('hold.cache ||') || sy.includes('hold.cache ||'), '開窗期間自動上傳送的是開窗前的資料');
    assert.ok(sy.includes('if (hold) hold.stale = true;'));
    assert.equal((html.match(/settingsFinish\('show(?:CategoryMap|CardSettings)Modal'\)/g) || []).length, 2, '兩個設定視窗的「完成」');
    assert.equal((html.match(/requestClose\('show(?:CategoryMap|CardSettings)Modal'\)" class="px-4 py-2 text-xs text-slate-400">取消/g) || []).length, 2, '兩個設定視窗都有「取消」');
});

test('項目對照：精簡列表（一個類別一列、點開才看細節）', () => {
    assert.ok(html.includes('class="fd-catlist" role="list"') && html.includes('class="fd-catrow"'));
    assert.ok(html.includes(':aria-expanded="openCatRow === cat"'));
    assert.ok(html.includes('<div v-if="openCatRow === cat" class="fd-catrow-b">'));
    assert.match(css, /\.fd-catrow\.is-open \.fd-catrow-chev \{ transform: rotate\(180deg\); \}/);
    assert.ok(!html.includes('fd-cathead'), '舊的大卡片已拿掉');
});

test('stage5b：聚光燈鎖住捲動與其他操作、圓角洞、匯入按鈕不變形、版本字樣不重疊', () => {
    const su = read('js/features/settings-ui.js');
    for (const k of ["window[f]('wheel', spotBlockScroll, opt)", "window[f]('touchmove', spotBlockScroll, opt)", "window[f]('keydown', spotKey, opt)", "window.scrollTo(0, 0)", "'.fd-side-scroll, .fd-main'"]) assert.ok(su.includes(k), k);
    assert.ok(su.includes("t.closest('[data-guide-entry],[data-guide-tools],.fd-spot-skip')"), 'Enter／空白鍵只放行入口、工具選單鈕、略過');
    assert.ok(!su.includes('if (r.bottom > window.innerHeight || r.top < 0) { try { el.scrollIntoView({ block: \'nearest\' }); } catch (e) { /* 忽略 */ } }\n'), '不在輪詢裡反覆捲動');
    assert.equal((html.match(/class="fd-spot-blk"[^>]*@click\.stop @pointerdown\.stop|class="fd-spot-blk fd-spot-full" @click\.stop @pointerdown\.stop/g) || []).length, 2, '遮罩的點擊不能傳到外層（否則手機會把工具選單關掉、導覽跳回選單鈕）');
    assert.ok(html.includes('<div class="fd-spot-dim"'));
    assert.match(css, /\.fd-spot-dim \{[^}]*border-radius: \.75rem;[^}]*box-shadow: 0 0 0 200vmax var\(--spot-dim\)/, '變暗用圓角洞，與框線同一個圓角');
    assert.match(css, /\.fd-spot-blk \{ position: absolute; background: transparent; pointer-events: auto; \}/);
    assert.match(css, /html\.fd-spot-lock, html\.fd-spot-lock body \{ overflow: hidden; \}/);
    assert.ok(html.includes('class="shrink-0 whitespace-nowrap px-4 h-10') && html.includes('class="fd-import-ok px-4 fd-btn-primary'), '匯入預覽：取消不換行');
    assert.match(css, /\.fd-import-ok \{ flex: 1; min-width: 0;/);
    assert.match(css, /@media \(max-width: 1023px\) \{ \.fd-version \{ display: none; \} \}/);
    assert.ok(html.includes('<div class="fd-ver-m select-none">FinDash {{ appVersion }}</div>'));
});
