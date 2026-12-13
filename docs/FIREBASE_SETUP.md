# 全班跨手機即時連線設定指南（免費 Firebase Realtime Database）

本遊戲**不需要申請任何帳號就能立即遊玩**以下模式：
1. **單人 vs AI 王國征戰**
2. **課堂單機分組搶答**（老師投影大螢幕）
3. **本機多分頁模擬多人連線**（同一台電腦開教師分頁＋學生分頁測試）

當您準備讓 **全班 30～200 位學生使用各自手機／平板／Chromebook 掃碼同場競技** 時，只需完成以下 5 分鐘免費設定即可永久使用！

---

## 步驟 1：建立免費 Firebase 專案

1. 前往 [Firebase Console](https://console.firebase.google.com/) 並用 Google 帳號登入。
2. 點選 **「新增專案」**（例如命名為 `idiom-kingdoms`），Google Analytics 可直接關閉，按建立專案。

## 步驟 2：開啟 Realtime Database（即時資料庫）

1. 左側選單點選 **建置（Build）→ Realtime Database**。
2. 點選 **「建立資料庫」**，位置選擇 `asia-southeast1`（新加坡，台灣連線最順暢）。
3. 安全性規則先選擇 **「以測試模式啟動」**（或於「規則」分頁貼上以下僅限遊戲房間讀寫的規則）：

```json
{
  "rules": {
    "idiom_kingdom_rooms": {
      "$pin": {
        ".read": true,
        ".write": true
      }
    },
    "idiom_kingdom_leaderboard": {
      ".read": true,
      ".write": true
    }
  }
}
```

## 步驟 3：取得網頁應用程式設定（firebaseConfig）

1. 點選左上角齒輪 **「專案設定」**。
2. 往下捲動到 **「您的應用程式」**，點選 **`</>`（網頁）** 圖示，取名如 `web`，按「註冊應用程式」。
3. 複製畫面中的 `firebaseConfig` 物件，長得像這樣：

```json
{
  "apiKey": "AIzaSyXXXXXXXXXXXX",
  "authDomain": "idiom-kingdoms.firebaseapp.com",
  "databaseURL": "https://idiom-kingdoms-default-rtdb.asia-southeast1.firebasedatabase.app",
  "projectId": "idiom-kingdoms"
}
```

## 步驟 4：貼入遊戲右上角設定（免改程式碼！）

1. 開啟遊戲網頁（建議上傳至免費 **GitHub Pages**，讓學生手機掃 QR Code 就能開）。
2. 點擊右上角 **「本機模擬連線」** 按鈕，將剛剛複製的 `firebaseConfig` 貼入文字框並按 **「儲存並啟用雲端連線」**。
3. 右上角亮起綠燈 **「雲端 Firebase 已連線」** 後，老師點選 **「教師多人開房」** 產生的 **QR Code 與連結會自動帶入連線設定**，全班學生掃碼輸入暱稱就能直接開戰！

> **進階小技巧（永久內建）：** 如果希望全校老師打開網頁都不用再貼一次，只需在 `js/` 資料夾建立 `firebase-config.js`，寫入 `window.FIREBASE_CONFIG = { ... };`，並在 `index.html` 的 `sync-adapter.js` 之前引入即可。
