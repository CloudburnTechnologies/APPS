import { vault } from "../vault.js";
import { registerSecretForRedaction } from "../tasklog.js";

/**
 * ScreenConnect has two levels:
 *  - Launch (default): only screenconnect.baseUrl. The Connectors card opens your
 *    ScreenConnect web page in your own browser, where you are already signed in.
 *    Commands on machines go through NinjaOne instead.
 *  - Automation (optional): the API below, for sc_* agent tools.
 *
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
  if (!ext || !secret) throw new Error("ScreenConnect automation is not set up (launch-only). Use NinjaOne to run commands, or add the optional RESTful API Manager values on the ScreenConnect card.");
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
  isConfigured: () => vault.has("screenconnect.baseUrl") || screenconnect.apiReady(),
  apiReady: () => vault.has("screenconnect.extensionUrl") && vault.has("screenconnect.secret"),
  consoleUrl: () => vault.get("screenconnect.baseUrl"),
  async test() {
    if (screenconnect.apiReady()) return call("GetSessionsByFilter", ["SessionType = 'Access'"]).then(() => true);
    const url = vault.get("screenconnect.baseUrl");
    if (!url) throw new Error("Enter your ScreenConnect web address on the ScreenConnect card");
    const r = await fetch(url, { redirect: "follow" }).catch((e: Error) => { throw new Error(`Could not reach ${url}: ${e.message}`); });
    if (r.status >= 500) throw new Error(`${url} answered ${r.status}`);
    return true;
  },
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
