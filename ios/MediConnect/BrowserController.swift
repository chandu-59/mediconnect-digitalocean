import UIKit
import WebKit

final class BrowserController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let home: URL = {
        #if targetEnvironment(simulator)
        if ProcessInfo.processInfo.arguments.contains("-localSandbox") {
            return URL(string: "http://127.0.0.1:8765/")!
        }
        #endif
        guard let address = Bundle.main.object(forInfoDictionaryKey: "MediConnectURL") as? String,
              let url = URL(string: address), url.scheme == "https", url.host != nil else {
            preconditionFailure("Generate the project with a valid HTTPS deployment URL")
        }
        return url
    }()

    private var web: WKWebView!
    private let spinner = UIActivityIndicatorView(style: .large)
    private let retry = UIButton(type: .system)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let configuration = WKWebViewConfiguration()
        let scripts = configuration.userContentController
        scripts.add(SessionHandler(self), name: "session")
        scripts.addUserScript(WKUserScript(source: """
            window.mediconnectApp = {
              postMessage(value) { window.webkit.messageHandlers.session.postMessage(value); }
            };
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if targetEnvironment(simulator)
        if home.scheme == "http" { configuration.websiteDataStore = .nonPersistent() }
        #endif
        web = WKWebView(frame: .zero, configuration: configuration)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.scrollView.contentInsetAdjustmentBehavior = .never
        retry.setTitle("Cannot load MediConnect. Tap to retry", for: .normal)
        retry.titleLabel?.numberOfLines = 0
        retry.addTarget(self, action: #selector(loadHome), for: .touchUpInside)
        for item in [web!, spinner, retry] as [UIView] {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: safe.topAnchor),
            web.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            spinner.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: safe.centerYAnchor),
            retry.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            retry.centerYAnchor.constraint(equalTo: safe.centerYAnchor),
            retry.widthAnchor.constraint(lessThanOrEqualTo: safe.widthAnchor, constant: -32),
            retry.heightAnchor.constraint(greaterThanOrEqualToConstant: 48)
        ])
        loadHome()
    }

    @objc private func loadHome() {
        retry.isHidden = true
        web.isHidden = false
        spinner.startAnimating()
        web.load(URLRequest(url: home))
    }

    private func trusted(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == home.scheme && url.host == home.host && url.port == home.port
    }

    private func reportPreview(_ url: URL?) -> Bool {
        guard let url, url.scheme == "blob",
              let origin = URL(string: String(url.absoluteString.dropFirst(5))) else { return false }
        return trusted(origin)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == false && reportPreview(url) && trusted(webView.url) {
            decisionHandler(.allow)
            return
        }
        if trusted(url) && action.targetFrame != nil {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if trusted(url) { webView.load(action.request) }
        else if action.sourceFrame.isMainFrame && trusted(action.sourceFrame.request.url) &&
                (["tel", "mailto", "whatsapp"].contains(url.scheme ?? "") ||
                 (url.scheme == "https" && ["wa.me", "api.whatsapp.com"].contains(url.host ?? ""))) {
            UIApplication.shared.open(url)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame && (!trusted(response.response.url) ||
            ((response.response as? HTTPURLResponse)?.statusCode ?? 200) >= 400) {
            decisionHandler(.cancel)
            failed()
        } else { decisionHandler(.allow) }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { spinner.stopAnimating() }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { failed() }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: Error) { failed(error) }

    private func failed(_ error: Error? = nil) {
        if let error, (error as NSError).code == NSURLErrorCancelled { return }
        spinner.stopAnimating()
        web.isHidden = true
        retry.isHidden = false
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        showDialog(message, confirm: false) { _ in completionHandler() }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        showDialog(message, confirm: true, completion: completionHandler)
    }

    private func showDialog(_ message: String, confirm: Bool, completion: @escaping (Bool) -> Void) {
        guard presentedViewController == nil else { completion(false); return }
        let dialog = UIAlertController(title: "MediConnect", message: message, preferredStyle: .alert)
        if confirm {
            dialog.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completion(false) })
        }
        dialog.addAction(UIAlertAction(title: "OK", style: .default) { _ in completion(true) })
        present(dialog, animated: true)
    }

    func deliver(token: String) {
        guard trusted(web.url) else { return }
        web.callAsyncJavaScript("""
            window.mediconnectApp?.onmessage?.({data: JSON.stringify({pushToken: token})});
            """, arguments: ["token": "ios:" + token], in: nil, in: .page, completionHandler: nil)
    }

    private final class SessionHandler: NSObject, WKScriptMessageHandler {
        weak var owner: BrowserController?
        init(_ owner: BrowserController) { self.owner = owner }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let owner, message.frameInfo.isMainFrame, owner.trusted(message.frameInfo.request.url),
                  let body = message.body as? String,
                  let session = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any],
                  let user = session["userId"] else { return }
            (UIApplication.shared.delegate as? AppDelegate)?.sessionChanged(active: user is NSNumber)
        }
    }
}
