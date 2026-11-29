// FinDash 功能模組：外觀主題（日／夜開關）
// 真正套用主題的是 js/theme-boot.js（在 <head> 同步執行，避免閃爍）；這裡只提供畫面用的狀態與切換。
// 第一次開啟＝跟隨系統；使用者按過開關後就固定成他選的那個（亮色或深色）。
// 點開關＝切換（點哪裡都一樣，整列文字也可以點）。滑塊先動，等它跑到一半（約 220ms）整頁才換色，
// 避免「滑塊動畫」與「整頁重算顏色」搶同一個畫面更新時間而卡頓。
const { ref, computed, onMounted, nextTick } = Vue;
export const THEME_APPLY_DELAY = 220;

export const useTheme = (ctx) => {
    const boot = (typeof window !== 'undefined' && window.FdTheme) || null;
    const initial = boot ? boot.resolve(boot.read()) : 'dark';
    const themeResolved = ref(initial);      // 整頁目前的主題（畫面上所有依主題變色的東西都看它）
    const themeKnob = ref(initial);          // 開關滑塊的位置（點擊當下就變）
    const themeIsDark = computed(() => themeResolved.value === 'dark');
    let timer = 0;

    const setTheme = (mode) => {
        if (mode !== 'light' && mode !== 'dark') return;
        themeKnob.value = mode;
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (mode === themeResolved.value) return;
            const root = typeof document !== 'undefined' ? document.documentElement : null;
            if (root) root.classList.add('fd-theme-swap');       // 換色瞬間暫停全頁過渡（開關自己不受影響）
            themeResolved.value = mode;
            if (boot) boot.set(mode);
            if (root) setTimeout(() => root.classList.remove('fd-theme-swap'), 60);
        }, THEME_APPLY_DELAY);
    };
    const toggleTheme = () => setTheme(themeKnob.value === 'dark' ? 'light' : 'dark');
    const onThemeClick = () => toggleTheme();

    // 系統主題改變（尚未手動選過）或在別處切換時，同步畫面與圖表
    const onTheme = (ev) => {
        const t = (ev && ev.detail) || themeResolved.value;
        themeResolved.value = t; themeKnob.value = t;
        // 圖表等開關動畫跑完再重畫（重畫比較吃資源，同時進行會讓滑塊卡頓）
        setTimeout(() => nextTick(() => { if (ctx.renderCharts) ctx.renderCharts(); }), 380);
    };
    onMounted(() => { if (typeof window !== 'undefined') window.addEventListener('fd-theme', onTheme); });

    return { themeResolved, themeKnob, themeIsDark, toggleTheme, onThemeClick };
};
