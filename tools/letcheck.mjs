// 檢查：功能模組裡的 let 變數不可以被 return（會變成「值的複製」，之後的變動別人看不到）。
// 用法：node --expose-internals tools/letcheck.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from './scope.mjs';

const DIR = fileURLToPath(new URL('../js/features', import.meta.url));
let bad = 0;
for (const f of fs.readdirSync(DIR).filter(n => n.endsWith('.js'))) {
    const ast = parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    let body = null;
    // 只看「use 開頭、函式本體是區塊」的匯出（motion.js 另外匯出元件與小工具，略過）
    ast.body.forEach(n => { const init = n.type === 'ExportNamedDeclaration' && n.declaration && n.declaration.declarations && n.declaration.declarations[0].init; if (init && /^use[A-Z]/.test(n.declaration.declarations[0].id.name) && init.type === 'ArrowFunctionExpression' && init.body && init.body.body) body = init.body.body; });
    if (!body) continue;   // use 開頭的匯出才檢查（fd-select.js 這類只匯出指令／工具的檔案略過）
    const lets = body.filter(s => s.type === 'VariableDeclaration' && s.kind === 'let').flatMap(s => s.declarations.map(d => d.id.name));
    const ret = body.find(s => s.type === 'ReturnStatement').argument.properties.map(p => p.key.name);
    const exported = lets.filter(n => ret.includes(n));
    if (exported.length) { bad++; console.log(`❌ ${f}：let 變數被匯出 → ${exported.join(', ')}`); }
}
if (bad) process.exit(1);
console.log('✅ 功能模組內的 let 變數都沒有對外匯出');
