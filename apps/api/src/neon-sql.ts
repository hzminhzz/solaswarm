import { Data } from "effect";

export class NeonSqlError extends Data.TaggedError("NeonSqlError")<{
  readonly message: string;
  readonly code?: string;
  readonly status?: number;
  readonly cause?: unknown;
}> {}

export interface NeonSqlQuery {
  readonly query: string;
  readonly params?: ReadonlyArray<unknown>;
}

export interface NeonSqlClient {
  readonly query: (
    sql: string,
    params?: ReadonlyArray<unknown>,
  ) => Promise<ReadonlyArray<Record<string, unknown>>>;
  readonly transaction: (
    queries: ReadonlyArray<NeonSqlQuery>,
  ) => Promise<ReadonlyArray<ReadonlyArray<Record<string, unknown>>>>;
}

interface NeonHttpErrorBody {
  readonly message?: unknown;
  readonly code?: unknown;
  readonly detail?: unknown;
}

interface NeonSingleQueryResponse {
  readonly rows?: unknown;
}

interface NeonBatchResultEntry {
  readonly rows?: unknown;
}

interface NeonBatchQueryResponse {
  readonly results?: unknown;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function sanitizeErrorText(text: string, secrets: ReadonlyArray<string>): string {
  let out = text;
  for (const secret of secrets) {
    if (secret.length > 0 && out.includes(secret)) {
      out = out.replaceAll(secret, "[redacted]");
    }
  }
  return out;
}

function sanitizeCause(cause: unknown, secrets: ReadonlyArray<string>): string {
  const raw =
    cause instanceof Error
      ? `${cause.name}: ${cause.message}`
      : typeof cause === "string"
        ? cause
        : String(cause);
  return sanitizeErrorText(raw, secrets);
}

interface ParsedNeonConnection {
  readonly endpoint: string;
  readonly secrets: ReadonlyArray<string>;
}

function parseNeonConnection(connectionString: string): ParsedNeonConnection {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    throw new NeonSqlError({
      message: "Invalid Neon PostgreSQL connection string",
    });
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new NeonSqlError({
      message: `Invalid Neon PostgreSQL protocol: expected postgres: or postgresql:, got ${parsed.protocol}`,
    });
  }

  const hostname = parsed.hostname.trim();
  if (hostname.length === 0) {
    throw new NeonSqlError({
      message: "Invalid Neon PostgreSQL connection string: hostname is required",
    });
  }

  const secretSet = new Set<string>();
  if (connectionString.length > 0) {
    secretSet.add(connectionString);
  }
  if (parsed.password.length > 0) {
    secretSet.add(parsed.password);
    const decodedPassword = safeDecode(parsed.password);
    if (decodedPassword.length > 0) {
      secretSet.add(decodedPassword);
    }
  }
  const secrets = [...secretSet].sort((a, b) => b.length - a.length);

  return {
    endpoint: `https://${hostname}/sql`,
    secrets,
  };
}

function normalizeRows(rows: unknown): ReadonlyArray<Record<string, unknown>> {
  if (!Array.isArray(rows)) {
    return [];
  }
  return rows as ReadonlyArray<Record<string, unknown>>;
}

export function makeNeonHttpSqlClient(
  connectionString: string,
  fetchImpl: typeof fetch = globalThis.fetch,
): NeonSqlClient {
  const { endpoint, secrets } = parseNeonConnection(connectionString);

  const postSql = async <T>(body: unknown): Promise<T> => {
    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Neon-Connection-String": connectionString,
          "Neon-Array-Mode": "false",
          "Neon-Raw-Text-Output": "false",
        },
        body: JSON.stringify(body),
      });
    } catch (cause) {
      const rawMessage =
        cause instanceof Error ? cause.message : "Neon SQL HTTP transport error";
      throw new NeonSqlError({
        message: sanitizeErrorText(rawMessage, secrets),
        cause: sanitizeCause(cause, secrets),
      });
    }

    if (!response.ok) {
      let message = `Neon SQL HTTP request failed with status ${response.status}`;
      let code: string | undefined;

      try {
        const rawText = await response.text();
        if (rawText.trim().length > 0) {
          try {
            const parsed = JSON.parse(rawText) as NeonHttpErrorBody;
            const parsedMessage =
              typeof parsed.message === "string" && parsed.message.trim().length > 0
                ? parsed.message.trim()
                : null;
            const parsedDetail =
              typeof parsed.detail === "string" && parsed.detail.trim().length > 0
                ? parsed.detail.trim()
                : null;
            if (typeof parsed.code === "string" && parsed.code.trim().length > 0) {
              code = parsed.code.trim();
            }
            if (parsedMessage && parsedDetail) {
              message = `${parsedMessage}: ${parsedDetail}`;
            } else if (parsedMessage) {
              message = parsedMessage;
            } else if (parsedDetail) {
              message = parsedDetail;
            }
          } catch {
            message = rawText.trim().slice(0, 500);
          }
        }
      } catch {
        // Keep status-based fallback message.
      }

      throw new NeonSqlError({
        message: sanitizeErrorText(message, secrets),
        ...(code !== undefined ? { code } : {}),
        status: response.status,
      });
    }

    try {
      return (await response.json()) as T;
    } catch (cause) {
      throw new NeonSqlError({
        message: "Failed to parse Neon SQL HTTP JSON response",
        status: response.status,
        cause: sanitizeCause(cause, secrets),
      });
    }
  };

  return {
    query: async (sql, params) => {
      const json = await postSql<NeonSingleQueryResponse>({
        query: sql,
        params: params ?? [],
      });
      return normalizeRows(json?.rows);
    },
    transaction: async (queries) => {
      if (queries.length === 0) {
        return [];
      }
      const json = await postSql<NeonBatchQueryResponse>({
        queries: queries.map((item) => ({
          query: item.query,
          params: item.params ?? [],
        })),
      });
      if (!Array.isArray(json?.results)) {
        return [];
      }
      return (json.results as ReadonlyArray<NeonBatchResultEntry | null | undefined>).map(
        (result) => normalizeRows(result?.rows),
      );
    },
  };
}
