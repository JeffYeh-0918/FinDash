# FinDash

單頁 Vue 應用（GitHub Pages）＋ Google Apps Script 後端。不需要打包，瀏覽器直接載入 ES modules。

## 目錄

| 路徑 | 內容 |
|---|---|
| `index.html` | 畫面範本＋主程式；**頂端的 import map 是各模組的版本對照表** |
| `css/app.css` | 手寫樣式 |
| `css/tailwind.css` | Tailwind 預先編譯結果（**要先 build 並提交**） |
| `js/logic/*.js` | 純邏輯模組（不碰畫面，可直接測試）：`ledger`／`roles`／`datacheck`（業務規則與資料檢查）、`importer`、`hero`（主角區與 ETF 含息切換）、`guide`（新手導覽與聚光燈）、`sortlist`／`drag`／`reorder`／`order`（排序與拖曳）等 |
| `js/data/api.js` | **唯一與後端溝通的介面**（Apps Script、FinMind）；之後換資料庫只重寫它與 `convert.js` |
| `js/data/convert.js` | 本機資料 ↔ 雲端資料的轉換（日期統一、股票代碼清理、上傳格式） |
| `js/data/sync.js` | 同步引擎（版本號、未同步旗標、延遲上傳、衝突／縮水／雲端為空的保護），不含畫面 |
| `js/features/*.js` | 功能模組：從主程式搬出的 JS 邏輯，一個檔案管一塊功能（見下） |
| `tests/` | 自動測試 |
| `tools/` | 開發用檢查工具（`check` 用的三支，以及拆檔時用的比對工具） |

## 功能模組（js/features/）

`index.html` 的主程式（`setup()`）現在只負責「依序建立各功能模組」，每個功能的程式碼都在自己的檔案裡：

| 檔案 | 管什麼 |
|---|---|
| `state.js` | 核心資料與共用狀態：收支、股票、設定、篩選條件、彈窗開關、表單 |
| `options.js` | 類別／項目／付款方式的選項清單與增刪改名、拖曳排序寫回 |
| `ui.js` | 提示條、確認／輸入視窗、復原（10 秒） |
| `sync-ui.js` | 雲端同步接線：狀態徽章、API 設定、初始化、暫停上傳（設定視窗開著時） |
| `modals.js` | 彈窗規則：Esc、點背景、焦點管理、未儲存內容詢問；**設定視窗「完成才生效」的快照／還原** |
| `charts.js` | 所有圖表（Chart.js），含持股配置甜甜圈與圓心（跟著 ETF 含息／不含息切換） |
| `import-export.js` | Excel 匯入／匯出、匯入預覽（「匯入前請確認」選項、一併新增缺少的類別與項目） |
| `settings-ui.js` | 設定視窗：類別與項目（精簡列表、屬性、顏色、系統用途）、付款與帳單、初始化、**新手導覽與聚光燈** |
| `expenses.js` | 日常收支：篩選、分頁、勾選合計、新增／編輯／刪除、批次操作 |
| `stocks.js` | 股票：持股與損益、報價、篩選、交易新增／編輯／刪除、與收支連動、ETF 含息／不含息 toggle、手機持股卡摺疊 |
| `ledger-view.js` | 月收支表、頁面上方卡片、信用卡待結算、圖表資料 |
| `mobile-cards.js` | 手機與平板（< 1024px）的卡片：依日期分組、類別圖示、選取、月收支比例條、篩選抽屜 |
| `card-drag.js` | 明細拖曳排序（Pointer Events）：長按選取（觸控；縮小視窗時滑鼠也可）、浮動卡片堆、插入指示線、邊緣自動捲動、Esc 取消 |
| `fd-sort.js` | 設定頁清單的拖曳排序（`v-fd-sort`）：與 `card-drag.js` 同一套手勢，防誤觸 |
| `fd-select.js` | 自製下拉（`v-fd-select`）：只在滑鼠環境啟用，觸控保留原生選擇器 |
| `info.js` | ⓘ 說明元件 `fd-info`（電腦浮窗、手機底部面板） |
| `nav.js`、`motion.js` | 換頁與導覽動畫；切換開關的果凍動畫與按下預覽、數字滾動 `fd-num` |
| `theme.js`、`privacy.js` | 亮／深主題；隱藏金額 |

**找功能**：想改哪個畫面的行為，就開對應的檔案；畫面本身（HTML）仍在 `index.html`。

**運作方式**：每個檔案是一個函式 `useXxx(ctx)`。`ctx` 是共用環境，裡面有「前面已建立的模組」提供的成員。
- 函式開頭 `const { … } = ctx;`：取用前面模組的成員。
- 函式開頭「取用較晚建立的模組成員」那一段：兩個模組互相呼叫時，用到的當下才去 `ctx` 找。
- 最後 `return { … }`：提供給別人（其他模組或範本）的成員。

**範本（HTML）用到新名稱時**：把名稱加進 `index.html` 裡的 `TEMPLATE_MEMBERS`，並確認它在某個模組的 `return` 裡。
**模組要用到別的模組的東西時**：加進該檔開頭的 `const { … } = ctx;`（或轉接區）。
漏接任何一項，`npm run verify` 都會告訴你。

## 第一次設定（VS Code 終端機）

```
npm install
npm run build:css      # 產生 css/tailwind.css
npm test               # 跑單元測試
npm run verify         # 一次跑：單元測試＋變數宣告檢查＋介面契約檢查＋煙霧測試
```

## 本機預覽

本機不能直接雙擊 index.html（瀏覽器不允許從 file:// 載入 ES modules）。
在 VS Code 安裝擴充功能 **Live Server**，對 `index.html` 按右鍵 → Open with Live Server。

## 日常流程

- 改了畫面或任何 `index.html` 內的 Tailwind class → `npm run build:css`（或開著 `npm run watch:css`）→ 一起提交 `css/tailwind.css`。
- 改了某個 `js/logic/xxx.js`、`js/features/xxx.js` → 到 `index.html` 的 import map 把該檔案的 `?v=` 數字加 1。
- 改了 `css/app.css` 或重新編譯 Tailwind → 把 `<link>` 後面的 `?v=` 加 1。
- 提交前 `npm run verify`。


## 版本沿革摘要

每個版本的「優化項目 → 方法」。完整細節（含檔案、函式、class 名稱）在專案交接文件的「七之二、版本沿革」。

| 版本 | 優化項目 | 方法 |
|---|---|---|
| V22／V23 | 清單依日期排序；新增、批次複製、匯入、改日期、股票連動收支排在當天最上面；拖曳放開時游標所在列決定放進哪一天；提示字改「長按選取、拖曳移動」；`Code.gs` 的 `force` 只略過筆數縮水確認、先組好資料再備份清除寫入 | `js/logic/order.js`；拖曳放開位置規則；**`Code.gs` 需在 Apps Script 重新部署**；`css/tailwind.css` 需 `npm run build:css` |
| V24～V26 | 手機／平板卡片、拖曳統一 Pointer Events、單筆刪除可復原、左滑刪除、載入骨架等 | `card-drag.js`、`swipe.js`、`mobile-cards.js` |
| V27～V27.5 | **亮／深主題**（亮色「拿鐵奶茶」、單一強調色陶土橘）；果凍切換與下拉動畫；圖表建立一次再 update；持股配置甜甜圈；隱藏金額 | `theme-map.css`／`theme-boot.js`；`motion.js`、`fd-select.js`；`chart-upsert.js`、`alloc.js`；`privacy.js` |
| V27.6 | 頂部主角區＋KPI 列＋近 6 個月結餘趨勢；ⓘ 說明元件；記收支欄位對齊 | `js/logic/hero.js`、`info.js` |
| V27.7 階段一～三 | 系統用途綁定（股票連動）；資料檢查（對不上的紀錄一次改完）；儲蓄投資／代墊屬性與勾選合計；Excel 式篩選與手機篩選抽屜；中性預設與初始化；拖曳排序；記收支排除股票買賣項目 | `roles.js`、`datacheck.js`、`multiselect.js`、`sortlist.js`、`fd-sort.js` |
| V27.7 階段四 4a～4g | 新手導覽（五關路徑圖）；間距統一第一輪；ETF 篩選抽屜；KPI 卡片間距 | `guide.js`、`settings-ui.js`；`.fd-panel`、`--sp-*` 刻度 |
| V27.7 stage4h（含 plus2～plus6） | 記收支／記股票表單一頁看完；**新手導覽重做**（先顯示原頁面→聚光燈引導點入口→略過後引導匯入，框框固定、清單轉盤式捲動）；增刪選項拖曳防誤觸；**設定視窗「完成才生效」**（快照還原、暫停上傳）；類別與項目、付款與帳單改精簡列表（accordion）；匯入預覽按鈕不變形；暖色模式配色統一；切換開關按下預覽；縮小視窗滑鼠長按選取 | `guide.js`、`settings-ui.js`（聚光燈）、`fd-sort.js`、`modals.js` 快照、`sync.js` 的 `hold`、`.fd-acc*`、`MultiSelect` 的 `tone`、`motion.js` 的 `is-pressing` |
| V27.7 階段五 5a（含 plus1～plus5） | **ETF 持股報酬率「不含息｜含息」toggle**（損益、報酬率、圓心一起切換）；ETF 頂部不重複；手機持股卡摺疊；匯入時一併新增缺少的類別、項目與對照；匯入選項獨立成「匯入前請確認」區塊；plus5：手機持股卡損益百分比一律換行並縮小字體 | `hero.js` 的 `etfView`、`stocks.js`、`importer.js` 的 `importAdditions`、`.fd-hold*`、`.fd-impopt` |
| V27.7.5（階段五 5b） | **按鈕分級**：主要 `fd-btn-primary`（`is-stock` 藍、`is-danger` 紅）／次要 `fd-btn-secondary`（`is-danger`）／文字 `fd-btn-ghost`（`is-accent`、`is-danger`、`is-link`）；取消＝文字級（確認對話框除外＝次要）；批次刪除＝次要紅色變體；抽屜「重設篩選器」維持文字；維持原高度（不加 44px）；批次列／手機選取列＝淡底＋色框（綠／靛／琥珀，暖色＝主題色）；信用卡頁用天空藍；設定視窗「＋新增」類別與付款＝綠、項目＝靛、「對照」＝天空藍；初始化的「先匯出 Excel 備份」＝淡底＋框＋主題色；匯入勾選改名「新類別與項目加入對照表」並說明「不論勾選與否，紀錄裡的類別、項目、付款方式都會出現在選單」；品牌開場動畫（FinDash 標誌＋進度條）改成每次開啟系統都播，不再只有新使用者（系統設為減少動態效果時不播）；新增 MutationObserver 保底，新插入的 lucide 圖示一律補建（修匯入說明視窗圖示不出現） | `css/app.css` 檔尾 5b 區塊、`index.html`（約 60 顆）、`tests/buttons.test.js` |
| V27.7.6（階段九 9-6 PWA） | **可安裝、離線可開啟、離線可記帳**：`manifest.webmanifest`＋`icons/`＋`sw.js`；Service Worker 只做快取（同網站網路優先、斷網用快取；CDN 檔案快取優先；GAS／報價 API 不攔截），**不推播、不背景同步、不定時喚醒**；安裝時從 `index.html` 自動找出所有檔案預先快取；新版不自動換，畫面提示「有新版本可用 → 立即更新」；離線記帳＝沿用本機優先＋未同步標記，離線時不發網路請求、徽章顯示「離線・已存本機」，連線後 `online` 事件先上傳再拉取；彈窗背景鎖（inert）的自我修復由每 400 毫秒輪詢改成事件觸發（省電）；瀏覽器分頁圖示隨主題換色（深色綠、暖色橘，只換 href；安裝後的主畫面圖示固定） | `sw.js`、`manifest.webmanifest`、`icons/`、`js/theme-boot.js`、`js/data/sync.js`（`isOnline`）、`js/features/sync-ui.js`、`js/features/modals.js`、`tests/pwa.test.js` |
| V27.7.7（Supabase 系列） | 9-9 信用卡繳款截止日；新版雲端（Supabase＋Google 登入）逐筆同步、`sort_order`、設定與選單順序同步；**7c-3 登入閘門**：開場 → 登入 → 換帳號偵測 → 首次同步（上傳／三選項並排表格）→ 導覽（完成旗標跟著帳號）；登出清除這台資料；已同步裝置快速放行、離線可用；**7c-4 記錄 ID**：新記錄 ID＝`毫秒時間戳-裝置標籤`（文字），沒有 ID 的匯入列由內容雜湊產生（兩台匯入同一檔不重複），同名次排序改用 `idCompare`（`js/logic/ids.js`）；**7d 股價代理**：Supabase Edge Function `stock-prices`（`supabase/functions/stock-prices/index.ts`，證交所→Yahoo→昨收，JWT 驗證、每人每分鐘 30 次、30 秒共用快取；先執行 `sql/7d_stock_prices.sql`），盤中（週一至週五 09:00～13:30 且報價日期是今天）才標即時，盤後／假日標「收盤價」；前端抓價順序＝Edge Function→舊 GAS（仍填網址時）→FinMind，提示文字見 `js/logic/prices.js` | `js/logic/gate.js`、`js/features/gate-ui.js`、`sql/`、`Code.gs`；**`supabase-config.js` 填 URL 與 anon key 並把 `?v=` 加 1**；**預設後端為新版雲端**（`supabase-shared.js` 的 `DEFAULT_BACKEND`；連線設定有填才生效，沒填就退回 Google 試算表；要用試算表的裝置在「API 設定」切回） |

## 目前測試與檢查

- `node --test`：434 項全部通過（專案根目錄要有 `Code.gs`；沒有時 `tests/code-gs.test.js` 的 5 項會失敗）。
- `sql/`：Supabase 後台 SQL Editor 要執行的檔案（`7b_supabase_setup.sql`、`7c-2_supabase_sort_order.sql`，可重複執行）。`Code.gs` 與 `sql/` 不屬於前端，只是隨專案保存；若不想公開可加進 `.gitignore`。
- `npm run check`：範本成員 314 個、ctx 366 個全部對得上；`npm run smoke`：煙霧測試。
- 沙箱沒有真實瀏覽器；聚光燈、設定視窗、手機版面等互動以實機測試為準。

## 部署注意

- GitHub Pages（純靜態；根目錄可放空檔 `.nojekyll`）。
- 後端 `Code.gs` 另外保管，更新後要在 Apps Script「管理部署作業 → 編輯 → 新版本」重新部署。
- 使用者更新後畫面異常（例如出現原始的 `{{ }}`）時，先強制重新整理（Ctrl+Shift+R）。


### 發佈到 GitHub Pages（PWA）

1. 把整個專案資料夾（含 `sw.js`、`manifest.webmanifest`、`icons/`）放在同一層發佈；全部用相對路徑，放在子路徑（例如 `https://帳號.github.io/專案/`）也能用。
2. 一定要 https（GitHub Pages 預設就是）。
3. **每次改了任何檔案，把 `sw.js` 開頭的 `VERSION` 加 1**（目前 `findash-v27.7-2`），已安裝的裝置才會偵測到新版並提示更新；沒改 `VERSION` 時，連線時仍會拿到新檔案，只是不會出現「有新版本」提示。
4. 安裝：Android／桌面 Chrome、Edge 從網址列的安裝圖示；iPhone 用 Safari「分享 → 加入主畫面」。