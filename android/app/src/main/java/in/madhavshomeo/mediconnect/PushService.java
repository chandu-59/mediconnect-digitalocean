package in.madhavshomeo.mediconnect;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;
import java.util.Objects;

/** Shows the pushes sent by the server (backend/core/push.py) as phone notifications. */
public class PushService extends FirebaseMessagingService {

    static final String EXTRA_KIND = "kind";
    private static final String CHANNEL = "updates";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        Map<String, String> data = remoteMessage.getData();
        String kind = data.get("kind");
        String text = data.get("message");
        String user = data.get("user");
        if (kind == null || text == null
                || !Objects.equals(user, AppBridge.signedInUser(this))) {
            return;
        }
        NotificationManagerCompat manager = NotificationManagerCompat.from(this);
        boolean permitted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        if (!permitted || !manager.areNotificationsEnabled()) {
            return;
        }
        manager.createNotificationChannel(new NotificationChannel(CHANNEL,
                getString(R.string.channel_updates), NotificationManager.IMPORTANCE_HIGH));

        int id;
        try {
            id = Integer.parseInt(Objects.requireNonNull(data.get("id")));
        } catch (RuntimeException e) {
            id = (int) System.currentTimeMillis();
        }
        Intent open = new Intent(this, MainActivity.class)
                .putExtra(EXTRA_KIND, kind)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(this, id, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        // Used on lock screens that hide sensitive content, as messages can name patients.
        Notification publicVersion = builder()
                .setContentTitle(getString(R.string.app_name))
                .setContentText(getString(R.string.notification_hidden))
                .build();

        manager.notify(id, builder()
                .setContentTitle(getString(title(kind)))
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setPublicVersion(publicVersion)
                .build());
    }

    private NotificationCompat.Builder builder() {
        return new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_notification)
                .setColor(getColor(R.color.notification));
    }

    private static int title(String kind) {
        switch (kind) {
            case "appointment_booked":
                return R.string.title_appointment_booked;
            case "appointment_status":
                return R.string.title_appointment_status;
            case "medikit_requested":
                return R.string.title_medikit_requested;
            case "medikit_provided":
                return R.string.title_medikit_provided;
            default:
                return R.string.app_name;
        }
    }
}
