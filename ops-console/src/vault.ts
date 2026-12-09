import crypto from "node:crypto";
import fs from "node:fs";
import { config } from "./config.js";

/**
 * Admin credential manager (local phase).
 * - AES-256-GCM, one IV per secret, key from OPS_VAULT_KEY (never stored on disk next to the vault).
 * - Values are never returned to the browser; the API only exposes masked metadata.
 * - Every read is audited (who/when/which secret), never the value.
 * Hosted phase: swap this module for Azure Key Vault (same interface).
 */

export interface SecretMeta {
  name: string; // e.g. "ninjaone.clientSecret"
  service: string; // e.g. "ninjaone"
  account?: string; // which account/tenant it belongs to
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
}

interface Stored extends SecretMeta { iv: string; tag: string; data: string }
interface VaultFile { version: 1; secrets: Record<string, Stored>; audit: { at: string; name: string; action: string; by: string }[] }

function key(): Buffer {
  if (!/^[0-9a-f]{64}$/i.test(config.vaultKey)) {
    throw new Error("OPS_VAULT_KEY missing or not 64 hex chars. See .env.example.");
  }
  return Buffer.from(config.vaultKey, "hex");
}

function load(): VaultFile {
  if (!fs.existsSync(config.vaultFile)) return { version: 1, secrets: {}, audit: [] };
  return JSON.parse(fs.readFileSync(config.vaultFile, "utf8"));
}

function save(v: VaultFile) {
  v.audit = v.audit.slice(-5000);
  fs.writeFileSync(config.vaultFile, JSON.stringify(v, null, 2), { mode: 0o600 });
}

export const vault = {
  set(name: string, value: string, service: string, account: string | undefined, by: string) {
    const v = load();
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
    c.setAAD(Buffer.from(name));
    const data = Buffer.concat([c.update(value, "utf8"), c.final()]);
    const now = new Date().toISOString();
    v.secrets[name] = {
      name, service, account,
      createdAt: v.secrets[name]?.createdAt ?? now, updatedAt: now,
      iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64"),
    };
    v.audit.push({ at: now, name, action: "set", by });
    save(v);
  },

  /** Server-side only. Never send the result to the browser or to the model. */
  get(name: string, by = "system"): string | undefined {
    const v = load();
    const s = v.secrets[name];
    if (!s) return undefined;
    const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(s.iv, "base64"));
    d.setAAD(Buffer.from(name));
    d.setAuthTag(Buffer.from(s.tag, "base64"));
    const out = Buffer.concat([d.update(Buffer.from(s.data, "base64")), d.final()]).toString("utf8");
    s.lastUsedAt = new Date().toISOString();
    v.audit.push({ at: s.lastUsedAt, name, action: "read", by });
    save(v);
    return out;
  },

  has(name: string) { return !!load().secrets[name]; },

  remove(name: string, by: string) {
    const v = load();
    delete v.secrets[name];
    v.audit.push({ at: new Date().toISOString(), name, action: "delete", by });
    save(v);
  },

  list(): (SecretMeta & { masked: string })[] {
    return Object.values(load().secrets).map(({ iv, tag, data, ...meta }) => ({ ...meta, masked: "••••••••" }));
  },

  audit(limit = 200) { return load().audit.slice(-limit).reverse(); },
};
