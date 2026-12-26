# MediConnect on iPhone and iPad

## Installation

The Safari web app uses the production website. Open MediConnect in Safari, tap Share, choose Add to Home Screen, enable Open as Web App if shown, then tap Add. See [Apple's instructions](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios). Both patient and doctor login pages include these steps. The web app needs a connection. It receives in-app notifications while open.

The native app targets iOS and iPadOS 16 or later. It uses a WKWebView with native back gestures, retry, system alerts, external WhatsApp, phone and mail links, and an app-switcher privacy cover. The app loads the deployment URL from `deploy/targets/digitalocean.env` at project generation. Rebuild for URL or native changes. The website and server can be updated independently.

## Local sandbox

The [iOS sandbox workflow](../.github/workflows/ios.yml) runs on macOS for pull requests and by manual dispatch. It needs no Apple distribution credentials. It does not publish a build.

To run the browser checks locally, install the backend requirements in an active Python 3.12 environment and use Node 22. Run from the repository root.

```sh
npm ci --prefix frontend
cd tests/mobile
npm ci
npx playwright install webkit
npx playwright test
```

Playwright uses iPhone and iPad settings in WebKit. Its checks exercise the production-style static build, registration, role restrictions, availability, booking, reports, rescheduling, cancellation, completion, notifications, clinical notes, handwriting, prescriptions, timeline, follow-ups and Medi-Kit. It simulates the native messaging bridge. The Apple beta URL in the test build is a fixture. No test publishes a build or sends a push.

For native checks on a Mac with Xcode and an iOS Simulator runtime installed, run from the repository root in the same Python environment.

```sh
brew install xcodegen
bash ios/test-simulator.sh
```

This creates a new iPhone simulator, runs XCTest login, directory, Medi-Kit navigation and logout checks with disposable accounts, then removes the simulator. The local sandbox argument is recognized only on a simulator. The test app uses a nonpersistent web data store. The browser and simulator suites each start their own loopback server on port 8765 with a fresh SQLite database, temporary media and Firebase disabled. Run them separately.

## Signed distribution

1. Register the bundle ID `in.madhavshomeo.mediconnect` in your Apple developer team and enable Push Notifications. Create the corresponding app in App Store Connect.
2. Add the iOS app to the Firebase project used by the server. Put its `GoogleService-Info.plist` in `ios/MediConnect/` before generating the project. Configure an APNs authentication key in Firebase. Keep the key and server credentials out of the repository and the client. See [Firebase Messaging for Apple platforms](https://firebase.google.com/docs/cloud-messaging/ios/client).
3. Run `bash ios/generate.sh` and open `ios/MediConnect.xcodeproj` in Xcode. Select the signing team and confirm Push Notifications under Signing & Capabilities. Update the bundle version in `ios/project.yml` for each upload. Regenerate after changing the project specification.
4. Verify the destination URL, signing, app icon, privacy declarations, account management and device behavior before release. Archive for an iOS device in Xcode, validate, then upload to App Store Connect. Use [TestFlight](https://developer.apple.com/testflight/) for beta distribution or submit for App Review. Approval and a public link are separate release steps.
5. Configure the GitHub Actions variable `VITE_IOS_DOWNLOAD_URL` for the deployment environment with the public TestFlight invitation or App Store product URL. Redeploy the website. The native button stays hidden until a supported HTTPS URL is configured. Keep the variable empty for a private beta.

Native notification setup is optional for local development. Without the Firebase plist, in-app notifications still work and no system push is requested. On configured devices, sign-in requests permission and the app registers an FCM token through the web session. Push alerts use generic text. Opening the app shows the account's notifications.

## Device acceptance checks still required

- Install both ways on an iPhone and iPad. Check cold launch, background and resume, logout, session expiration, safe areas, rotation, keyboard zoom, VoiceOver and network recovery.
- Test a physical camera, Files picker, multi-page PDF and photo preview, Apple Pencil, keyboard dictation, denied permissions, and WhatsApp handoff using synthetic data. Check the entire report is readable.
- With a signed device build, verify APNs registration, delivery in foreground and background, denial, sign-out and account switching. Verify the app switcher conceals the patient screen.
- Test the archive distributed through TestFlight before providing a public download link.
