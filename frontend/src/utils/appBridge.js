// Talks to the MediConnect Android app, which injects window.mediconnectApp.
// In a normal browser this does nothing.
import { Api } from "../api/api";
import { createLogger } from "./logger";

const TOKEN_KEY = "pushToken";
const log = createLogger("app");

export function syncAppSession(userId) {
  const bridge = window.mediconnectApp;
  if (!bridge) return;

  // The app replies to a signed-in session with this phone's push token.
  bridge.onmessage = (event) => {
    const { pushToken } = JSON.parse(event.data);
    localStorage.setItem(TOKEN_KEY, pushToken);
    Api.registerDevice(pushToken).catch((error) => log.warn("Push registration failed", error));
  };
  bridge.postMessage(JSON.stringify({ userId }));

  const token = localStorage.getItem(TOKEN_KEY);
  if (userId === null && token) {
    Api.unregisterDevice(token)
      .then(() => localStorage.removeItem(TOKEN_KEY))
      .catch((error) => log.warn("Push unregistration failed", error));
  }
}
