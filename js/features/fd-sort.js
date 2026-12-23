// FinDash 功能：清單拖曳排序（Vue 指令 v-fd-sort，用在設定頁的類別／項目／付款方式）
// 用法：容器 v-fd-sort="{ onMove: (from, slot) => …, axis: 'x'|'y' }"；每個子項要有 data-sort-idx（原順序），
// 整個子項都能抓（按鈕、輸入欄與展開內容除外）。Pointer Events：滑鼠、觸控、手寫筆共用；放開時才呼叫 onMove。
// stage4h 防誤觸（手勢與明細紀錄的拖曳〔card-drag.js〕一致）：
//   滑鼠：按住並移動超過 5px 才開始拖，輕點不動。
//   觸控／手寫筆：按住 450ms（震動回饋）才抓起，再移動超過 5px 才開始拖；長按前就移動 ＝ 在捲動，不算拖曳。
//   放開時指標在清單外、或回到原位 ＝ 取消；拖曳中按 Esc 取消；拖曳中畫面出現插入線。
import { slotFromPoint, insideList } from '../logic/sortlist.js';
import { movedBeyond, edgeScrollDelta } from '../logic/drag.js';

const states = new WeakMap();
const cls = { drag: 'fd-sort-drag', beforeX: 'fd-sort-bx', afterX: 'fd-sort-ax', beforeY: 'fd-sort-by', afterY: 'fd-sort-ay', armed: 'fd-sort-armed' };
const LONG_MS = 450, MOVE_PX = 5, SCROLL_PX = 10;
// 整個框都能拖；這些地方除外（付款方式的名稱列 .fd-acc-main 雖是按鈕，但可以拖）
const SKIP = 'button:not(.fd-acc-main), input, select, textarea, .fd-select, .fd-acc-body, .fd-tip';
const swallowClick = () => {   // 抓起或拖過之後放開，不要再觸發一次點擊（付款方式會誤展開）
    const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
    window.addEventListener('click', stop, true);
    setTimeout(() => window.removeEventListener('click', stop, true), 50);
};
const vibrate = (ms) => { if (typeof navigator !== 'undefined' && navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { /* 不支援震動就算了 */ } } };

// 拖曳中會捲動的那一層：最近的可捲動祖先（設定視窗本身），找不到就是整頁
const scrollerOf = (el) => {
    for (let p = el; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
        if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) return p;
    }
    return null;
};

const attach = (el) => {
    let g = null;   // 目前的手勢：{ id, chip, from, slot, phase: 'pending'|'armed'|'dragging', touchLike, sx, sy, timer }
    const kids = () => [].slice.call(el.children).filter(c => c.hasAttribute('data-sort-idx'));
    const clearMarks = () => kids().forEach(k => k.classList.remove(cls.beforeX, cls.afterX, cls.beforeY, cls.afterY));
    const mark = (slot, axis) => {
        clearMarks();
        if (slot === null) return;
        const list = kids(); if (!list.length) return;
        if (slot >= list.length) list[list.length - 1].classList.add(axis === 'y' ? cls.afterY : cls.afterX);
        else list[slot].classList.add(axis === 'y' ? cls.beforeY : cls.beforeX);
    };
    const unlisten = () => {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onCancel, true);
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('touchmove', onTouchMove, true);
        window.removeEventListener('contextmenu', onCtx, true);
    };
    const finish = (commit) => {
        if (!g) return;
        const d = g; g = null;
        cancelAnimationFrame(d.raf);
        if (d.phase !== 'pending') swallowClick();
        clearTimeout(d.timer); unlisten();
        d.chip.classList.remove(cls.drag, cls.armed);
        clearMarks();
        document.documentElement.classList.remove('fd-sorting');
        const cfg = el.__fdSort || {};
        // 只有真的拖過、放開時還在清單內、且位置有變，才通知
        if (commit && d.phase === 'dragging' && d.slot !== null && d.slot !== d.from && d.slot !== d.from + 1 && typeof cfg.onMove === 'function') cfg.onMove(d.from, d.slot);
    };
    const begin = () => {   // 開始真的拖
        g.phase = 'dragging';
        g.chip.classList.remove(cls.armed); g.chip.classList.add(cls.drag);
        document.documentElement.classList.add('fd-sorting');
        g.scroller = scrollerOf(el);
        g.raf = requestAnimationFrame(autoScroll);
    };
    const locate = () => {   // 依目前指標位置更新插入線
        const axis = (el.__fdSort || {}).axis || 'x';
        const rects = kids().map(k => k.getBoundingClientRect());
        g.slot = insideList(rects, g.x, g.y) ? slotFromPoint(rects, g.x, g.y, axis) : null;   // 在清單外＝沒有插入位置（放開就取消）
        mark(g.slot, axis);
    };
    const autoScroll = () => {   // 指標靠近上下緣、而且清單那一側還有看不到的部分時，自動捲動
        if (!g || g.phase !== 'dragging') return;
        const sc = g.scroller, box = sc ? sc.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
        const foot = sc && sc.querySelector('.fd-sticky-foot');
        const lo = Math.max(0, box.top), hi = Math.min(window.innerHeight, box.bottom, foot ? foot.getBoundingClientRect().top : Infinity);
        const dy = edgeScrollDelta(g.y, lo, hi), list = el.getBoundingClientRect();
        if ((dy < 0 && list.top < lo) || (dy > 0 && list.bottom > hi)) {
            if (sc) sc.scrollTop += dy; else window.scrollBy(0, dy);
            locate();
        }
        g.raf = requestAnimationFrame(autoScroll);
    };
    const arm = () => {     // 觸控長按到時間：抓起（還沒開始拖，要再移動一點才算）
        if (!g) return;
        g.timer = null; g.phase = 'armed';
        g.chip.classList.add(cls.armed);
        vibrate(15);
    };
    const onMove = (ev) => {
        if (!g || ev.pointerId !== g.id) return;
        const dx = ev.clientX - g.sx, dy = ev.clientY - g.sy;
        if (g.phase === 'pending') {
            if (g.touchLike) { if (movedBeyond(dx, dy, SCROLL_PX)) finish(false); return; }   // 長按前就移動＝在捲動
            if (!movedBeyond(dx, dy, MOVE_PX)) return;                                          // 滑鼠：移動門檻
            begin();
        } else if (g.phase === 'armed') {
            if (!movedBeyond(dx, dy, MOVE_PX)) return;
            begin();
        }
        g.x = ev.clientX; g.y = ev.clientY;
        locate();
        ev.preventDefault();
    };
    const onUp = (ev) => { if (g && ev.pointerId === g.id) finish(true); };
    const onCancel = (ev) => { if (g && ev.pointerId === g.id) finish(false); };
    const onKey = (ev) => { if (g && ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); } };   // 不要讓同一個 Esc 又去關視窗
    const onTouchMove = (ev) => { if (g && g.phase !== 'pending' && ev.cancelable) ev.preventDefault(); };               // 抓起後不要讓頁面跟著捲
    const onCtx = (ev) => { if (g && g.touchLike) ev.preventDefault(); };                                                 // 長按不要跳出系統選單
    const onDown = (ev) => {
        if (g) return;
        if (ev.button !== undefined && ev.button !== 0) return;
        const t = ev.target;
        if (!t.closest || t.closest(SKIP)) return;   // 改名、刪除、展開鈕與展開的設定內容不觸發拖曳
        const chip = kids().find(k => k.contains(t));
        if (!chip) return;
        const touchLike = ev.pointerType !== 'mouse';
        g = { id: ev.pointerId, chip, from: Number(chip.getAttribute('data-sort-idx')), slot: null, phase: 'pending', touchLike, sx: ev.clientX, sy: ev.clientY, x: ev.clientX, y: ev.clientY, timer: null, raf: 0, scroller: null };
        window.addEventListener('pointermove', onMove, true);
        window.addEventListener('pointerup', onUp, true);
        window.addEventListener('pointercancel', onCancel, true);
        window.addEventListener('keydown', onKey, true);
        if (touchLike) {
            window.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
            window.addEventListener('contextmenu', onCtx, true);
            g.timer = setTimeout(arm, LONG_MS);
        }
        if (!touchLike) ev.preventDefault();   // 滑鼠：避免選到文字
    };
    el.addEventListener('pointerdown', onDown);
    return { destroy() { finish(false); el.removeEventListener('pointerdown', onDown); } };
};

export const FdSort = {
    mounted(el, binding) { el.__fdSort = binding.value || {}; states.set(el, attach(el)); },
    updated(el, binding) { el.__fdSort = binding.value || {}; },
    unmounted(el) { const st = states.get(el); if (st) st.destroy(); states.delete(el); }
};
