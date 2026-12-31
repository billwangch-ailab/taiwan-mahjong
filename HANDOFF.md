# 牌桌筆記專案交接

## 給下一個 AI 的起始提示

> 請先讀這份交接和 GitHub 預設分支的最新程式碼。這是已上線的台灣十六張麻將專案。沿用現有的牌桌、規則引擎和部署方式，從我這次提出的需求做最小改動。改之前先確認影響的是連線版、練習版，還是兩者。改完執行相關測試；若有發布，也從公開網址驗證實際功能。請用繁體中文說明改了什麼、如何驗證，以及尚未完成的地方。

## 目前交付

- [GitHub Pages 首頁](https://billwangch-ailab.github.io/taiwan-mahjong/) 進站即自動洗牌進入「單人對局（1 人對 3 電腦）」，無須填暱稱或選房間；可一鍵「換新桌」或切入「多人開房」建立／加入四人房。
- [牌局推演與練習](https://billwangch-ailab.github.io/taiwan-mahjong/practice.html) 保留進階題、閃卡、錯題、固定牌局推演和回放，並已將頁首配色、立體紅中標誌、分頁順序與外框寬度全面統一，與首頁切換無縫一致。
- [雲端遊戲入口](https://taiwan-mahjong-table.billwang-investor.chatgpt.site/?play=1) 與 GitHub Pages 首頁共用同一個雲端後端（Worker + D1）與房間。
- [GitHub 原始碼](https://github.com/billwangch-ailab/taiwan-mahjong) 已更新至最新 `main` 分支。**待辦**：ChatGPT Sites 端仍需同步拉取最新 `main` 重新發布一次，讓雲端後端正式啟用「三段電腦難度」、「台灣十六張完整台數結算」與電腦名單更新（`Jensen Huang`）。

## 怎麼設計的

| 決定 | 實作與理由 |
| --- | --- |
| 神來也風格繁體 3D 立體牌面 | 連線版與練習版全面統一：修正中／發字樣（向量朱紅「中」、繁體翠綠「發」、寶藍雙層回紋「白板」），精繪筒子、索子（含一索么雞）與八張植物四季花牌（春夏秋冬 1–4 紅、梅蘭菊竹 1–4 藍），區分站立手牌（翡翠綠頂背）與平放桌牌（翡翠綠底座）。 |
| 神來也立體四人牌桌與零晃動格線 | 紅木桌框＋翡翠綠絨布＋中央亮燈風位盤；三家暗手採立體立牌牆，吃碰槓副露前移靠桌邊；鎖定左右欄寬、中央牌池高度與 17 張手牌左對齊槽位，消除打牌時的版面晃動，並適配桌機、平板、手機直向與手機橫向滿版。 |
| 報聽自動跟打與純前端音效配樂 | 輪到出牌或已聽牌時可自由選擇按「聽」，預覽各捨牌胡張與未見數，進入自動跟打（摸到自摸或可胡即自動暫停，不誤打不誤過）；內建 Web Audio 骨牌音效、國風五聲音階配樂與 `zh-TW` 喊牌語音，皆可獨立開關且不耗伺服器資源。 |
| 三段電腦難度與台數結算引擎 | `mahjong.cjs` 支援「輕鬆／標準／高手」（高手採進聽距離 Shanten ＋ 有效未見進張 ＋ 尾巡／副露基本防守）；實作台灣十六張底 100／每台 20 計台（門清自摸、平胡、碰碰胡、混／清一色、大小三元、大小四喜、暗刻、正花／花槓、搶槓胡、莊家連莊拉莊）與局後神來也結算卡。 |
| 電腦對手名單 | 從 `Zack`、`Elisa`、`Pat`、`Niko`、`Joey`、`Jensen Huang`、`Julia Roberts` 隨機抽三名（抽選前排除玩家同名）；多人房大廳若不足四人，房主也可按「補電腦開局」。 |
| PWA 桌面 App 與手機橫向滿版 | 新增立體紅中圖示（`icon-192.png`、`icon-512.png`、`apple-touch-icon.png`）、`manifest.webmanifest`、`sw.js`、低調的「安裝 APP」按鈕（Android/桌機原生安裝、iOS 三步驟引導），以及手機橫向自動隱藏大頁首的滿版牌桌模式。 |

## 尚未完成與已知限制

- **ChatGPT Sites 雲端後端尚未重新發布**：本機 [site/.sites-checkout/dist/server/index.js](site/.sites-checkout/dist/server/index.js) 與 GitHub `main` 都已同步更新並通過 `check-cloud.mjs`，待在 ChatGPT／Codex 側執行一次 Sites 發布後，線上的三段難度、台數結算與 `Jensen Huang` 名單即會同步啟用。
- 練習版保留固定題與可回放的固定牌局，還沒有做每次自動生成不同題目的出題器。
- 雲端房間約六小時沒有狀態更新會過期，目前沒有永久帳號戰績同步；單人對局目前仍依賴雲端後端，未來若有離線單機需求可將 `mahjong.cjs` 移入瀏覽器本機。

## 檔案與驗證

- GitHub 根目錄的 `index.html` 是連線首頁，`practice.html` 與 `desk.css` / `desk.js` 是練習與牌局推演入口，`online/app/` 保存連線版的前端、規則引擎、Node 本機伺服器和 Worker；PWA 資源位於根目錄（`manifest.webmanifest`、`sw.js`、`icon*.png`、`apple-touch-icon.png`）。
- 本工作區的 `outputs/`、`site/.sites-checkout/app/` 與 `repo/online/app/` 已全部同步。
- 本機啟動連線伺服器：`node outputs/server.cjs`（`http://localhost:8787/?play=1`）。
- 自動化驗證指令：
  - `node work/check-app.cjs`
  - `node work/check-game.cjs`
  - `node site/.sites-checkout/build.mjs && node --no-warnings work/check-cloud.mjs`
  - `node repo/check.cjs`

## 協作偏好

採小步、可驗證的改動。網站（ChatGPT Sites）與 GitHub Pages 是兩個獨立的發布步驟，若任務包含上線，要核對公開頁面是否真的換版。
