// 推播金鑰（公鑰）：用 tools/vapid-keygen.html 產生的「公鑰」貼在這裡（公鑰可以公開；私鑰只放 Supabase 的 Secrets，絕不要放在這個檔案）。
// 沒填時，設定裡的繳款提醒推播開關無法開啟。改完要把 index.html 內 push-config.js 的 ?v= 數字加 1。
export const VAPID_PUBLIC_KEY = 'BDCgLSz4fNpD58dLfsEdBYACSvvbLHn3cf8NDql9RvrrkjfD5ePzZRfD4lzVS9ENjPUvytKyusxU9bk6ihl-bas';
