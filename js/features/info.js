// FinDash 功能模組：ⓘ 說明（V27.6c）
// 用法：<fd-info label="標題"><span class="fd-tip-line">說明文字…</span></fd-info>
//  - 電腦版：貼著按鈕的小浮窗（空間不夠會改開在上方、左右會夾在視窗內）；手機（< 640px）：底部面板＋半透明背景
//  - 同一時間只開一個；按 Esc、點外面、點 ✕ 都能關；電腦版捲動時浮窗跟著按鈕走，按鈕捲出畫面或視窗寬度改變才關
//  - 內容只能放 span（不可放 p／div：這個元件常被放在 <p> 裡，瀏覽器解析 in-DOM 範本時會把 <p> 提早截斷）
const { ref, computed, watch, nextTick, onBeforeUnmount } = Vue;

const openId = ref(0);   // 目前打開的是哪一個（0＝都沒開）
let seq = 0;

export const FdInfo = {
    props: { label: { type: String, default: '說明' }, list: { type: Boolean, default: false } },
    setup(props) {
        const id = ++seq;
        const btn = ref(null), panel = ref(null);
        const isSheet = ref(false), pos = ref({});
        const open = computed(() => openId.value === id);

        const close = (restoreFocus = true) => {
            if (openId.value !== id) return;
            openId.value = 0;
            if (restoreFocus && btn.value) btn.value.focus({ preventScroll: true });
        };
        const toggle = () => { if (open.value) close(); else openId.value = id; };

        // 算電腦版浮窗的位置；out＝按鈕已經捲出視窗外（此時才關閉）
        const calc = () => {
            const r = btn.value.getBoundingClientRect();
            const w = Math.min(352, window.innerWidth - 24);
            const left = Math.max(12, Math.min(r.left, window.innerWidth - 12 - w));
            const h = panel.value ? panel.value.offsetHeight : 0;
            let top = r.bottom + 8;
            if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - 8 - h);   // 下方放不下就開在按鈕上方
            return { out: r.bottom < 0 || r.top > window.innerHeight, style: { left: left + 'px', top: top + 'px', width: w + 'px' } };
        };
        const place = async () => {
            isSheet.value = window.innerWidth < 640;
            if (isSheet.value) { pos.value = {}; return; }
            pos.value = { visibility: 'hidden', left: '0px', top: '0px', width: Math.min(352, window.innerWidth - 24) + 'px' };   // 先藏起來量高度
            await nextTick();
            pos.value = calc().style;
        };

        const onKey = (e) => {
            if (e.key === 'Escape') { e.stopPropagation(); close(); return; }   // capture 階段處理並擋下，避免連底下的視窗一起關
            if (e.key === 'Tab' && panel.value) {   // 焦點只在「浮窗本體」與「關閉」之間輪流，不會跑到底下的頁面或視窗
                e.preventDefault(); e.stopPropagation();
                const x = panel.value.querySelector('.fd-tip-x');
                if (document.activeElement === x) panel.value.focus({ preventScroll: true }); else if (x) x.focus({ preventScroll: true });
            }
        };
        let startW = 0;
        const onResize = () => { if (window.innerWidth !== startW) close(false); };
        let raf = 0;   // 捲動時浮窗跟著按鈕走（不關閉）；只有按鈕捲出畫面才關
        const onScroll = (e) => {
            if (isSheet.value || raf || (panel.value && panel.value.contains(e.target))) return;
            raf = requestAnimationFrame(() => {
                raf = 0;
                if (!open.value || !btn.value) return;
                const c = calc();
                if (c.out) close(false); else pos.value = c.style;
            });
        };
        const listen = (on) => {
            const f = on ? 'addEventListener' : 'removeEventListener';
            window[f]('keydown', onKey, true); window[f]('resize', onResize); window[f]('scroll', onScroll, true);
        };
        watch(open, async (v) => {
            if (!v) { listen(false); return; }
            startW = window.innerWidth;
            pos.value = { visibility: 'hidden' };   // 量好位置之前先藏起來，避免閃一下
            listen(true);
            await nextTick();
            await place();
            if (panel.value) panel.value.focus({ preventScroll: true });
        });
        onBeforeUnmount(() => { listen(false); if (openId.value === id) openId.value = 0; });

        return { btn, panel, open, isSheet, pos, toggle, close };
    },
    template: `<span class="fd-tip"><button ref="btn" type="button" class="fd-tip-btn" :aria-label="'說明：' + label" aria-haspopup="dialog" :aria-expanded="open ? 'true' : 'false'" @click.stop="toggle">i</button><Teleport to="body"><div v-if="open" class="fd-tip-layer"><div class="fd-tip-back" :class="{ 'fd-tip-dim': isSheet }" @click="close()"></div><div ref="panel" class="fd-tip-pop" :class="{ 'fd-tip-sheet': isSheet, 'fd-tip-bulleted': list }" role="dialog" :aria-label="label" tabindex="-1" :style="pos"><div class="fd-tip-head"><b>{{ label }}</b><button type="button" class="fd-tip-x" aria-label="關閉說明" @click="close()">✕</button></div><div class="fd-tip-body"><slot></slot></div></div></div></Teleport></span>`
};
