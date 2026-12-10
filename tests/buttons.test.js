// V27.7 5b：按鈕分級（主要／次要／文字；危險＝紅色變體；不改高度）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (p) => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8');
const html = read('index.html');
const css = read('css/app.css');
const tags = html.match(/<button\b[^>]*>/g) || [];
const withText = (txt, cls) => (html.match(new RegExp('<button\\b[^>]*class="[^"]*' + cls + '[^"]*"[^>]*>\\s*' + txt, 'g')) || []).length;

test('5b 三個等級與紅色變體都有定義，且不設高度（維持原高度）', () => {
    for (const sel of ['.fd-btn-primary.is-stock', '.fd-btn-primary.is-danger', '.fd-btn-secondary', '.fd-btn-secondary.is-danger', '.fd-btn-ghost', '.fd-btn-ghost.is-accent', '.fd-btn-ghost.is-danger', '.fd-btn-ghost.is-link']) {
        assert.ok(css.includes(sel + ' {') || css.includes(sel + ':hover') || css.includes(sel + ','), sel);
    }
    const block = css.slice(css.indexOf('V27.7 5b 按鈕分級'));
    assert.ok(!/(^|\n)[^\n]*\{[^}]*(\bheight|min-height|padding)\s*:/.test(block), '分級樣式不改高度與內距');
});

test('5b 取消＝文字級（確認對話框除外＝次要）；確認對話框的危險確認＝主要紅色變體', () => {
    const cancels = tags.filter((t) => /@click="requestClose\('(showApiConfigModal|showCategoryMapModal|showCardSettingsModal|showExpenseModal|showStockModal|showBatchDateModal|showBatchCopyModal|showImportPreviewModal|showResetModal)'\)"/.test(t) && !/關閉/.test(t));
    const ghostCancel = cancels.filter((t) => t.includes('fd-btn-ghost'));
    assert.equal(ghostCancel.length, 9, '九個視窗的取消都是文字級');
    assert.ok(/@click="cancelDialog"[^>]*class="[^"]*fd-btn-secondary/.test(html), '對話框取消＝次要');
    assert.ok(html.includes("dialog.danger ? 'fd-btn-primary is-danger' : 'fd-btn-primary'"));
});

test('5b 主要按鈕：ETF／記股票用 is-stock 藍；初始化確認用紅色變體', () => {
    assert.ok(/class="px-4 py-2 fd-btn-primary is-stock text-white rounded-lg"/.test(html), '記股票儲存');
    assert.ok(html.includes('class="fd-fd-done fd-btn-primary is-stock"'), 'ETF 抽屜完成');
    assert.equal((html.match(/class="fd-empty-btn fd-btn-primary is-stock"/g) || []).length, 2);
    assert.equal((html.match(/class="fd-empty-btn fd-btn-primary"/g) || []).length, 4);
    assert.equal((html.match(/class="fd-empty-btn fd-btn-secondary"/g) || []).length, 3);
    assert.ok(/fd-reset-btn fd-btn-primary is-danger/.test(html));
    assert.ok(html.includes('class="px-4 py-2 fd-btn-primary text-white'), 'API 儲存並連結（原本寫死天藍）');
});

test('5b 批次列：全部是次要（淡底＋色框，沿用原配色），批次刪除＝紅色變體；日常與 ETF 手機選取列同一種樣式', () => {
    assert.equal(withText('批次複製', 'fd-btn-secondary is-green'), 1);
    assert.equal(withText('填付款日', 'fd-btn-secondary is-indigo'), 1);
    assert.equal(withText('填結算日', 'fd-btn-secondary is-amber'), 1);
    assert.equal(withText('批次刪除', 'fd-btn-secondary is-danger'), 3, '電腦版日常收支、電腦版 ETF、手機 ETF 選取列');
    assert.ok(html.includes('class="fdm-btn fd-btn-secondary is-green"') && html.includes('class="fdm-btn fd-btn-secondary is-danger"'));
    assert.ok(!html.includes('class="fdm-btn fd-btn-primary"'), '手機選取列沒有實心按鈕');
    assert.equal((html.match(/class="fdm-btn fd-btn-secondary"/g) || []).length, 4);
});

test('5b 不再有寫死色底的操作按鈕（sky／indigo／amber／rose 實心底）', () => {
    const bad = tags.filter((t) => /(?<![:\w-])(bg-(sky|amber)-[5-7]00|bg-indigo-600|bg-rose-600)/.test(t) && !/is-dirty|syncBadge/.test(t));
    assert.deepEqual(bad, []);
});

test('5b 抽屜「重設篩選器」維持文字樣式（使用者決定）', () => {
    assert.equal((html.match(/class="fd-fd-reset"/g) || []).length, 2);
    assert.ok(/\.fd-fdrawer \.fd-fd-reset \{[^}]*text-decoration: underline/.test(css));
});

test('5b 不納入分級的類型沒被誤套', () => {
    for (const t of tags) {
        if (/fd-nav-item|fd-bn-item|fd-tool\b|fd-top-btn|fd-opt-btn|fd-guide-|fd-theme-switch|fd-ms-btn|fd-catchip|fd-hold-sum/.test(t)) {
            assert.ok(!/fd-btn-(primary|secondary|ghost)/.test(t), t.slice(0, 80));
        }
    }
});

test('5b 修正：匯入說明下載鈕＝主要（有 icon）、初始化的「先匯出」＝次要、信用卡頁用天空藍、設定視窗的新增連結各自的顏色', () => {
    assert.ok(/<button @click="downloadTemplateExcel" class="[^"]*fd-btn-primary text-white[^"]*">\s*<i data-lucide="download"/.test(html));
    assert.ok(/fd-reset-btn fd-btn-secondary is-green">先匯出 Excel 備份/.test(html));
    assert.ok(html.includes('fd-btn-primary is-card text-white">信用卡設定') && (html.match(/fd-btn-secondary is-sky/g) || []).length === 2);
    assert.ok(/\.fd-btn-primary\.is-card \{ background-color: rgb\(var\(--c-sky-700\)\)/.test(css));
    for (const k of ['is-item', 'is-sky']) assert.ok(html.includes('fd-btn-ghost ' + k), k);
    assert.ok(!html.includes('fd-btn-ghost is-pay'), '付款與帳單的「＋ 新增」維持綠色');
    assert.ok(html.includes('watchIcons()') && html.includes("i[data-lucide]"), '新插入的 lucide 圖示有保底補建');
});

test('5b plus5：每次開啟系統都播開場動畫（不再只有新使用者）；匯入勾選的說明與實際行為一致；初始化提示不再寫錯字數', () => {
    const su = read('js/features/settings-ui.js');
    assert.ok(su.includes('const showSplash = ref(!stillMotion);') && su.includes('nextTick(() => { if (launchSplash)'), '一開啟就顯示開場，畫面出現後才計時');
    assert.ok(su.includes('if (!launchSplash) showSplash.value = false;'), '開啟當下的開場不會被「不是新使用者」立刻關掉');
    assert.ok(html.includes('<b>新類別與項目加入對照表</b>'));
    assert.ok(html.includes('不論是否勾選，紀錄都照原樣匯入，其中的類別、項目與付款方式也都會出現在選單裡'));
    assert.ok(!html.includes('兩個字確認'));
    assert.ok(!/fd-guide-overlay \{ animation/.test(css), '不再有導覽蓋板的額外動畫（那是誤判）');
});
