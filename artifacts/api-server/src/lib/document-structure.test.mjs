import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { validateDocumentStructure } from "./document-structure.ts";
import { runDocumentTool } from "./document-tools.ts";

const namespaces = {
  contentTypes: "http://schemas.openxmlformats.org/package/2006/content-types",
  relationships: "http://schemas.openxmlformats.org/package/2006/relationships",
  officeDocument: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument",
  word: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
};

function docxParts(overrides = {}) {
  return {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8"?>
      <Types xmlns="${namespaces.contentTypes}">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
      </Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="${namespaces.relationships}">
        <Relationship Id="rId1" Type="${namespaces.officeDocument}" Target="word/document.xml"/>
      </Relationships>`,
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="${namespaces.word}"><w:body/></w:document>`,
    ...overrides,
  };
}

function buildDocx(parts, omitted = []) {
  const directory = mkdtempSync(join(tmpdir(), "document-structure-test-"));
  const archive = join(directory, "fixture.docx");
  try {
    for (const [name, content] of Object.entries(parts)) {
      if (omitted.includes(name)) continue;
      const path = join(directory, name);
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, content);
    }
    const entries = Object.keys(parts).filter(name => !omitted.includes(name));
    execFileSync("7zz", ["a", "-tzip", archive, ...entries], {
      cwd: directory,
      stdio: "ignore",
    });
    return { directory, archive, bytes: readFileSync(archive) };
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

function buildMinimalPdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index++) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf);
}

async function rejectsAsInvalid(path, extension, bytes, reasonCode) {
  await assert.rejects(
    validateDocumentStructure(path, extension, bytes),
    { code: "DOCUMENT_REJECTED", reasonCode },
  );
}

test("accepte un DOCX minimal dont les parties et espaces de noms sont cohérents", async () => {
  const fixture = buildDocx(docxParts());
  try {
    await validateDocumentStructure(fixture.archive, ".docx", fixture.bytes);
  } finally {
    rmSync(fixture.directory, { recursive: true, force: true });
  }
});

test("accepte un PDF minimal avec une table de références valide", async () => {
  const directory = mkdtempSync(join(tmpdir(), "document-structure-pdf-test-"));
  const path = join(directory, "fixture.pdf");
  const bytes = buildMinimalPdf();
  try {
    writeFileSync(path, bytes);
    await validateDocumentStructure(path, ".pdf", bytes);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("refuse un DOCX auquel il manque une partie obligatoire", async () => {
  const fixture = buildDocx(docxParts(), ["word/document.xml"]);
  try {
    await rejectsAsInvalid(fixture.archive, ".docx", fixture.bytes, "DOCX_REQUIRED_PART_MISSING");
  } finally {
    rmSync(fixture.directory, { recursive: true, force: true });
  }
});

test("refuse un DOCX contenant une déclaration DTD ou une entité", async () => {
  const parts = docxParts({
    "word/document.xml": `<!DOCTYPE w:document [<!ENTITY x "test">]>
      <w:document xmlns:w="${namespaces.word}"><w:body>&x;</w:body></w:document>`,
  });
  const fixture = buildDocx(parts);
  try {
    await rejectsAsInvalid(fixture.archive, ".docx", fixture.bytes, "DOCX_XML_DECLARATION_FORBIDDEN");
  } finally {
    rmSync(fixture.directory, { recursive: true, force: true });
  }
});

test("refuse un DOCX avec une relation externe autre qu’un hyperlien HTTP(S)", async () => {
  const parts = docxParts({
    "word/_rels/document.xml.rels": `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="${namespaces.relationships}">
        <Relationship Id="rId1" Type="${namespaces.relationships}/oleObject"
          Target="https://example.invalid/object" TargetMode="External"/>
      </Relationships>`,
  });
  const fixture = buildDocx(parts);
  try {
    await rejectsAsInvalid(fixture.archive, ".docx", fixture.bytes, "DOCX_EXTERNAL_RELATIONSHIP_REJECTED");
  } finally {
    rmSync(fixture.directory, { recursive: true, force: true });
  }
});

test("refuse une archive DOCX corrompue", async () => {
  await rejectsAsInvalid("/unused/invalid.docx", ".docx", Buffer.from("not a zip archive"), "DOCX_ZIP_INVALID");
});

test("refuse les signatures PDF ou DOC invalides et les extensions inconnues", async () => {
  await rejectsAsInvalid("/unused/invalid.pdf", ".pdf", Buffer.from("not a PDF"), "PDF_SIGNATURE_INVALID");
  await rejectsAsInvalid("/unused/invalid.doc", ".doc", Buffer.from("not a Word file"), "DOC_SIGNATURE_INVALID");
  await rejectsAsInvalid("/unused/invalid.txt", ".txt", Buffer.from("text"), "DOCUMENT_TYPE_UNSUPPORTED");
});

test("refuse un PDF signé mais corrompu et un ancien DOC avec une signature OLE seule", async () => {
  const directory = mkdtempSync(join(tmpdir(), "document-structure-corrupt-test-"));
  const pdfPath = join(directory, "corrupt.pdf");
  const docPath = join(directory, "corrupt.doc");
  const pdfBytes = Buffer.from("%PDF-1.7\nnot a valid PDF structure");
  const docBytes = Buffer.concat([
    Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    Buffer.from("not a compound Word document"),
  ]);
  try {
    writeFileSync(pdfPath, pdfBytes);
    writeFileSync(docPath, docBytes);
    await rejectsAsInvalid(pdfPath, ".pdf", pdfBytes, "PDF_TRAILER_INVALID");
    await rejectsAsInvalid(docPath, ".doc", docBytes, "DOC_COMPOUND_FILE_INVALID");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("un outil absent signale une indisponibilité temporaire plutôt qu’un document invalide", async () => {
  await assert.rejects(runDocumentTool("/unused/checker-intentionally-missing", []), {
    code: "DOCUMENT_CHECK_UNAVAILABLE",
    status: 503,
    reasonCode: "DOCUMENT_TOOL_UNAVAILABLE",
  });
});
