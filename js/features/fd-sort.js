// FinDash 功能：清單拖曳排序（Vue 指令 v-fd-sort，用在設定頁的類別／項目／付款方式）
// 用法：容器 v-fd-sort="{ onMove: (from, slot) => …, axis: 'x'|'y' }"；每個子項要有 data-sort-idx（原順序），
// 抓取把手是子項裡 class 為 fd-grip 的元素。Pointer Events：滑鼠、觸控、手寫筆共用；放開時才呼叫 onMove。
import { slotFromPoint } from '../logic/sortlist.js';

const states = new WeakMap();
const cls = { drag: 'fd-sort-drag', beforeX: 'fd-sort-bx', afterX: 'fd-sort-ax', beforeY: 'fd-sort-by', afterY: 'fd-sort-ay' };

const attach = (el) => {
    let drag = null;
    const kids = () => [].slice.call(el.children).filter(c => c.hasAttribute('data-sort-idx'));
    const clearMarks = () => kids().forEach(k => k.classList.remove(cls.beforeX, cls.afterX, cls.beforeY, cls.afterY));
    const mark = (slot, axis) => {
        clearMarks();
        const list = kids(); if (!list.length) return;
        if (slot >= list.length) list[list.length - 1].classList.add(axis === 'y' ? cls.afterY : cls.afterX);
        else list[slot].classList.add(axis === 'y' ? cls.beforeY : cls.beforeX);
    };
    const finish = (commit) => {
        if (!drag) return;
        const d = drag; drag = null;
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onCancel, true);
        d.chip.classList.remove(cls.drag);
        clearMarks();
        document.documentElement.classList.remove('fd-sorting');
        const cfg = el.__fdSort || {};
        if (commit && d.slot !== null && d.slot !== d.from && d.slot !== d.from + 1 && typeof cfg.onMove === 'function') cfg.onMove(d.from, d.slot);   // 放回原位不通知
    };
    const onMove = (ev) => {
        if (!drag || ev.pointerId !== drag.id) return;
        const cfg = el.__fdSort || {}, axis = cfg.axis || 'x';
        drag.slot = slotFromPoint(kids().map(k => k.getBoundingClientRect()), ev.clientX, ev.clientY, axis);
        mark(drag.slot, axis);
        ev.preventDefault();
    };
    const onUp = (ev) => { if (drag && ev.pointerId === drag.id) finish(true); };
    const onCancel = (ev) => { if (drag && ev.pointerId === drag.id) finish(false); };
    const onDown = (ev) => {
        if (ev.button !== undefined && ev.button !== 0) return;
        const grip = ev.target.closest && ev.target.closest('.fd-grip');
        if (!grip || !el.contains(grip)) return;
        const chip = kids().find(k => k.contains(grip));
        if (!chip) return;
        drag = { id: ev.pointerId, chip, from: Number(chip.getAttribute('data-sort-idx')), slot: null };
        chip.classList.add(cls.drag);
        document.documentElement.classList.add('fd-sorting');
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onCancel, true);
        ev.preventDefault();
    };
    el.addEventListener('pointerdown', onDown);
    return { destroy() { finish(false); el.removeEventListener('pointerdown', onDown); } };
};

export const FdSort = {
    mounted(el, binding) { el.__fdSort = binding.value || {}; states.set(el, attach(el)); },
    updated(el, binding) { el.__fdSort = binding.value || {}; },
    unmounted(el) { const st = states.get(el); if (st) st.destroy(); states.delete(el); }
};
