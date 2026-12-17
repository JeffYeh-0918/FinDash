// FinDash：自製下拉選單（v-fd-select）
// 只在「滑鼠環境」啟用，讓原生 <select> 也有主題外觀＋展開動畫；手機等觸控裝置保留原生選擇器（轉輪／全螢幕清單比較好用）。
// 用法：在原生 <select …> 最後面加上 v-fd-select（放在 v-model 後面）。原生 <select> 仍負責資料綁定（v-model／@change），
// 這裡只負責「外觀」：隱藏原生 select、在旁邊放一顆按鈕，點開後在 <body> 上顯示選項清單（不會被彈窗的捲動區裁掉）。

const isFinePointer = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

// 鍵盤移動：回傳新的選取位置（跳過 disabled 的選項）。純函式，方便測試
export const nextIndex = (current, key, disabledFlags) => {
    const n = disabledFlags.length; if (!n) return -1;
    const ok = (i) => i >= 0 && i < n && !disabledFlags[i];
    if (key === 'Home') { for (let i = 0; i < n; i++) if (ok(i)) return i; return -1; }
    if (key === 'End') { for (let i = n - 1; i >= 0; i--) if (ok(i)) return i; return -1; }
    const step = key === 'ArrowUp' ? -1 : 1;
    let i = current;
    for (let k = 0; k < n; k++) { i = (i + step + n) % n; if (ok(i)) return i; }
    return current;
};

const CHEVRON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="fd-sel-chev" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const states = new WeakMap();
let openState = null;            // 同一時間只開一個清單

const build = (el) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fd-sel-btn ' + el.className;        // 沿用原本的 Tailwind 外觀（底色、邊線、圓角、內距、寬度）
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<span class="fd-sel-label"></span>' + CHEVRON;
    el.insertAdjacentElement('afterend', btn);
    el.style.display = 'none';

    let pop = null, items = [], active = -1, closeTimer = 0;
    const labelEl = btn.querySelector('.fd-sel-label');
    const opts = () => [].slice.call(el.options);
    const sync = () => {
        const o = el.options[el.selectedIndex];
        labelEl.textContent = o ? o.text : '';
        btn.disabled = !!el.disabled;
        if (pop) fill();
    };
    const fill = () => {
        pop.innerHTML = ''; items = [];
        opts().forEach((o, i) => {
            const d = document.createElement('div');
            d.className = 'fd-sel-opt' + (i === el.selectedIndex ? ' is-on' : '') + (o.disabled ? ' is-disabled' : '');
            d.setAttribute('role', 'option'); d.setAttribute('aria-selected', i === el.selectedIndex ? 'true' : 'false');
            d.textContent = o.text;
            d.addEventListener('mousedown', (e) => e.preventDefault());       // 不讓按鈕失去焦點
            d.addEventListener('click', () => { if (!o.disabled) choose(i); });
            d.addEventListener('mousemove', () => setActive(i, false));
            pop.appendChild(d); items.push(d);
        });
    };
    const setActive = (i, scroll = true) => {
        if (active === i) return;
        if (items[active]) items[active].classList.remove('is-active');
        active = i;
        if (items[i]) { items[i].classList.add('is-active'); if (scroll) items[i].scrollIntoView({ block: 'nearest' }); }
    };
    const place = () => {
        const r = btn.getBoundingClientRect(), vh = window.innerHeight;
        pop.style.minWidth = r.width + 'px'; pop.style.left = r.left + 'px';
        const h = Math.min(pop.scrollHeight, 256), below = vh - r.bottom - 8, above = r.top - 8;
        const up = below < h && above > below;
        pop.classList.toggle('is-up', up);
        pop.style.maxHeight = Math.max(120, Math.min(256, up ? above : below)) + 'px';
        if (up) { pop.style.top = 'auto'; pop.style.bottom = (vh - r.top + 4) + 'px'; } else { pop.style.bottom = 'auto'; pop.style.top = (r.bottom + 4) + 'px'; }
    };
    const onDocDown = (e) => { if (pop && !pop.contains(e.target) && !btn.contains(e.target)) close(); };
    const onKey = (e) => {
        if (!pop) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); btn.focus(); return; }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) { e.preventDefault(); e.stopPropagation(); setActive(nextIndex(active, e.key, opts().map(o => o.disabled)), true); return; }
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (active >= 0) choose(active); }
        if (e.key === 'Tab') close();
    };
    const onScroll = (e) => { if (pop && !pop.contains(e.target)) close(); };
    const open = () => {
        if (btn.disabled) return;
        if (openState && openState !== close) openState();
        clearTimeout(closeTimer);
        if (pop) pop.remove();
        pop = document.createElement('div');
        pop.className = 'fd-sel-pop glass-modal rounded-xl border border-slate-700 shadow-2xl';
        pop.setAttribute('role', 'listbox');
        document.body.appendChild(pop);
        fill(); place();
        void pop.offsetWidth;                                   // 先以收合狀態繪製，下一步才展開，transition 才會跑
        pop.classList.add('is-open');
        pop.addEventListener('transitionend', (ev) => { if (ev.propertyName === 'clip-path' && pop && ev.target === pop && pop.classList.contains('is-open')) pop.classList.add('is-settled'); });
        btn.setAttribute('aria-expanded', 'true');
        setActive(el.selectedIndex >= 0 ? el.selectedIndex : 0);
        document.addEventListener('mousedown', onDocDown, true);
        document.addEventListener('keydown', onKey, true);
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', close);
        openState = close;
    };
    function close() {
        if (!pop) return;
        const p = pop; pop = null; items = []; active = -1;
        if (p.classList.contains('is-settled')) { p.classList.remove('is-settled'); void p.offsetWidth; }   // 先回到可動畫的 clip-path，再收合
        p.classList.remove('is-open');
        btn.setAttribute('aria-expanded', 'false');
        document.removeEventListener('mousedown', onDocDown, true);
        document.removeEventListener('keydown', onKey, true);
        window.removeEventListener('scroll', onScroll, true);
        window.removeEventListener('resize', close);
        if (openState === close) openState = null;
        closeTimer = setTimeout(() => p.remove(), 260);        // 等收合動畫跑完再移除
    }
    const choose = (i) => {
        if (el.selectedIndex !== i) {
            el.selectedIndex = i;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));   // v-model／@change 都聽 change
        }
        sync(); close(); btn.focus();
    };
    btn.addEventListener('click', () => (pop ? close() : open()));
    btn.addEventListener('keydown', (e) => {
        if (!pop && ['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); open(); }
    });
    const destroy = () => { close(); clearTimeout(closeTimer); btn.remove(); el.style.display = ''; states.delete(el); };
    sync();
    return { sync, destroy };
};

export const FdSelect = {
    mounted(el) { if (isFinePointer()) states.set(el, build(el)); },
    // v-model 的 select 指令可能在我們之後才設定選取值，所以同步兩次（立即＋下一個微任務）
    updated(el) { const st = states.get(el); if (st) { st.sync(); Promise.resolve().then(st.sync); } },
    unmounted(el) { const st = states.get(el); if (st) st.destroy(); },
};
