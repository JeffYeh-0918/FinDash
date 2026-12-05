import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');
const src = fs.readFileSync(new URL('../js/features/info.js', import.meta.url), 'utf8');
const infos = [...html.matchAll(/<fd-info label="([^"]+)"( list)?>([\s\S]*?)<\/fd-info>/g)];

test('V27.6c ⓘ：元件已註冊、import map 有 info.js、共 19 處、每處都有標題', () => {
    assert.match(html, /import \{ FdInfo \} from '\.\/js\/features\/info\.js'/);
    assert.match(html, /\.component\('fd-info', FdInfo\)/);
    assert.match(html, /"\.\/js\/features\/info\.js": "\.\/js\/features\/info\.js\?v=3"/);
    assert.equal((html.match(/<fd-info /g) || []).length, 19);
    assert.equal(infos.length, 19, '每個 <fd-info> 都要有 label 且有對應的結尾標籤');
});

test('V27.6c ⓘ：內容只放 span（放 p／div 會讓瀏覽器把外層 <p> 提早截斷）', () => {
    for (const [, label, , body] of infos) {
        assert.ok(!/<(p|div|ul|ol|dl|table|h\d)\b/i.test(body), `「${label}」的說明內容不可含區塊標籤`);
        assert.match(body, /class="fd-tip-line"/, `「${label}」沒有任何說明內容`);
    }
});

test('V27.6c ⓘ：長說明已搬進浮窗；畫面只留一行提示；舊的長句不再出現', () => {
    assert.ok(!html.includes('以「金額」計算。收入＝薪資等收入＋股息'));
    assert.ok(!html.includes('比較說明：消費支出比上月'));
    assert.ok(!html.includes('依各卡結帳日推算帳期，金額為該帳期內'));
    assert.ok(!html.includes('尚未連接 API：目前只能取得'));
    assert.match(html, /以「金額」計算；點任一個月可跳到該月明細。<fd-info label="月收支欄位怎麼算">/);
    for (const m of infos) {   // 畫面上的提示（fd-info 之外的文字）不超過 40 字
        const i = html.indexOf(m[0]); const before = html.slice(0, i).replace(/<[^>]*$/, '').replace(/\{\{[^}]*\}\}/g, 'x'.repeat(30)).split(/<[^>]*>/).pop().trim();   // fd-info 前面、最近一個標籤之後的純文字
        assert.ok(before.length <= 40, `「${m[1]}」前面的提示太長（${before.length} 字）：${before}`);
    }
});

test('V27.6c ⓘ：月收支名詞說明以程式為準——投資後現金要扣「儲蓄淨存入」；五個名詞都有說明', () => {
    const month = infos.find(m => m[1] === '月收支欄位怎麼算')[3];
    assert.match(month, /投資後現金<\/b>：結餘 − 投資淨投入 − 儲蓄淨存入 − 代墊淨額/);
    for (const t of ['代墊淨額', '儲蓄淨存入', '投資後現金', '投資淨投入']) assert.ok(month.includes(`<b>${t}</b>`), t);
    const paid = infos.find(m => m[1] === '已付金額與儲值事件')[3];
    assert.ok(paid.includes('<b>已付金額</b>') && paid.includes('<b>儲值事件</b>'));
    for (const t of ['代墊淨額', '儲蓄淨存入', '投資後現金']) assert.match(html, new RegExp(`<th[^>]*>${t}<fd-info label="${t}">`));
    const logic = fs.readFileSync(new URL('../js/logic/ledger.js', import.meta.url), 'utf8');
    assert.match(logic, /after: b\.income - b\.consume - \(b\.buy - b\.sell\) - b\.other - /);   // 說明文字與實際算法一致
});

test('V27.6c ⓘ：元件行為——同時只開一個、Esc／點外面／✕ 關閉、手機底部面板、卸載時清掉監聽', () => {
    assert.match(src, /const openId = ref\(0\)/);
    assert.match(src, /aria-haspopup="dialog"/); assert.match(src, /:aria-expanded=/);
    assert.match(src, /e\.key === 'Escape'/); assert.match(src, /e\.stopPropagation\(\)/);
    assert.match(src, /e\.key === 'Tab'/);   // 焦點留在浮窗內
    assert.match(src, /window\.innerWidth < 640/);
    assert.match(src, /<Teleport to="body">/);
    assert.match(src, /@click="close\(\)"/); assert.match(src, /aria-label="關閉說明"/);
    assert.match(src, /onBeforeUnmount\(\(\) => \{ listen\(false\)/);
    assert.match(src, /btn\.value\.focus\(\{ preventScroll: true \}\)/);   // 關閉後焦點回到按鈕
});

test('V27.6c ⓘ：樣式——舊氣泡樣式已拆、亮色版卡片底、手機浮動面板、層級高於一般視窗', () => {
    assert.equal((css.match(/\.fd-info-(btn|pop)\b/g) || []).length, 0, '舊的 .fd-info-btn／.fd-info-pop 已拆掉，統一用 fd-info 元件（fd-tip-*）');
    assert.match(css, /\.fd-tip-layer \{[^}]*z-index: 80/);
    assert.match(css, /\[data-theme="light"\] \.fd-tip-pop \{ background: rgb\(var\(--c-slate-950\)\)/);
    assert.match(css, /\.fd-tip-sheet \{[^}]*left: 12px; right: 12px; bottom: calc\(12px \+ env\(safe-area-inset-bottom[^}]*border-radius: 1rem;/);   // 手機：左右各留 12px、四邊圓角
    assert.match(css, /\.fd-tip-btn::after \{[^}]*inset: -\.5rem/);
});

test('V27.6c ⓘ：電腦版捲動時浮窗跟著按鈕走，只有按鈕捲出畫面才關', () => {
    assert.match(src, /requestAnimationFrame\(\(\) => \{/);
    assert.match(src, /if \(c\.out\) close\(false\); else pos\.value = c\.style;/);
    assert.ok(!/const onScroll = \(e\) => \{ if \(!isSheet\.value && !\(panel\.value && panel\.value\.contains\(e\.target\)\)\) close\(false\); \};/.test(src), '不可再是「一捲動就關」');
    assert.match(src, /r\.bottom < 0 \|\| r\.top > window\.innerHeight/);
});

test('V27.6c ⓘ：說明文字不寫可修改的類別／項目／付款方式名稱，只用設定頁上的名稱（代墊、儲蓄投資、預付類、儲值事件）', () => {
    for (const [, label, , body] of infos) for (const w of ['給家裡', '悠遊卡', '每月費用', '固定支出', '墊付', '交通費', '投資儲蓄', '薪資'])
        assert.ok(!body.includes(w), `「${label}」的說明不應出現「${w}」`);
    assert.ok(!html.includes('給家裡') && !html.includes('悠遊卡'), '畫面提示也不該有個人化字樣');
});

test('V27.6c 底部「新增」展開選單：兩個主題同一套——標籤不用膠囊、暈影跟著主題底色、遮罩 82%', () => {
    assert.match(css, /^\.fd-fan-lb \{ text-shadow: 0 0 6px rgb\(var\(--c-slate-950\) \/ \.95\), 0 1px 3px rgb\(var\(--c-slate-950\) \/ \.9\); \}/m);
    assert.match(css, /^\.fd-scrim-add \{ z-index: 39; background: rgb\(var\(--c-slate-950\) \/ 0\.82\);/m);
    assert.ok(!/fd-fan-lb[^{]*\{[^}]*(border-radius|background:)/.test(css), '標籤不可有膠囊（圓角或底色）');
    assert.ok(!/\[data-theme="light"\][^{]*\.(fd-fan-lb|fd-scrim-add)/.test(css), '兩個主題要統一，不再有暖色版專屬規則');
});

test('V27.6c ⓘ：用設定頁上的名稱描述（代墊、儲蓄投資、預付類、儲值事件），而且這些名稱在設定頁真的存在', () => {
    const month = infos.find(m => m[1] === '月收支欄位怎麼算')[3];
    assert.ok(month.includes('設為「代墊」') && month.includes('設為「儲蓄投資」'));
    assert.ok(infos.find(m => m[1] === '已付金額與儲值事件')[3].includes('設為「預付類」'));
    for (const w of ['代墊', '儲蓄投資', '預付類', '儲值事件']) assert.ok(html.indexOf(w) !== html.lastIndexOf(w), `設定頁應該有「${w}」`);
    assert.ok(!html.includes('每月預付'), '圖例不寫死「每月預付」');
});
