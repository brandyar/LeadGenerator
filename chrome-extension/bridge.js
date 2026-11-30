/**
 * MapLead Cloud - Domain-Scoped Web App Bridge
 *
 * Injected exclusively on the deployed MapLead Cloud origin (configured at download time).
 * Allows the web dashboard to detect the installed extension and perform one-click pairing
 * without exposing any stored sync tokens back to web pages.
 */

(() => {
  const PAGE_ORIGIN = window.location.origin;

  window.addEventListener("message", (event) => {
    if (event.source !== window || event.origin !== PAGE_ORIGIN) return;
    const data = event.data;
    if (!data || typeof data !== "object") return;

    if (data.type === "MAPLEAD_EXT_PING") {
      chrome.runtime.sendMessage({ action: "CLOUD_GET_STATUS" }, (response) => {
        if (chrome.runtime.lastError || !response) return;
        window.postMessage(
          {
            type: "MAPLEAD_EXT_PONG",
            installed: true,
            connected: Boolean(response.connected),
            userEmail: response.userEmail || null,
            version: response.version || "1.0.0"
          },
          PAGE_ORIGIN
        );
      });
      return;
    }

    if (data.type === "MAPLEAD_EXT_PAIR") {
      const syncToken = typeof data.syncToken === "string" ? data.syncToken.trim() : "";
      const userEmail = typeof data.userEmail === "string" ? data.userEmail.trim() : "";
      const userName = typeof data.userName === "string" ? data.userName.trim() : "";
      const requestId = typeof data.requestId === "string" ? data.requestId : "";

      if (!/^mlk_[A-Za-z0-9_-]{16,128}$/.test(syncToken)) {
        window.postMessage(
          {
            type: "MAPLEAD_EXT_PAIRED",
            requestId,
            ok: false,
            error: "Invalid sync token format."
          },
          PAGE_ORIGIN
        );
        return;
      }

      chrome.runtime.sendMessage(
        {
          action: "CLOUD_PAIR",
          apiBaseUrl: PAGE_ORIGIN,
          syncToken,
          userEmail,
          userName
        },
        (response) => {
          const errMsg = chrome.runtime.lastError?.message || response?.error || null;
          window.postMessage(
            {
              type: "MAPLEAD_EXT_PAIRED",
              requestId,
              ok: Boolean(response?.ok && !errMsg),
              userEmail: response?.userEmail || userEmail,
              error: errMsg
            },
            PAGE_ORIGIN
          );
        }
      );
    }
  });

  // Notify an already-loaded dashboard page that the extension bridge is ready
  chrome.runtime.sendMessage({ action: "CLOUD_GET_STATUS" }, (response) => {
    if (chrome.runtime.lastError || !response) return;
    window.postMessage(
      {
        type: "MAPLEAD_EXT_PONG",
        installed: true,
        connected: Boolean(response.connected),
        userEmail: response.userEmail || null,
        version: response.version || "1.0.0"
      },
      PAGE_ORIGIN
    );
  });
})();
