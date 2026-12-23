# MediConnect Android app

A small native app that opens the deployed MediConnect site, `PUBLIC_API_URL` in [`deploy/targets/digitalocean.env`](../deploy/targets/digitalocean.env). Screens, accounts and data are the same as on the web, and web deploys appear in the app without reinstalling it.

The app adds what a plain WebView lacks:

- The back button moves through pages.
- WhatsApp, phone and email links open in their own apps.
- File attachments use the phone's file picker.
- Voice dictation asks for microphone access.
- A retry screen appears when the server can't be reached.
- Push notifications appear in the phone's notification bar, even when the app is closed.

It needs an internet connection and Android 8.0 or later.

## Push notifications

The server sends a push through Firebase Cloud Messaging for every new in-app notification (new appointment, status change, Medi-Kit requested or provided).

1. At [console.firebase.google.com](https://console.firebase.google.com), create a project. Google Analytics isn't needed.
2. Add an Android app with the package name `in.madhavshomeo.mediconnect`. Download `google-services.json` into `android/app/`. Git ignores it; keep a copy.
3. Give the server a service account key: see "Push notifications" in [`DIGITALOCEAN_DEPLOYMENT.md`](../DIGITALOCEAN_DEPLOYMENT.md).
4. Rebuild and reinstall the app.

The app asks for notification permission after the first login. Signing out stops notifications on that phone. Messages can include patient names; they're hidden on the lock screen if the phone is set to hide sensitive content.

## Build

Requires JDK 17 and the Android SDK (platform 36). Either open the `android` folder in Android Studio, or run:

```powershell
cd android
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
.\gradlew.bat assembleRelease
```

The APK is written to `app\build\outputs\apk\release\app-release.apk`.

## Install on a phone

**Without a cable:** send the APK to the phone (for example through Google Drive), open it, and allow "Install unknown apps" when Android asks.

**With USB:** enable Developer options and USB debugging on the phone, connect it, then run:

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r app\build\outputs\apk\release\app-release.apk
```

## Signing

The release APK is signed with the debug key of the machine that built it (`%USERPROFILE%\.android\debug.keystore`). This is fine for installing it yourself. An APK built on another machine can't update an existing install; uninstall the old app first, then log in again.

Publishing to Google Play requires a dedicated upload key and an `.aab` build. Increase `versionCode` in [`app/build.gradle`](app/build.gradle) for each release.
