import fs from "node:fs";
import path from "node:path";

// Load .env (Node 20.12+/22 built-in). Secrets for connectors do NOT go here:
// they live in the encrypted vault (see vault.ts). .env only holds the vault
// key, bind address and non-secret settings.
if (fs.existsSync(".env")) process.loadEnvFile(".env");

const env = (k: string, d = "") => process.env[k] ?? d;

export const ROOT = process.cwd();
export const DATA_DIR = path.resolve(env("OPS_DATA_DIR", "data"));

export const config = {
  host: env("OPS_HOST", "127.0.0.1"), // local-only by default
  port: Number(env("OPS_PORT", "8787")),
  dataDir: DATA_DIR,
  logsDir: path.join(DATA_DIR, "logs"),
  reportsDir: path.join(DATA_DIR, "reports"),
  docsDir: path.resolve(env("OPS_DOCS_DIR", path.join(ROOT, "..", "documentation"))),
  scriptsDir: path.join(ROOT, "scripts", "powershell"),
  vaultFile: path.join(DATA_DIR, "vault.enc.json"),
  vaultKey: env("OPS_VAULT_KEY"), // 64 hex chars (32 bytes). Generate: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  // Only this account may sign in to the dashboard.
  adminUpn: env("OPS_ADMIN_UPN", "jbuck@xitsolutions.com").toLowerCase(),
  entra: {
    tenantId: env("ENTRA_TENANT_ID"),
    clientId: env("ENTRA_CLIENT_ID"),
    redirectUri: env("ENTRA_REDIRECT_URI", "http://localhost:8787/auth/callback"),
  },
  // Business hours used by the approval policy (server reboots etc.)
  businessHours: { start: Number(env("OPS_BH_START", "7")), end: Number(env("OPS_BH_END", "18")), tz: env("OPS_TZ", "America/New_York") },
  model: env("OPS_MODEL", "claude-opus-5-5"),
  // Dev mode skips Entra sign-in ONLY when bound to loopback.
  devNoAuth: env("OPS_DEV_NO_AUTH") === "1",
};

for (const d of [config.dataDir, config.logsDir, config.reportsDir]) fs.mkdirSync(d, { recursive: true });
