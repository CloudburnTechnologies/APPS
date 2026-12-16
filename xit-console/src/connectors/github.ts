import { vault } from "../vault.js";
import { registerSecretForRedaction } from "../tasklog.js";

/** GitHub REST with a fine-grained PAT (read: metadata, actions, security events). Vault: github.token, github.org */
async function call<T = any>(path: string): Promise<T> {
  const t = vault.get("github.token", "github");
  if (!t) throw new Error("GitHub not connected: add a personal access token on the GitHub card (Connectors tab)");
  registerSecretForRedaction(t);
  const r = await fetch(`https://api.github.com${path}`, { headers: { authorization: `Bearer ${t}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": "xit-console-app" } });
  if (!r.ok) throw new Error(`GitHub ${path} -> ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json() as Promise<T>;
}
const org = () => vault.get("github.org") ?? "cloudburntechnologies";

export const github = {
  isConfigured: () => vault.has("github.token"),
  test: async () => { await call("/user"); return true; },
  repos: () => call<any[]>(`/orgs/${org()}/repos?per_page=100&sort=pushed`).then(r => r.map(x => ({ name: x.full_name, private: x.private, pushed: x.pushed_at, open_issues: x.open_issues_count }))),
  failedRuns: (repo: string) => call<any>(`/repos/${repo}/actions/runs?status=failure&per_page=10`).then(r => r.workflow_runs.map((w: any) => ({ name: w.name, branch: w.head_branch, at: w.created_at, url: w.html_url }))),
  dependabotAlerts: () => call<any[]>(`/orgs/${org()}/dependabot/alerts?state=open&per_page=100`).then(r => r.map(a => ({ repo: a.repository?.full_name, severity: a.security_advisory?.severity, package: a.dependency?.package?.name, summary: a.security_advisory?.summary }))),
};
