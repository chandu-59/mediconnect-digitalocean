package in.madhavshomeo.mediconnect;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Log;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationManagerCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;

import com.google.firebase.FirebaseApp;
import com.google.firebase.installations.FirebaseInstallations;
import com.google.firebase.messaging.FirebaseMessaging;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * Native side of the web app's utils/appBridge.js. The page reports who is signed in and,
 * in return, receives this phone's push token to register with the server.
 */
class AppBridge implements WebViewCompat.WebMessageListener {

    private static final String TAG = "AppBridge";
    private static final String PREFS = "session";
    private static final String USER_ID = "userId";

    private final Context context;
    private final Runnable onSignedIn;

    AppBridge(Context context, Runnable onSignedIn) {
        this.context = context;
        this.onSignedIn = onSignedIn;
    }

    /** The signed-in user's id, or null. Pushes for anyone else are not shown. */
    static String signedInUser(Context context) {
        return prefs(context).getString(USER_ID, null);
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @Override
    @SuppressWarnings("RequiresFeature") // Only registered when the feature is supported.
    public void onPostMessage(@NonNull WebView view, @NonNull WebMessageCompat message,
                              @NonNull Uri sourceOrigin, boolean isMainFrame,
                              @NonNull JavaScriptReplyProxy replyProxy) {
        if (!isMainFrame || message.getData() == null) {
            return;
        }
        String userId;
        try {
            JSONObject request = new JSONObject(message.getData());
            userId = request.isNull(USER_ID) ? null : request.getString(USER_ID);
        } catch (JSONException e) {
            Log.w(TAG, "Ignoring malformed message", e);
            return;
        }

        prefs(context).edit().putString(USER_ID, userId).apply();
        if (userId == null) {
            NotificationManagerCompat.from(context).cancelAll();
            return;
        }
        if (FirebaseApp.getApps(context).isEmpty()) {
            return;
        }
        onSignedIn.run();
        // The server addresses this phone by its Firebase installation ID.
        FirebaseMessaging.getInstance().register()
                .onSuccessTask(unused -> FirebaseInstallations.getInstance().getId())
                .addOnSuccessListener(installationId -> {
                    try {
                        replyProxy.postMessage(
                                new JSONObject().put("pushToken", installationId).toString());
                    } catch (JSONException e) {
                        Log.w(TAG, "Could not send the installation ID", e);
                    }
                })
                .addOnFailureListener(e -> Log.w(TAG, "Push registration failed", e));
    }
}
