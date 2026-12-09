import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeNeonHttpSqlClient } from "../apps/api/src/neon-sql.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SCHEMA_PATH = path.resolve(__dirname, "../apps/api/sql/neon-schema.sql");

function matchDollarQuoteTag(sql: string, index: number): string | null {
  if (sql[index] !== "$") return null;
  let j = index + 1;
  if (j < sql.length && sql[j] === "$") {
    return "$$";
  }
  if (j < sql.length && /[A-Za-z_]/.test(sql[j]!)) {
    j++;
    while (j < sql.length && /[A-Za-z0-9_]/.test(sql[j]!)) {
      j++;
    }
    if (j < sql.length && sql[j] === "$") {
      return sql.slice(index, j + 1);
    }
  }
  return null;
}

function stripLeadingComments(statement: string): string {
  let i = 0;
  const n = statement.length;
  while (i < n) {
    while (i < n && /\s/.test(statement[i]!)) i++;
    if (statement[i] === "-" && statement[i + 1] === "-") {
      i += 2;
      while (i < n && statement[i] !== "\n") i++;
      continue;
    }
    if (statement[i] === "/" && statement[i + 1] === "*") {
      i += 2;
      let depth = 1;
      while (i < n && depth > 0) {
        if (statement[i] === "/" && statement[i + 1] === "*") {
          depth++;
          i += 2;
        } else if (statement[i] === "*" && statement[i + 1] === "/") {
          depth--;
          i += 2;
        } else {
          i++;
        }
      }
      continue;
    }
    break;
  }
  return statement.slice(i).trim();
}

export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let start = 0;
  let i = 0;
  const n = sql.length;

  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let blockCommentDepth = 0;
  let dollarTag: string | null = null;

  while (i < n) {
    const ch = sql[i]!;
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
      }
      i++;
      continue;
    }

    if (blockCommentDepth > 0) {
      if (ch === "/" && next === "*") {
        blockCommentDepth++;
        i += 2;
      } else if (ch === "*" && next === "/") {
        blockCommentDepth--;
        i += 2;
      } else {
        i++;
      }
      continue;
    }

    if (dollarTag !== null) {
      if (ch === "$" && sql.startsWith(dollarTag, i)) {
        i += dollarTag.length;
        dollarTag = null;
      } else {
        i++;
      }
      continue;
    }

    if (inSingleQuote) {
      if (ch === "'") {
        if (next === "'") {
          i += 2;
        } else {
          inSingleQuote = false;
          i++;
        }
      } else {
        i++;
      }
      continue;
    }

    if (inDoubleQuote) {
      if (ch === '"') {
        if (next === '"') {
          i += 2;
        } else {
          inDoubleQuote = false;
          i++;
        }
      } else {
        i++;
      }
      continue;
    }

    if (ch === "-" && next === "-") {
      inLineComment = true;
      i += 2;
      continue;
    }

    if (ch === "/" && next === "*") {
      blockCommentDepth = 1;
      i += 2;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      i++;
      continue;
    }

    if (ch === '"') {
      inDoubleQuote = true;
      i++;
      continue;
    }

    if (ch === "$") {
      const tag = matchDollarQuoteTag(sql, i);
      if (tag !== null) {
        dollarTag = tag;
        i += tag.length;
        continue;
      }
    }

    if (ch === ";") {
      const candidate = stripLeadingComments(sql.slice(start, i));
      if (candidate.length > 0) {
        statements.push(candidate);
      }
      start = i + 1;
      i++;
      continue;
    }

    i++;
  }

  if (inSingleQuote || inDoubleQuote || blockCommentDepth > 0 || dollarTag !== null) {
    throw new Error("Unterminated SQL literal, comment, or dollar-quoted block in schema file");
  }

  const tail = stripLeadingComments(sql.slice(start));
  if (tail.length > 0) {
    statements.push(tail);
  }

  return statements;
}

function summarizeStatement(stmt: string): string {
  const firstLine = stmt
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith("--"));
  const text = (firstLine ?? stmt).replace(/\s+/g, " ").trim();
  return text.length > 96 ? `${text.slice(0, 93)}...` : text;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const schemaFlagIdx = args.indexOf("--schema");
  const schemaPath =
    schemaFlagIdx >= 0 && args[schemaFlagIdx + 1]
      ? path.resolve(process.cwd(), args[schemaFlagIdx + 1]!)
      : DEFAULT_SCHEMA_PATH;

  if (!fs.existsSync(schemaPath)) {
    console.error(`Schema file not found: ${schemaPath}`);
    process.exit(1);
  }

  const rawSql = fs.readFileSync(schemaPath, "utf8");
  const statements = splitSqlStatements(rawSql);

  if (statements.length === 0) {
    console.error(`No SQL statements parsed from ${schemaPath}`);
    process.exit(1);
  }

  if (dryRun) {
    console.log(`[dry-run] Schema: ${schemaPath}`);
    console.log(`[dry-run] Parsed ${statements.length} top-level SQL statements:`);
    for (let idx = 0; idx < statements.length; idx++) {
      console.log(`  [${String(idx + 1).padStart(2, "0")}/${statements.length}] ${summarizeStatement(statements[idx]!)}`);
    }
    return;
  }

  const connectionString = process.env.NEON_DATABASE_URL?.trim();
  if (!connectionString) {
    console.error(
      "Missing NEON_DATABASE_URL environment variable. Export NEON_DATABASE_URL or pass --dry-run to validate parsing.",
    );
    process.exit(1);
  }

  const client = makeNeonHttpSqlClient(connectionString);
  console.log(`Applying ${statements.length} idempotent SQL statements from ${schemaPath}...`);

  for (let idx = 0; idx < statements.length; idx++) {
    const stmt = statements[idx]!;
    const summary = summarizeStatement(stmt);
    await client.query(stmt);
    console.log(`  [${String(idx + 1).padStart(2, "0")}/${statements.length}] OK: ${summary}`);
  }

  const tables = await client.query(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public'
       AND table_name IN ('pit_crucible_observations', 'wallets', 'proof_wall_entries')
     ORDER BY table_name`,
  );
  const views = await client.query(
    `SELECT table_name
     FROM information_schema.views
     WHERE table_schema = 'public'
       AND table_name IN ('v_proven_wallet_leaderboard', 'v_daily_token_flows')
     ORDER BY table_name`,
  );
  const triggers = await client.query(
    `SELECT t.tgname AS trigger_name, p.proname AS function_name, c.relname AS table_name
     FROM pg_trigger t
     JOIN pg_class c ON c.oid = t.tgrelid
     JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE NOT t.tgisinternal
       AND p.proname IN (
         'solaswarm_pit_crucible_write_once',
         'solaswarm_pit_crucible_no_delete',
         'solaswarm_proof_wall_write_once',
         'solaswarm_proof_wall_no_delete'
       )
     ORDER BY t.tgname`,
  );

  const tableNames = new Set(tables.map((r) => String(r.table_name)));
  const viewNames = new Set(views.map((r) => String(r.table_name)));
  const funcNames = new Set(triggers.map((r) => String(r.function_name)));

  const missing: string[] = [];
  if (!tableNames.has("pit_crucible_observations")) missing.push("table:pit_crucible_observations");
  if (!viewNames.has("v_proven_wallet_leaderboard")) missing.push("view:v_proven_wallet_leaderboard");
  if (!funcNames.has("solaswarm_pit_crucible_write_once")) {
    missing.push("trigger_fn:solaswarm_pit_crucible_write_once");
  }

  console.log("Verification:");
  console.log(`  Tables:   ${[...tableNames].join(", ") || "(none)"}`);
  console.log(`  Views:    ${[...viewNames].join(", ") || "(none)"}`);
  console.log(
    `  Triggers: ${triggers.map((r) => `${String(r.trigger_name)}->${String(r.function_name)}`).join(", ") || "(none)"}`,
  );

  if (missing.length > 0) {
    console.error(`Schema verification failed; missing: ${missing.join(", ")}`);
    process.exit(1);
  }

  console.log("Neon schema applied and verified.");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
