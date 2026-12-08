import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function ensureDevCoinGeckoEnv(): void {
  if (typeof process === "undefined") {
    return;
  }
  if (process.env.NODE_ENV === "production") {
    return;
  }
  const existing = process.env.COINGECKO_API_KEY;
  if (typeof existing === "string" && existing.trim().length > 0) {
    return;
  }

  try {
    const home = os.homedir();
    if (!home) {
      return;
    }
    const configPath = path.join(home, ".config", "coingecko-cli", "config.yaml");
    const raw = fs.readFileSync(configPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const match = /^\s*api_key\s*:\s*(.+?)\s*$/.exec(line);
      if (!match?.[1]) {
        continue;
      }
      let value = match[1].trim();
      const commentIdx = value.indexOf(" #");
      if (commentIdx >= 0) {
        value = value.slice(0, commentIdx).trim();
      }
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1).trim();
      }
      if (value.length > 0) {
        process.env.COINGECKO_API_KEY = value;
        return;
      }
    }
  } catch {
    // Dev CLI config absent or unreadable; leave env unset without logging.
  }
}
