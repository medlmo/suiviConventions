import type { Response } from "express";

// Fin de la réponse côté serveur. Un abandon peut déclencher close sans finish.
// Ne jamais joindre le ticket, le nom du fichier ou l’identité à une mesure.
export function observeUploadResponse(
  response: Response,
  phase: "transfer" | "completion",
  reservedAt: number,
  size: number,
  record: (metric: {
    operation: "upload_transfer" | "upload_total";
    success: boolean;
    durationMs: number;
    bytesProcessed: number;
  }) => void,
): void {
  const startedAt = performance.now();
  function done() {
    response.off("finish", done);
    response.off("close", done);
    const end = performance.now();
    const success = response.writableFinished && response.statusCode >= 200 && response.statusCode < 300;
    const bytesProcessed = success ? size : 0;
    if (phase === "transfer") {
      record({ operation: "upload_transfer", durationMs: end - startedAt, success, bytesProcessed });
      if (success) return;
    }
    // Une tentative se termine par un PUT refusé ou la réponse de finalisation.
    // Le retour d’un reçu déjà validé ne passe pas par cette instrumentation.
    record({ operation: "upload_total", durationMs: end - reservedAt, success, bytesProcessed });
  }
  response.once("finish", done);
  response.once("close", done);
}
