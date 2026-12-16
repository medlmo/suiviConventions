import assert from "node:assert/strict";
import test from "node:test";
import { safeErrorFields } from "./error-logging.ts";
import { documentRejected } from "./document-security-errors.ts";

test("garde le diagnostic de protocole sans le nom de la requête préparée ni le SQL", () => {
  const cause = Object.assign(new Error('bind message supplies 2 parameters, but prepared statement "private-statement" requires 1'), {
    code: "08P01",
    severity: "ERROR",
    routine: "exec_bind_message",
    detail: "valeur privée",
  });
  const error = new Error("Failed query: SELECT 'données privées'", { cause });
  assert.deepEqual(safeErrorFields(error), {
    errorType: "Error",
    databaseCode: "08P01",
    databaseRoutine: "exec_bind_message",
    databaseSeverity: "ERROR",
    databaseMessage: "bind message supplies 2 parameters, but prepared statement [redacted] requires 1",
  });
});

test("ne journalise pas les diagnostics SQL inconnus ni le texte des autres classes", () => {
  const protocol = Object.assign(new Error("postgresql://user:secret@secret-host/database\nSELECT 'données'"), {
    code: "08P01", routine: "/chemin/interne", severity: "FATAL autre texte",
  });
  assert.deepEqual(safeErrorFields(protocol), { errorType: "Error", databaseCode: "08P01" });

  const constraint = Object.assign(new Error('duplicate key value violates unique constraint "app_users_username_lower_uq"'), {
    code: "23505", severity: "ERROR", routine: "_bt_check_unique", constraint: "app_users_username_lower_uq",
    detail: "Key (email)=(fictif@example.invalid) already exists.",
  });
  assert.deepEqual(safeErrorFields(constraint), {
    errorType: "Error", databaseCode: "23505", databaseSeverity: "ERROR",
    databaseRoutine: "_bt_check_unique", databaseConstraint: "app_users_username_lower_uq",
  });
});

test("préserve le motif technique des limites de connexion et des fermetures administratives", () => {
  const capacity = Object.assign(new Error('too many connections for role "nom-prive"'), { code: "53300" });
  assert.equal(safeErrorFields(capacity).databaseMessage, "too many connections for role or database");
  const shutdown = Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" });
  assert.equal(safeErrorFields(shutdown).databaseMessage, "terminating connection due to administrator command");
});

test("garde uniquement le motif prévu pour un rejet documentaire", () => {
  assert.deepEqual(safeErrorFields(documentRejected("DOCX_REQUIRED_PART_MISSING")), {
    errorType: "DocumentSecurityError", reasonCode: "DOCX_REQUIRED_PART_MISSING",
  });
});
