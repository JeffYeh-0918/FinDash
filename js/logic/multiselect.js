// FinDash 純邏輯（V27.7）：多選下拉（篩選列）的勾選規則（Excel 式）。
// 已選清單 model 是空的＝「全部」（不篩選）。另有一個暫時狀態 none＝「全部取消勾選、準備重新挑選」：
//   none 時 model 仍是 []（清單先不縮成 0 筆），畫面上每一格都沒勾；挑第一個項目後才開始篩選。
// 操作：
//   點「全部」：目前是全部 → 變成 none（全取消）；其他狀態（部分選取、none）→ 回到全部。
//   點某個項目：全部 → 除了它以外全選；none → 只選它；部分選取 → 加入／移除；
//               勾滿 → 回到全部；移除到一個都不剩 → 變成 none。
//   關閉下拉時若還是 none → 回到全部（避免留下「沒勾卻在顯示全部」的狀態）。
const uniq = (arr) => Array.from(new Set(arr));
export const isAllChecked = (model, none = false) => !none && model.length === 0;
export const isChecked = (model, value, none = false) => !none && (model.length === 0 || model.includes(value));
// 回傳新的 { model, none }
export const flipValue = (model, allValues, value, none = false) => {
    const all = uniq(allValues);
    if (none) return all.length === 1 && all[0] === value ? { model: [], none: false } : { model: [value], none: false };
    const cur = model.length === 0 ? all.slice() : model.slice();
    const next = cur.includes(value) ? cur.filter(x => x !== value) : [...cur, value];
    if (next.length === 0) return { model: [], none: true };
    if (all.every(x => next.includes(x))) return { model: [], none: false };
    return { model: next, none: false };
};
export const toggleAll = (model, none = false) => (isAllChecked(model, none) ? { model: [], none: true } : { model: [], none: false });
// 下拉按鈕上的文字
export const labelOf = (model, none, allLabel, unit, labelFor) => {
    if (none) return '未選擇';
    if (model.length === 0) return allLabel;
    if (model.length === 1) return labelFor(model[0]);
    return `已選 ${model.length} ${unit || '項'}`;
};
