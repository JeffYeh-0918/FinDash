// V27.7：範本標籤要成對。Vue 在瀏覽器裡編譯 #app 的範本，只要有一個多餘或漏掉的結束標籤，整個畫面就不會啟動
// （使用者會看到 {{ dialog.title }} 這種原始字樣）。煙霧測試不編譯範本、抓不到這類錯，所以在這裡檢查。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const VOID = new Set(['input', 'br', 'img', 'hr', 'meta', 'link', 'source', 'col']);
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
const check = (src) => {
    const stack = [], errs = [];
    let m;
    TAG.lastIndex = 0;
    while ((m = TAG.exec(src))) {
        if (m[0].startsWith('<!--')) continue;
        const [, close, name, , self] = m;
        const line = src.slice(0, m.index).split('\n').length;
        if (self || VOID.has(name)) continue;
        if (!close) { stack.push({ name, line }); continue; }
        const top = stack[stack.length - 1];
        if (top && top.name === name) stack.pop();
        else { errs.push(`第 ${line} 行的 </${name}> 沒有對應的開頭（目前最內層是 <${top ? top.name : '無'}>，開在第 ${top ? top.line : '-'} 行）`); break; }
    }
    return { errs, open: stack.map(s => `<${s.name}>（第 ${s.line} 行）`) };
};
test('index.html 的範本標籤成對（多一個 </div> 整個畫面就不會啟動）', () => {
    // 只檢查 <body> 到主程式 <script type="module"> 之前的標記
    const markup = html.slice(html.indexOf('<body'), html.indexOf('<script type="module">'));
    const r = check(markup);
    assert.deepEqual(r.errs, []);
    assert.deepEqual(r.open.filter(x => !/^<(body|html)>/.test(x)), [], '有標籤沒有關閉');
});
test('標籤檢查本身可以抓到錯誤（多一個結束標籤／少一個）', () => {
    assert.ok(check('<div><span>a</span></div></div>').errs.length > 0);
    assert.ok(check('<div><div></div>').open.length > 0);
    assert.deepEqual(check('<div v-if="a.length > b.length"><input type="x"><br/></div>').errs, []);
});
