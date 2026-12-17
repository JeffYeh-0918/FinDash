// FinDash 功能模組：隱藏金額（頂欄的眼睛）
// 狀態只記在這台裝置（localStorage findash.hideAmt）。只遮「金額」，百分比、股數、價格不遮。
// <fd-num mask> 在隱藏時顯示「$ ****」；圖表中心與提示框的金額也跟著遮。
const { ref } = Vue;
const KEY = 'findash.hideAmt';
export const MASK_TEXT = '****';
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } };

// 模組層級的單例：<fd-num> 元件與圖表模組都要讀同一個狀態
export const hideAmt = ref(read());

export const usePrivacy = () => {
    const toggleHideAmt = () => {
        hideAmt.value = !hideAmt.value;
        try { localStorage.setItem(KEY, hideAmt.value ? '1' : '0'); } catch (e) { /* 無痕模式：只在本次有效 */ }
    };
    return { hideAmt, toggleHideAmt };
};
