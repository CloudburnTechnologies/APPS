/**
 * Store a secret from the terminal without it landing in shell history:
 *   npm run vault:set -- ninjaone.clientSecret [account]
 * The value is read from a hidden prompt.
 */
import readline from "node:readline";
import { vault } from "../vault.js";

const [name, account] = process.argv.slice(2);
if (!name || !/^[a-z0-9]+\.[A-Za-z0-9_.-]+$/.test(name)) { console.error("usage: npm run vault:set -- service.key [account]"); process.exit(1); }

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
(rl as any)._writeToOutput = (s: string) => { if (s.includes("Value")) process.stdout.write(s); };
rl.question(`Value for ${name}: `, (value) => {
  rl.close(); process.stdout.write("\n");
  vault.set(name, value.trim(), name.split(".")[0], account, "cli");
  console.log(`saved ${name}`);
});
