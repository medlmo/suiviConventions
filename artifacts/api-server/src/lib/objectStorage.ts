import { randomUUID } from "node:crypto";
import type { File } from "@google-cloud/storage";
import { inspectDocument, DOCUMENT_SECURITY_POLICY } from "./document-security";
import { documentRejected } from "./document-security-errors";
import { objectStorageClient } from "./object-storage-client";
import { measureDocumentStorageOperation } from "./document-storage-metrics";

export { objectStorageClient } from "./object-storage-client";

export const DOCUMENT_MAX_SIZE_BYTES = 10 * 1024 * 1024;
const LEGACY_SCANNED_POLICY = "structure-antimalware-v1";

const CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const OBJECT_PATH_PATTERN = /^\/objects\/(?:uploads|documents)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOCUMENT_PATH_PATTERN = /^\/objects\/documents\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class ObjectNotFoundError extends Error {
  constructor() {
    super("Fichier introuvable.");
    this.name = "ObjectNotFoundError";
  }
}

export class InvalidDocumentError extends Error {
  constructor(message = "Le fichier doit être un PDF ou un document Word de 10 Mo maximum.") {
    super(message);
    this.name = "InvalidDocumentError";
  }
}

export interface VerifiedDocument {
  objectPath: string;
  name: string;
  contentType: string;
  size: number;
  generation: string;
}

export function normalizeDocumentName(rawName: string): string | null {
  const safeName = rawName.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!safeName || safeName.length > 255 || safeName === "." || safeName === "..") return null;
  return safeName;
}

export function getDocumentContentTypeFromName(name: string): string | null {
  const extension = name.slice(name.lastIndexOf(".")).toLowerCase();
  return CONTENT_TYPE_BY_EXTENSION[extension] ?? null;
}

function hasValidDocumentSignature(name: string, prefix: Buffer): boolean {
  const extension = name.slice(name.lastIndexOf(".")).toLowerCase();
  if (extension === ".pdf") return prefix.subarray(0, 5).toString("ascii") === "%PDF-";
  if (extension === ".doc") {
    return prefix.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  }
  if (extension === ".docx") {
    return prefix.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  }
  return false;
}

export class ObjectStorageService {
  getPrivateObjectDir(): string {
    const dir = process.env.PRIVATE_OBJECT_DIR || "";
    if (!dir) throw new Error("PRIVATE_OBJECT_DIR n'est pas configuré.");
    const normalized = dir.replace(/\/+$/u, "");
    const publicDirs = (process.env.PUBLIC_OBJECT_SEARCH_PATHS ?? "").split(",").map(p => p.trim().replace(/\/+$/u, "")).filter(Boolean);
    if (publicDirs.some(p => normalized === p || normalized.startsWith(p + "/") || p.startsWith(normalized + "/"))) {
      throw new Error("Les répertoires de documents privés et d'objets publics doivent être séparés.");
    }
    return dir;
  }

  async getObjectEntityFile(objectPath: string, generation?: string): Promise<File> {
    if (!OBJECT_PATH_PATTERN.test(objectPath)) throw new ObjectNotFoundError();
    const relativePath = objectPath.slice("/objects/".length);
    let privateDir = this.getPrivateObjectDir();
    if (!privateDir.endsWith("/")) privateDir = `${privateDir}/`;
    const { bucketName, objectName } = parseObjectPath(`${privateDir}${relativePath}`);
    const file = objectStorageClient.bucket(bucketName).file(objectName, generation ? { generation } : undefined);
    const [exists] = await file.exists();
    if (!exists) throw new ObjectNotFoundError();
    return file;
  }

  async deleteDocumentObject(objectPath: string): Promise<void> {
    if (!DOCUMENT_PATH_PATTERN.test(objectPath)) {
      throw new ObjectNotFoundError();
    }
    const relativePath = objectPath.slice("/objects/".length);
    let privateDir = this.getPrivateObjectDir();
    if (!privateDir.endsWith("/")) privateDir = `${privateDir}/`;
    const { bucketName, objectName } = parseObjectPath(`${privateDir}${relativePath}`);
    await measureDocumentStorageOperation("document_delete", () =>
      objectStorageClient.bucket(bucketName).file(objectName).delete({ ignoreNotFound: true }),
    );
  }

  async readQuarantinedUpload(id: string): Promise<Buffer> {
    if (!UUID_PATTERN.test(id)) throw new ObjectNotFoundError();
    const { bucketName, objectName } = parseObjectPath(`${this.getPrivateObjectDir()}/quarantine/${id}`);
    const [bytes] = await measureDocumentStorageOperation(
      "quarantine_download",
      () => objectStorageClient.bucket(bucketName).file(objectName).download(),
      result => result[0].length,
    );
    if (bytes.length < 1 || bytes.length > DOCUMENT_MAX_SIZE_BYTES) throw new InvalidDocumentError();
    return bytes;
  }

  async deleteQuarantinedUpload(id: string): Promise<void> {
    if (!UUID_PATTERN.test(id)) throw new ObjectNotFoundError();
    const { bucketName, objectName } = parseObjectPath(`${this.getPrivateObjectDir()}/quarantine/${id}`);
    await measureDocumentStorageOperation("quarantine_delete", () =>
      objectStorageClient.bucket(bucketName).file(objectName).delete({ ignoreNotFound: true }),
    );
  }

  async finalizeUploadedDocument(bytes: Buffer, rawName: string, stableId?: string): Promise<VerifiedDocument> {
    const name = normalizeDocumentName(rawName);
    if (!name || name !== rawName) throw new InvalidDocumentError();
    const expectedContentType = getDocumentContentTypeFromName(name);
    if (!expectedContentType) throw new InvalidDocumentError();
    validateUploadBytes(name, bytes);
    // Aucun objet n'est créé avant les contrôles de format et de structure.
    const security = await inspectDocument(name, async () => bytes);
    const size = bytes.length;
    if (stableId !== undefined && !UUID_PATTERN.test(stableId)) throw new InvalidDocumentError();
    const objectId = stableId ?? randomUUID();
    const objectPath = `/objects/documents/${objectId}`;
    return measureDocumentStorageOperation("document_upload", async () => {
      const { bucketName, objectName } = parseObjectPath(
        `${this.getPrivateObjectDir()}/documents/${objectId}`,
      );
      const destination = objectStorageClient.bucket(bucketName).file(objectName);
      const [alreadyExists] = await destination.exists();
      if (alreadyExists) {
        const existing = await this.getVerifiedDocumentInfo(objectPath);
        if (existing && existing.name === name && existing.size === size) {
          const existingFile = await this.getObjectEntityFile(objectPath, existing.generation);
          const [existingMetadata] = await existingFile.getMetadata();
          if (existingMetadata.metadata?.securityHash === security.securityHash) return existing;
        }
        await destination.delete({ ignoreNotFound: true });
      }
      let generation: string;
      try {
        await destination.save(bytes, {
          resumable: false,
          preconditionOpts: { ifGenerationMatch: 0 },
          metadata: {
            contentType: expectedContentType,
            metadata: { ...security, originalName: name, documentVerified: "false", securityStatus: "structure_validated" },
          },
        });
        const [metadata] = await destination.getMetadata();
        generation = String(metadata.generation);
        if (Number(metadata.size) !== size || metadata.contentType !== expectedContentType) {
          throw new InvalidDocumentError();
        }
        const finalFile = objectStorageClient.bucket(bucketName).file(objectName, { generation });
        await finalFile.setMetadata({
          metadata: {
            ...security, documentVerified: "true", securityStatus: "structure_validated",
            securityGeneration: generation, originalName: name,
          },
        });
      } catch (error) {
        // Ne pas laisser de copie incomplète après un échec de stockage.
        await destination.delete({ ignoreNotFound: true });
        throw error;
      }
      return {
        objectPath,
        name,
        contentType: expectedContentType,
        size,
        generation,
      };
    }, () => size);
  }

  async getVerifiedDocumentInfo(objectPath: string): Promise<VerifiedDocument | null> {
    if (!DOCUMENT_PATH_PATTERN.test(objectPath)) return null;
    let file: File;
    try {
      file = await this.getObjectEntityFile(objectPath);
    } catch (error) {
      if (error instanceof ObjectNotFoundError) return null;
      throw error;
    }

    const [metadata] = await file.getMetadata();
    const name = metadata.metadata?.originalName;
    const contentType = metadata.contentType;
    const size = Number(metadata.size);
    if (
      metadata.metadata?.documentVerified !== "true" ||
      typeof name !== "string" ||
      getDocumentContentTypeFromName(name) !== contentType ||
      !Number.isSafeInteger(size) ||
      size < 1 ||
      size > DOCUMENT_MAX_SIZE_BYTES
    ) {
      return null;
    }
    const generation = String(metadata.generation);
    const flags = metadata.metadata ?? {};
    if (flags.securityStatus === "rejected") throw documentRejected("STORAGE_MARKED_REJECTED");
    const hashIsValid = typeof flags.securityHash === "string" &&
      /^[0-9a-f]{64}$/u.test(flags.securityHash);
    if (flags.securityStatus === "clean" && (
      flags.securityPolicy !== LEGACY_SCANNED_POLICY ||
      flags.securityGeneration !== generation ||
      !hashIsValid
    )) return null;
    if (flags.securityStatus === "structure_validated" && (
      flags.securityPolicy !== DOCUMENT_SECURITY_POLICY ||
      flags.securityGeneration !== generation ||
      !hashIsValid
    )) return null;
    return { objectPath, name, contentType, size, generation };
  }
}

function parseObjectPath(path: string): { bucketName: string; objectName: string } {
  if (!path.startsWith("/")) path = `/${path}`;
  const pathParts = path.split("/");
  if (pathParts.length < 3 || !pathParts[1] || !pathParts.slice(2).join("/")) {
    throw new Error("Chemin de stockage invalide.");
  }
  return {
    bucketName: pathParts[1]!,
    objectName: pathParts.slice(2).join("/"),
  };
}

export function validateUploadBytes(name: string, bytes: Buffer): void {
  if (bytes.length < 1 || bytes.length > DOCUMENT_MAX_SIZE_BYTES || !hasValidDocumentSignature(name, bytes)) {
    throw new InvalidDocumentError();
  }
}