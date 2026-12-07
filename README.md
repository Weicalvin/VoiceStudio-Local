# VoiceStudio Local

> **Local-First AI 語音工作站 · Android WebView 行動版 & 社群版**

**Community fork of [debpalash/VoiceStudio](https://github.com/debpalash/VoiceStudio)** — 純本地端、免登入、無雲端 API Key 的 AI 語音轉錄（STT）與文字轉語音（TTS）工作站。

## 行動端 Web 應用程式（Android WebView 就緒）

專為 Android 手機直向螢幕與單手操作設計，採深色護眼科技感（Dark Mode）介面，可直接透過 `npm run build` 打包靜態檔案封裝進 Android APK `WebView`。

### 核心特色

- **免登入 · 純本地端（Local-First）**：開啟即進入操作主畫面，所有音訊 Blob、SRT 字幕專案、自訂克隆音色與引擎設定皆持久化儲存於瀏覽器 **IndexedDB / LocalStorage**，零雲端上傳。
- **彈性三層本地引擎架構**：
  1. **Android WebView Bridge**（預留完整 `window.AndroidBridge` 接口）
  2. **本地 HTTP API**（預設 `http://127.0.0.1:8000`，支援 Termux 本地服務與 STT / TTS 分離埠號）
  3. **內建離線模擬模式**（未啟動後端時仍可完整體驗波形播放、SRT 編輯、聲音克隆與真實 WAV/MP3 匯出）
- **頂部即時狀態列**：顯示本地引擎連線燈號（已連線 / Bridge 已連線 / 模擬模式 / 未連線）與目前載入的 STT、TTS 模型名稱。
- **語音轉錄（STT）**：支援匯入 `WAV / MP3 / M4A / MP4` 或直接調用手機麥克風錄音（含即時音量波形與模擬錄音測試），提供語言選擇（繁體中文 / 英文 / 日文 / 自動偵測）、時間戳記開關、互動式 SRT 時間軸編輯器（點擊單句跳轉播放、行內改字、`±0.1s / ±0.5s` 時間微調、分割/合併段落），一鍵匯出 `.srt` 與 `.txt`。
- **語音合成（TTS）**：文字輸入、內建多組語音角色試聽與**零樣本聲音克隆**（上傳或錄製參考音訊存入 IndexedDB）、語速（`0.5x ~ 2.0x`）與音調（`-12 ~ +12 st`）滑桿、互動式 Canvas 波形播放器，一鍵匯出真實 `.wav` 與 `.mp3`（本機即時編碼）。
- **完整專案紀錄（CRUD）**：即時搜尋、類型篩選與排序、行內快捷試聽、重新命名與備註、一鍵複製、匯出 JSON 備份，以及樂觀更新（Optimistic UI）刪除與 **復原（Undo）**。
- **引擎設定**：支援統一或分離 STT/TTS 位址與埠號、OpenAI 相容路由設定、一鍵測試連線與延遲診斷、模型切換與 Android 模型路徑提示、Termux 啟動指令一鍵複製、`AndroidBridge` 狀態檢視器與本機儲存管理。

## 本機開發與建置

```bash
# 安裝依賴
npm install

# 啟動開發伺服器
npm run dev

# 執行單元測試
npm test

# 型別檢查與建置 Android WebView 靜態檔案（輸出至 dist/）
npm run build
```

## Android WebView 與 Termux 整合

- 完整封裝指南與 Kotlin `AndroidBridge` 介面範例：[`docs/ANDROID_INTEGRATION.md`](./docs/ANDROID_INTEGRATION.md)
- Termux 本地 FastAPI 服務骨架腳本：[`scripts/termux_server.py`](./scripts/termux_server.py)

## License & Attribution

Same license as upstream. Original VoiceStudio by [@debpalash](https://github.com/debpalash/VoiceStudio). Unofficial fork — not affiliated with the upstream author or ElevenLabs.
