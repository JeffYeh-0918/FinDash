// 新版雲端（Supabase）連線設定。這兩個值「設計上可以公開」（權限由資料庫的 RLS 把關），但：
//   ⚠ 絕對不要貼 service_role／secret 金鑰。
// 沒有填這兩個值時，App 會顯示「尚未設定連線」。
// 若直接填在這裡（所有裝置自動套用），改完要把 index.html 內 supabase-config.js 的 ?v= 數字加 1，否則瀏覽器可能沿用舊檔。
export const SUPABASE_URL = 'https://trxsrquyxegtdgzmwcbb.supabase.co';        // 例如 https://abcdefgh.supabase.co
export const SUPABASE_ANON_KEY = 'sb_publishable_-XVs1y3m0eGjLgggVF38rA_LdDISekt';   // anon / publishable key
