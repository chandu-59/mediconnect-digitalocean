import UIKit
import UserNotifications
import FirebaseCore
import FirebaseMessaging

@main
final class AppDelegate: UIResponder, UIApplicationDelegate, MessagingDelegate {
    private var signedIn = false
    private var configured = false
    private var token: String?
    weak var browser: BrowserController?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        #if !targetEnvironment(simulator)
        if Bundle.main.url(forResource: "GoogleService-Info", withExtension: "plist") != nil {
            FirebaseApp.configure()
            Messaging.messaging().delegate = self
            configured = true
        }
        #endif
        return true
    }

    func sessionChanged(active: Bool) {
        signedIn = active
        guard configured, active else { return }
        if let token {
            browser?.deliver(token: token)
            return
        }
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { allowed, _ in
            DispatchQueue.main.async {
                if allowed && self.signedIn { UIApplication.shared.registerForRemoteNotifications() }
            }
        }
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken data: Data) {
        guard configured else { return }
        Messaging.messaging().apnsToken = data
        Messaging.messaging().token { [weak self] token, _ in
            DispatchQueue.main.async { self?.update(token) }
        }
    }

    func messaging(_ messaging: Messaging, didReceiveRegistrationToken fcmToken: String?) {
        guard messaging.apnsToken != nil else { return }
        update(fcmToken)
    }

    private func update(_ value: String?) {
        guard let value, value != token else { return }
        token = value
        if signedIn { browser?.deliver(token: value) }
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let cover = UIView()

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let controller = BrowserController()
        (UIApplication.shared.delegate as? AppDelegate)?.browser = controller
        let window = UIWindow(windowScene: scene)
        window.rootViewController = controller
        self.window = window
        window.makeKeyAndVisible()
    }

    // Keep patient records out of app-switcher snapshots.
    func sceneWillResignActive(_ scene: UIScene) {
        guard let window else { return }
        cover.backgroundColor = .systemBackground
        cover.frame = window.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.addSubview(cover)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        cover.removeFromSuperview()
    }
}
