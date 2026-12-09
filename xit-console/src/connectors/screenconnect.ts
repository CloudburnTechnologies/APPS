import { vault } from "../vault.js";
import { registerSecretForRedaction } from "../tasklog.js";

/**
 * ConnectWise ScreenConnect via the "RESTful API Manager" extension
 * (server 22.3+). Install the extension, set RESTfulAuthenticationSecret,
 * then store in the vault:
 *   screenconnect.baseUrl      e.g. https://support.example.com
 *   screenconnect.extensionUrl e.g. https://support.example.com/App_Extensions/<extension-guid>
 *   screenconnect.secret       the RESTfulAuthenticationSecret value
 * Requests carry the secret in the CTRLAuthHeader header; writes are POSTs with a
 * positional JSON array body. SendCommandToSession runs a backstage command on
 * the guest; output comes back in the session's event history, not the response.
 */

async function call(method: string, args: unknown[]) {
  const ext = vault.get("screenconnect.extensionUrl", "screenconnect");
  const secret = vault.get("screenconnect.secret", "screenconnect");
  const origin = vault.get("screenconnect.baseUrl", "screenconnect");
  if (!ext || !secret) throw new Error("ScreenConnect not connected: set screenconnect.extensionUrl and screenconnect.secret");
  registerSecretForRedaction(secret);
  const r = await fetch(`${ext.replace(/\/$/, "")}/Service.ashx/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json", CTRLAuthHeader: secret, ...(origin ? { Origin: origin } : {}) },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`ScreenConnect ${method} -> ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const t = await r.text();
  try { return JSON.parse(t); } catch { return t; }
}

export const screenconnect = {
  isConfigured: () => vault.has("screenconnect.extensionUrl") && vault.has("screenconnect.secret"),
  test: () => call("GetSessionsByFilter", ["SessionType = 'Access'"]).then(() => true),
  listAccessSessions: (filter = "SessionType = 'Access'") => call("GetSessionsByFilter", [filter]),
  getSessionDetails: (sessionId: string) => call("GetSessionDetailsBySessionID", [sessionId]),
  sendCommand: (sessionId: string, command: string) => call("SendCommandToSession", [sessionId, command]),
};

/**
 * Splashtop: no general-purpose public command API for MSP use. The console
 * only builds a deep link to start a session the technician drives manually.
 */
export const splashtop = {
  // Opens the Splashtop web console; the technician starts the session by hand.
  consoleUrl: () => vault.get("splashtop.consoleUrl") ?? "https://my.splashtop.com/",
};
