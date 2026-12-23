package in.madhavshomeo.mediconnect;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.util.Arrays;
import java.util.Collections;
import java.util.Objects;

public class MainActivity extends ComponentActivity {

    private static final Uri APP_URI = Uri.parse(BuildConfig.APP_URL);

    private WebView webView;
    private View offlineView;
    private PermissionRequest microphoneRequest;
    private ValueCallback<Uri[]> fileCallback;
    private boolean loadFailed;

    private final ActivityResultLauncher<Intent> filePicker = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(), this::onFilesPicked);

    private final ActivityResultLauncher<String> microphonePermission = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(), this::onMicrophonePermission);

    private final ActivityResultLauncher<String> notificationPermission = registerForActivityResult(
            new ActivityResultContracts.RequestPermission(), granted -> { });

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        webView = findViewById(R.id.web_view);
        offlineView = findViewById(R.id.offline_view);
        applySystemBarPadding();

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        // The web app keeps the login session in localStorage.
        settings.setDomStorageEnabled(true);
        settings.setUseWideViewPort(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        webView.setWebViewClient(new AppWebViewClient());
        webView.setWebChromeClient(new AppWebChromeClient());
        installAppBridge();

        findViewById(R.id.retry_button).setOnClickListener(v -> {
            offlineView.setVisibility(View.GONE);
            webView.reload();
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (offlineView.getVisibility() != View.VISIBLE && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    moveTaskToBack(true);
                }
            }
        });

        if (savedInstanceState == null) {
            webView.loadUrl(startUrl(getIntent()));
        } else if (webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(BuildConfig.APP_URL);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.hasExtra(PushService.EXTRA_KIND)) {
            webView.loadUrl(startUrl(intent));
        }
    }

    /** A tapped notification opens the screen it is about. */
    private static String startUrl(Intent intent) {
        String kind = intent.getStringExtra(PushService.EXTRA_KIND);
        if (kind == null) {
            return BuildConfig.APP_URL;
        }
        return BuildConfig.APP_URL + (kind.startsWith("medikit") ? "/my-medi-kit" : "/dashboard");
    }

    private void installAppBridge() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            return;
        }
        String origin = APP_URI.getScheme() + "://" + APP_URI.getEncodedAuthority();
        WebViewCompat.addWebMessageListener(webView, "mediconnectApp",
                Collections.singleton(origin), new AppBridge(this, this::askForNotifications));
    }

    /** Asked once, after the first sign-in, so the reason for the prompt is clear. */
    private void askForNotifications() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED) {
            return;
        }
        SharedPreferences prefs = getPreferences(MODE_PRIVATE);
        if (!prefs.getBoolean("askedForNotifications", false)) {
            prefs.edit().putBoolean("askedForNotifications", true).apply();
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        webView.destroy();
        super.onDestroy();
    }

    private void applySystemBarPadding() {
        // Android 15+ draws edge to edge, so keep the page clear of system bars and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.root), (view, windowInsets) -> {
            Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout()
                    | WindowInsetsCompat.Type.ime());
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }

    private void grantMicrophone(PermissionRequest request) {
        request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
    }

    private void onMicrophonePermission(boolean granted) {
        if (microphoneRequest == null) {
            return;
        }
        if (granted) {
            grantMicrophone(microphoneRequest);
        } else {
            microphoneRequest.deny();
        }
        microphoneRequest = null;
    }

    private static boolean isAppUrl(Uri uri) {
        return Objects.equals(uri.getScheme(), APP_URI.getScheme())
                && Objects.equals(uri.getEncodedAuthority(), APP_URI.getEncodedAuthority());
    }

    private void openExternally(Uri uri) {
        String scheme = uri.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"tel".equals(scheme)
                && !"mailto".equals(scheme) && !"whatsapp".equals(scheme)) {
            return;
        }
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_LONG).show();
        }
    }

    private void onFilesPicked(ActivityResult result) {
        if (fileCallback == null) {
            return;
        }
        Intent data = result.getData();
        Uri[] uris = null;
        ClipData clip = data == null ? null : data.getClipData();
        if (result.getResultCode() == RESULT_OK && clip != null) {
            uris = new Uri[clip.getItemCount()];
            for (int i = 0; i < uris.length; i++) {
                uris[i] = clip.getItemAt(i).getUri();
            }
        } else {
            uris = WebChromeClient.FileChooserParams.parseResult(result.getResultCode(), data);
        }
        fileCallback.onReceiveValue(uris);
        fileCallback = null;
    }

    private class AppWebViewClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (isAppUrl(request.getUrl())) {
                return false;
            }
            openExternally(request.getUrl());
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            loadFailed = false;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                showOffline();
            }
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request,
                                        WebResourceResponse response) {
            // A 5xx page load means the server is down or restarting during a deploy.
            if (request.isForMainFrame() && response.getStatusCode() >= 500) {
                showOffline();
            }
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            offlineView.setVisibility(loadFailed ? View.VISIBLE : View.GONE);
        }

        private void showOffline() {
            loadFailed = true;
            offlineView.setVisibility(View.VISIBLE);
        }
    }

    /** Also gives the page working alert() and confirm() dialogs. */
    private class AppWebChromeClient extends WebChromeClient {
        /** Voice dictation asks for the microphone; only the app's own site may have it. */
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            boolean wantsMicrophone = Arrays.asList(request.getResources())
                    .contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
            if (!wantsMicrophone || !isAppUrl(request.getOrigin())) {
                request.deny();
                return;
            }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED) {
                grantMicrophone(request);
            } else {
                if (microphoneRequest != null) {
                    microphoneRequest.deny();
                }
                microphoneRequest = request;
                microphonePermission.launch(Manifest.permission.RECORD_AUDIO);
            }
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (microphoneRequest == request) {
                microphoneRequest = null;
            }
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                         FileChooserParams params) {
            if (fileCallback != null) {
                fileCallback.onReceiveValue(null);
            }
            fileCallback = callback;
            Intent intent = params.createIntent();
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }
            try {
                filePicker.launch(intent);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
            return true;
        }
    }
}
