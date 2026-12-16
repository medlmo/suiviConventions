import { postgresErrorCode } from "./database-errors.ts";
import { DocumentSecurityError, type DocumentRejectionReason } from "./document-security-errors.ts";

const ERROR_TYPES = new Set([
  "Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError",
  "URIError", "AggregateError", "ZodError", "DocumentSecurityError",
  "ObjectNotFoundError", "InvalidDocumentError", "AbortError",
]);
const SYSTEM_CODES = new Set([
  "ENOENT", "EACCES", "EPERM", "ENOSPC", "EMFILE", "EADDRINUSE",
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EPIPE", "ENOTFOUND",
  "EAI_AGAIN", "ERR_STREAM_PREMATURE_CLOSE", "ERR_HTTP_HEADERS_SENT",
]);

const DATABASE_SEVERITIES = new Set(["DEBUG", "LOG", "INFO", "NOTICE", "WARNING", "ERROR", "FATAL", "PANIC"]);
const DATABASE_MESSAGE_CLASSES = new Set(["08", "53", "57"]);
const SAFE_DATABASE_MESSAGES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^terminating connection due to administrator command\b/i, "terminating connection due to administrator command"],
  [/^terminating connection due to crash of another server process\b/i, "terminating connection due to crash of another server process"],
  [/^the database system is starting up\b/i, "the database system is starting up"],
  [/^the database system is shutting down\b/i, "the database system is shutting down"],
  [/^the database system is in recovery mode\b/i, "the database system is in recovery mode"],
  [/^the database system is not yet accepting connections\b/i, "the database system is not yet accepting connections"],
  [/^canceling statement due to statement timeout\b/i, "canceling statement due to statement timeout"],
  [/^canceling statement due to user request\b/i, "canceling statement due to user request"],
  [/^terminating connection due to idle(?:-in-transaction| in transaction| session) timeout\b/i, "terminating connection due to idle timeout"],
  [/^invalid frontend message type\b/i, "invalid frontend message type"],
  [/^invalid length of startup packet\b/i, "invalid length of startup packet"],
  [/^invalid startup packet layout\b/i, "invalid startup packet layout"],
  [/^incomplete startup packet\b/i, "incomplete startup packet"],
  [/^unexpected EOF (?:on client connection|within message length word)\b/i, "unexpected EOF on connection"],
  [/^(?:sorry, )?too many clients already\b/i, "too many clients already"],
  [/^too many connections for (?:role|database)\b/i, "too many connections for role or database"],
  [/^remaining connection slots are reserved\b/i, "remaining connection slots are reserved"],
  [/^out of memory\b/i, "out of memory"],
  [/^(?:no space left on device\b|could not [^\r\n]*: no space left on device\b)/i, "no space left on device"],
];

export type SafeErrorFields = {
  errorType: string;
  reasonCode?: DocumentRejectionReason;
  databaseCode?: string;
  databaseRelation?: string;
  databaseRoutine?: string;
  databaseSeverity?: string;
  databaseConstraint?: string;
  databaseMessage?: string;
  systemCode?: string;
};

function databaseIdentifier(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z_][a-z0-9_$.-]{0,62}$/i.test(value) ? value : undefined;
}

// Even protocol messages can contain SQL, connection parameters or server names.
// Reconstruct recognized messages from fixed text and safe placeholders only.
function safeDatabaseMessage(message: string): string | undefined {
  const normalized = message.slice(0, 2048).replace(/\s+/g, " ").trim();
  const bind = /^bind message supplies (\d{1,6}) parameters?, but prepared statement .+? requires (\d{1,6})\b/i.exec(normalized);
  if (bind) return `bind message supplies ${bind[1]} parameters, but prepared statement [redacted] requires ${bind[2]}`;

  const startup = /^unsupported startup parameter(?: in options)?\b/i.exec(normalized);
  if (startup) {
    const option = /:\s*"?(options|timezone|application_name)"?\s*$/i.exec(normalized)?.[1];
    return option ? `unsupported startup parameter: ${option.toLowerCase()}` : "unsupported startup parameter";
  }
  return SAFE_DATABASE_MESSAGES.find(([pattern]) => pattern.test(normalized))?.[1];
}

/** Allowlist only: exclude raw messages, stacks, SQL, paths and tool output. */
export function safeErrorFields(error: unknown): SafeErrorFields {
  const name = error instanceof Error ? error.name : undefined;
  const fields: SafeErrorFields = {
    errorType: name && ERROR_TYPES.has(name) ? name : error instanceof Error ? "Error" : "UnknownError",
  };
  const databaseCode = postgresErrorCode(error);
  if (databaseCode && /^[0-9A-Z]{5}$/.test(databaseCode) && !SYSTEM_CODES.has(databaseCode)) {
    fields.databaseCode = databaseCode;
  }
  let current = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    if (current instanceof DocumentSecurityError && current.reasonCode) {
      fields.reasonCode ??= current.reasonCode;
    }
    const { code, cause, message, routine, severity, constraint } = current as {
      code?: unknown;
      cause?: unknown;
      message?: unknown;
      routine?: unknown;
      severity?: unknown;
      constraint?: unknown;
    };
    if (typeof code === "string" && SYSTEM_CODES.has(code)) {
      fields.systemCode ??= code;
    }
    if (fields.databaseCode && code === fields.databaseCode) {
      const safeRoutine = databaseIdentifier(routine);
      const safeConstraint = databaseIdentifier(constraint);
      if (safeRoutine) fields.databaseRoutine ??= safeRoutine;
      if (safeConstraint) fields.databaseConstraint ??= safeConstraint;
      if (typeof severity === "string" && DATABASE_SEVERITIES.has(severity)) {
        fields.databaseSeverity ??= severity;
      }
      if (typeof message === "string" && DATABASE_MESSAGE_CLASSES.has(fields.databaseCode.slice(0, 2))) {
        const safeMessage = safeDatabaseMessage(message);
        if (safeMessage) fields.databaseMessage ??= safeMessage.slice(0, 240);
      }
    }
    if (typeof message === "string" && !fields.databaseRelation) {
      const relation = message.match(
        /(?:relation|table) "([^"]+)" does not exist|missing FROM-clause entry for table "([^"]+)"/i,
      );
      const name = relation?.[1] ?? relation?.[2];
      if (name && /^[a-z_][a-z0-9_$.]*$/i.test(name)) {
        fields.databaseRelation = name;
      }
    }
    current = cause;
  }
  return fields;
}
