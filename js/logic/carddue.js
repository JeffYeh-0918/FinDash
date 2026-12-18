// 信用卡「繳款截止日」純邏輯（V27.7.7，9-9）：不碰畫面、不碰網路，可直接用 Node 測試。
//   · 倒數：nextDue（29～31 日遇短月取月底，與「結帳日」的規則一致）
//   · 逐期：periodDue（每一期帳單各自的截止日與已繳／未繳狀態）
//   · 行事曆：googleCalendarUrl（Google 日曆新增活動連結，每月重複；不寫金額）
const pad = (n) => String(n).padStart(2, '0');
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const lastDayOf = (y, m) => new Date(y, m + 1, 0).getDate();
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const ymdText = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ymdCompact = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
const dueDateOf = (y, m, day) => new Date(y, m, Math.min(day, lastDayOf(y, m)));   // 月份溢位（m=12）由 Date 自動進位

// 欄位值 → 1～31 的整數；空白、非數字、0 以下＝null（不提醒）
export const normDueDay = (v) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n >= 1 ? Math.min(31, n) : null;
};

// 下一次繳款截止日（今天本身也算）；沒設定回 null
export const nextDue = (dueDay, today) => {
    const day = normDueDay(dueDay);
    if (!day) return null;
    const t = startOfDay(today);
    let d = dueDateOf(t.getFullYear(), t.getMonth(), day);
    if (d < t) d = dueDateOf(t.getFullYear(), t.getMonth() + 1, day);
    const days = Math.round((d - t) / 86400000);
    return {
        date: ymdText(d), days,
        md: `${d.getMonth() + 1}/${d.getDate()}`, weekday: WEEKDAYS[d.getDay()],
        label: days === 0 ? '今天截止' : days === 1 ? '明天截止' : `還有 ${days} 天`,
        tone: days === 0 ? 'today' : days <= 3 ? 'soon' : 'normal'
    };
};

// 每一期帳單各自的繳款截止日＝「該期結帳日之後的第一個繳款日」（結帳 21 日、截止 5 日：10/22～11/21 這期 → 12/5；11/22～12/21 這期 → 1/5）
// 已繳款依該期支出的「付款日」欄位判斷：全部填了才算已繳；只填一部分＝部分已繳
export const periodDue = ({ dueDay, end, today, rows = [] }) => {
    const day = normDueDay(dueDay);
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(end || '')) return null;
    const [y, m, d] = end.split('-').map(Number);
    const endD = new Date(y, m - 1, d);
    let due = dueDateOf(y, m - 1, day);
    if (due <= endD) due = dueDateOf(y, m, day);
    const t = startOfDay(today);
    const days = Math.round((due - t) / 86400000);
    const out = { date: ymdText(due), md: `${due.getMonth() + 1}/${due.getDate()}`, weekday: WEEKDAYS[due.getDay()], days, state: 'open', head: '預計繳款截止', status: '', tone: 'normal' };
    if (endD >= t) return out;                                   // 本期還沒出帳：只顯示預計日期
    out.head = '繳款截止';
    const n = rows.length, paid = rows.filter((r) => r.paymentDate).length;
    if (n === 0) { out.state = 'none'; return out; }
    if (paid === n) return { ...out, state: 'paid', status: '已繳款', tone: 'paid' };
    if (paid > 0) return { ...out, state: 'partial', status: `部分已繳 ${paid}/${n}`, tone: 'soon' };
    if (days < 0) return { ...out, state: 'late', status: '已過截止日・付款日未填', tone: 'soon' };
    return { ...out, state: 'unpaid', status: days === 0 ? '今天截止' : days === 1 ? '明天截止' : `還有 ${days} 天`, tone: days === 0 ? 'today' : days <= 3 ? 'soon' : 'normal' };
};

// ---------- 行事曆（Google 日曆連結）----------
// 1～28 日：每月同一天；29～31 日：每月最後一天（每月重複規則無法表達「短月取月底」，使用者已同意這樣處理）
export const icsUsesMonthEnd = (dueDay) => { const d = normDueDay(dueDay); return !!d && d >= 29; };

// 行事曆第一個日期：1～28 日＝下一次截止日；29～31 日＝下一個月底（今天本身算）
export const icsFirstDate = (dueDay, today) => {
    const day = normDueDay(dueDay);
    if (!day) return null;
    if (day < 29) return nextDue(day, today).date;
    const t = startOfDay(today);
    let d = new Date(t.getFullYear(), t.getMonth(), lastDayOf(t.getFullYear(), t.getMonth()));
    if (d < t) d = new Date(t.getFullYear(), t.getMonth() + 1, lastDayOf(t.getFullYear(), t.getMonth() + 1));
    return ymdText(d);
};

// Google 日曆「新增活動」連結（不用下載檔案）：帶入標題、第一個日期、每月重複；網址無法設定提醒，會用 Google 日曆預設的通知
export const googleCalendarUrl = ({ name, dueDay, now = new Date() }) => {
    const day = normDueDay(dueDay);
    if (!day) return '';
    const [fy, fm, fd] = icsFirstDate(day, now).split('-').map(Number);
    const c = (d) => ymdCompact(d);
    const desc = (icsUsesMonthEnd(day) ? '每月最後一天截止。' : `每月 ${day} 日截止。`) + '遇假日請以帳單為準。';
    const q = {
        action: 'TEMPLATE', text: `${name} 繳款截止`,
        dates: `${c(new Date(fy, fm - 1, fd))}/${c(new Date(fy, fm - 1, fd + 1))}`,
        details: desc, recur: icsUsesMonthEnd(day) ? 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1' : `RRULE:FREQ=MONTHLY;BYMONTHDAY=${day}`
    };
    return 'https://calendar.google.com/calendar/render?' + Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
};
