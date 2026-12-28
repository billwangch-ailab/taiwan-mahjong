# 牌桌筆記

台灣十六張麻將練習。[開啟牌桌](https://billwangch-ailab.github.io/taiwan-mahjong/)，或將整個專案放在本機，以瀏覽器開啟 `index.html`。不需要伺服器，複習紀錄放在該瀏覽器的本機儲存空間。

[開啟線上對局](https://taiwan-mahjong-table.billwang-investor.chatgpt.site/?play=1)，可用房間碼跟朋友打，或抽三名電腦對手。連線版原始碼放在 `online/`。本機執行 `node online/app/server.cjs` 後，從 `http://localhost:8787/?play=1` 進入。

## 四家推演

- 從「進階 · 吃碰與摸序」分別試打七萬、九索與五索。用「回到上次決策」改打別張，或從牌流紀錄回到指定一步。重打同一局不會重洗牌。
- 明牌模式可檢查四家手牌和捨牌後的反應。暗牌模式隱藏對手暗手、摸牌內容和決策提示。電腦只根據自己的手牌與公開資訊，優先考慮進聽距離及有效未見張數，不預讀牌牆。
- 推演為單局，含補花、吃碰槓、搶加槓、過水與一般胡牌。桌規見牌桌右上角的問號。沒有特殊胡型、台數結算或連莊計分。
- `table.js` 管理發牌、決策、優先權與固定牌局；`desk.js` 和 `desk.css` 提供操作與回放。新增固定局時，讓 `Table.rounds`、選單與題目的 `deal` 使用同一個種子，並在測試中驗證關鍵分支。
- `vendor.js` 以 esbuild 0.28.2 打包 mahjong-tile-efficiency 1.0.4（Taiwan 進聽分析）與 Lucide 1.95.0 圖示，檔頭附有授權條款。

## 題庫

- `advanced.js` 存放進階牌例。每題要給出決策目標、局況、答案理由，以及一個足以影響決策的條件變化。
- `waits.js` 以五組面子加一對將眼計算一般結構的胡張。未見張數包含可能在他人手中的牌。特殊牌型、合法胡牌資格和放槍機率由題目交代。
- 新題不要重用或隨意改動舊題 ID，瀏覽器的錯題與閃卡紀錄會參考這些 ID。

## 協作

此專案以 GitHub 儲存庫為正式來源，本機建議放在 `~/Projects/GitHub/taiwan-mahjong`。輪流工作時先提交修改。並行工作時各用獨立分支與 worktree，分別檢查後再合併。

從專案根目錄執行 `node check.cjs`（Node.js 18 以上）驗證點牌題、條件變化、複習流程、固定局的反應及 60 局的張數與牌序。GitHub Pages 從 `main` 發布。
