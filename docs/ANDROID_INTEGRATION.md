# Android APK WebView 封裝與 Termux 整合指南

VoiceStudio Local 行動端 Web 應用已針對 Android WebView 最佳化（`vite.config.ts` 設定 `base: './'`，不依賴任何外部 CDN 或雲端登入）。

## 1. 建置靜態資源

```bash
npm install
npm run build
```

將 `dist/` 內所有檔案複製至 Android 專案的 `app/src/main/assets/www/`。

## 2. 建議的 Android WebView 設定（Kotlin）

推薦使用 AndroidX `WebViewAssetLoader`，讓前端擁有穩定的安全來源（同時支援 IndexedDB、Web Audio 與麥克風 API），並允許連線至本機 Termux `http://127.0.0.1:8000`。

```kotlin
val assetLoader = WebViewAssetLoader.Builder()
    .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
    .build()

webView.settings.apply {
    javaScriptEnabled = true
    domStorageEnabled = true
    databaseEnabled = true
    mediaPlaybackRequiresUserGesture = false
    allowFileAccess = true
    // 允許從 https://appassets.androidplatform.net 呼叫 http://127.0.0.1:8000 (Termux)
    mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
}

webView.webChromeClient = object : WebChromeClient() {
    override fun onPermissionRequest(request: PermissionRequest) {
        // 核准 WebView 內使用麥克風錄音（請先於 Android 端請求 RECORD_AUDIO 權限）
        request.grant(request.resources)
    }
}

webView.addJavascriptInterface(VoiceStudioBridge(this), "AndroidBridge")
webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")
```

> 在 `AndroidManifest.xml` 中請加上：
> - `<uses-permission android:name="android.permission.RECORD_AUDIO" />`
> - `<uses-permission android:name="android.permission.INTERNET" />`（僅用於連線本機 `127.0.0.1` Termux 服務）
> - `android:usesCleartextTraffic="true"` 或於 `network_security_config.xml` 僅放行 `127.0.0.1` / `localhost`

## 3. `window.AndroidBridge` 預留接口規格

| 方法 | 參數 | 回傳格式 | 說明 |
| --- | --- | --- | --- |
| `getVersion()` | 無 | `String` | 回傳原生橋接版本，例如 `"1.0.0"` |
| `getStatus()` | 無 | JSON `String` | `{"connected":true,"device":"android"}` |
| `getModels()` | 無 | JSON `String` | `{"stt":[...],"tts":[...]}` |
| `transcribe(payloadJson)` | `{ audioBase64, mimeType, fileName, language, timestamps, model }` | JSON `String` | `{ language, duration, segments: [{ start, end, text, speaker? }] }` |
| `synthesize(payloadJson)` | `{ text, voiceId, speed, pitch, model, referenceAudioBase64? }` | JSON `String` | `{ audioBase64, mimeType: "audio/wav" }` |
| `saveFile(fileName, mimeType, contentBase64)` | 檔名、MIME、Base64 內容 | `Boolean` | 直接寫入 Android `Downloads/VoiceStudio/` |
| `vibrate(durationMs)` | 毫秒數（如 `10`） | `Unit` | 觸控震動微回饋 |

## 4. Termux 本地 HTTP API 端點規格

預設連接 `http://127.0.0.1:8000`（可於 App 內「引擎設定」切換為 STT / TTS 獨立埠號，例如 `8001` 與 `8002`）：

- `GET /health` — 健康檢查，回傳 HTTP `200`
- `GET /v1/models` — 回傳可用模型列表 `{ "stt": [...], "tts": [...] }` 或 OpenAI `data` 格式
- `POST /v1/audio/transcriptions` — `multipart/form-data`（`file`, `model`, `language`, `response_format=verbose_json`）
- `POST /v1/audio/speech` — JSON `{ model, input, voice, speed, pitch, response_format, reference_audio_base64? }`，直接回傳音訊位元組（`audio/wav` 或 `audio/mpeg`）

參考伺服器骨架腳本位於 [`scripts/termux_server.py`](../scripts/termux_server.py)。
