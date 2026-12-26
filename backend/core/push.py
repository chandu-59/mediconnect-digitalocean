"""Sends notifications to the Android and iOS apps through Firebase Cloud Messaging.

Does nothing until FIREBASE_CREDENTIALS_BASE64 holds a base64-encoded service account key.
"""
import base64
import json
import logging
import threading
from functools import lru_cache

from django.conf import settings
from django.db import connection, transaction

from .models import DeviceToken

logger = logging.getLogger(__name__)

SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
SEND_URL = "https://fcm.googleapis.com/v1/projects/{}/messages:send"
TIMEOUT_SECONDS = 10


@lru_cache(maxsize=1)
def _firebase(encoded_key):
    from google.auth.transport.requests import AuthorizedSession
    from google.oauth2 import service_account

    info = json.loads(base64.b64decode(encoded_key))
    credentials = service_account.Credentials.from_service_account_info(info, scopes=[SCOPE])
    return AuthorizedSession(credentials), SEND_URL.format(info["project_id"])


def push_notification(notification):
    """Queues a push to the recipient's phones once the current transaction commits."""
    if not settings.FIREBASE_CREDENTIALS_BASE64 or not notification.recipient.is_active:
        return
    data = {
        "id": str(notification.pk),
        "kind": notification.kind,
        "message": notification.message,
        # The app drops the message unless this user is the one signed in on the phone.
        "user": str(notification.recipient_id),
    }
    user_id = notification.recipient_id

    def start():
        # Sent in the background so a slow Firebase never delays the request.
        threading.Thread(target=_send_in_thread, args=(user_id, data), daemon=True).start()

    transaction.on_commit(start)


def _send_in_thread(user_id, data):
    try:
        send_to_user(user_id, data)
    finally:
        connection.close()


def send_to_user(user_id, data):
    try:
        tokens = list(DeviceToken.objects.filter(user_id=user_id).values_list("token", flat=True))
        if not tokens:
            return
        session, url = _firebase(settings.FIREBASE_CREDENTIALS_BASE64)
        for token in tokens:
            if token.startswith("ios:"):
                # iOS can display alerts while the app is closed. Keep patient details
                # and account identifiers out of the entire APNs payload.
                message = {
                    "token": token[4:],
                    "notification": {"title": "MediConnect", "body": "Open the app to see your update."},
                    "apns": {
                        "headers": {"apns-push-type": "alert", "apns-priority": "10"},
                        "payload": {"aps": {"sound": "default"}},
                    },
                }
            else:
                message = {"fid": token, "data": data, "android": {"priority": "HIGH"}}
            response = session.post(url, json={"message": message}, timeout=TIMEOUT_SECONDS)
            if response.status_code == 404:
                # The app was uninstalled or Firebase replaced its ID.
                DeviceToken.objects.filter(token=token).delete()
            elif not response.ok:
                logger.warning(
                    "Push failed for user %s: %s %s", user_id, response.status_code, response.text[:300]
                )
    except Exception:
        logger.exception("Push failed for user %s", user_id)
