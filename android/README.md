# MediConnect Android app

A small native app that opens the deployed MediConnect site, `PUBLIC_API_URL` in [`deploy/targets/digitalocean.env`](../deploy/targets/digitalocean.env). Screens, accounts and data are the same as on the web, and web deploys appear in the app without reinstalling it.

The app adds what a plain WebView lacks:

- Back returns to the previous page. From the first page it puts the app in the background.
- WhatsApp, phone and email links open in their own apps.
- File attachments use the phone's file picker.
- Voice dictation asks for microphone access.
- A retry screen appears when the server can't be reached.
- Push notifications appear in the phone's notification bar, even when the app is closed.

It needs an internet connection and Android 8.0 or later.

## Dashboard tour

Tap the little doctor in the bottom-right corner of any page, then choose **Start tour** or **Not now**. The tour highlights controls on the current page and leaves any entries intact. Choose **Skip tour** to stop at any step. On the dashboard you can also open the invitation from **☰ → Dashboard tour** or **Tour** beside the appointments heading. If the app was open during a web deployment, close it from Recent apps and reopen it to load the new site.

For browser-based regression tests, run `npx playwright test --config=playwright.android.config.js` in `tests/mobile` with Chrome installed. These tests use mobile Chromium with an emulated Android WebView user agent and a mock native bridge for the session scenarios.

## Staying signed in

Doctor and patient sign-ins in the Android app last 30 days from login. Back and reopening the app keep that session. To sign out sooner, open the menu and tap **Logout**.

The website and API handle this behavior. Deploy both together. Installed APKs pick it up when they reload the site. The 30-day deadline applies to new Android WebView sign-ins. Sessions issued earlier keep their existing refresh policy.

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

The release APK is signed with a permanent key in `%USERPROFILE%\mediconnect-signing\` (`mediconnect-release.jks` and `signing.properties`, which holds its password). **Back up both files and never commit them.** If they are lost, no update can be installed over the existing app.

On a machine without these files, the release build produces an unsigned APK that can't be installed.

## Publishing the download

The login pages offer **Download Android app** to Android browsers. It serves `frontend/public/download/mediconnect.apk`. To publish a new version:

1. Increase `versionCode` and `versionName` in [`app/build.gradle`](app/build.gradle).
2. Build the release APK and copy it to `frontend\public\download\mediconnect.apk`.
3. Commit and deploy. Phones don't update on their own: users download and install the new version.

Publishing to Google Play requires an `.aab` build and a Play Console account.
