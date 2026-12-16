import { execFile } from "node:child_process";
import { DocumentSecurityError } from "./document-security-errors.ts";

/** Aucun shell, sortie bornée, délai et arrêt forcé ; ne jamais journaliser la sortie des fichiers. */
export function runDocumentTool(command: string, args: string[], timeout = 20_000, maxBuffer = 512 * 1024):
Promise<{ code: number; stdout: Buffer; stderr: Buffer }> {
  return new Promise((resolve, reject) => {
    execFile("prlimit", ["--as=" + 256 * 1024 * 1024, "--cpu=" + Math.ceil(timeout / 1000 + 2), "--", command, ...args],
      { timeout, killSignal: "SIGKILL", maxBuffer, encoding: "buffer" },
      (error, stdout, stderr) => {
        if (!error) return resolve({ code: 0, stdout, stderr });
        // prlimit returns 126/127 if it cannot execute the tool and 1 if it cannot set up the limits.
        const wrapperFailed = error.code === 126 || error.code === 127 ||
          (error.code === 1 && stderr.toString("utf8", 0, 8) === "prlimit:");
        if (typeof error.code === "number" && !wrapperFailed && !error.killed) {
          return resolve({ code: error.code, stdout, stderr });
        }
        reject(new DocumentSecurityError(
          "Le contrôle de structure est temporairement indisponible. Réessayez ultérieurement.",
          "DOCUMENT_CHECK_UNAVAILABLE",
          503,
          error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ? "DOCUMENT_TOOL_OUTPUT_LIMIT"
            : error.killed ? "DOCUMENT_TOOL_TIMEOUT" : "DOCUMENT_TOOL_UNAVAILABLE",
        ));
      });
  });
}
