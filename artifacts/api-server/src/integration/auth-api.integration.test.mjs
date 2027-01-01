import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "node:net";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after, before } from "node:test";
import ExcelJS from "exceljs";
import yauzl from "yauzl";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const workspaceRoot = resolve(packageDir, "../..");
const fixturePassword = "Integration-password-42!";
const startupTimeoutMs = 20_000;

let temporaryDirectory;
let databaseDirectory;
let socketDirectory;
let databaseUrl;
let objectStorageServer;
let objectStorageEmulatorHost;
let objectStorageRequestCount = 0;
const storedObjects = new Map();

function startObjectStorageEmulator() {
  objectStorageServer = createHttpServer((request, response) => {
    objectStorageRequestCount++;
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const metadataMatch = /^\/b\/([^/]+)\/o\/(.+)$/u.exec(url.pathname);
    const downloadMatch = /^\/download\/storage\/v1\/b\/([^/]+)\/o\/(.+)$/u.exec(url.pathname);
    const match = downloadMatch ?? metadataMatch;
    if (!match) {
      response.writeHead(404).end();
      return;
    }

    const key = `${decodeURIComponent(match[1])}/${decodeURIComponent(match[2])}`;
    const stored = storedObjects.get(key);
    if (!stored) {
      response.writeHead(404, { "content-type": "application/json" })
        .end(JSON.stringify({ error: { code: 404, message: "Not Found" } }));
      return;
    }

    if (downloadMatch || url.searchParams.get("alt") === "media") {
      response.writeHead(200, {
        "content-type": stored.metadata.contentType,
        "content-length": String(stored.bytes.length),
      }).end(stored.bytes);
      return;
    }

    response.writeHead(200, { "content-type": "application/json" })
      .end(JSON.stringify(stored.metadata));
  });

  return new Promise((resolve, reject) => {
    objectStorageServer.once("error", reject);
    objectStorageServer.listen(0, "127.0.0.1", () => {
      const address = objectStorageServer.address();
      assert.ok(address && typeof address !== "string");
      objectStorageEmulatorHost = `http://127.0.0.1:${address.port}`;
      resolve();
    });
  });
}

function storeVerifiedDocument(objectPath, name, bytes) {
  const objectName = `private/${objectPath.slice("/objects/".length)}`;
  const generation = "1";
  storedObjects.set(`integration-private/${objectName}`, {
    bytes,
    metadata: {
      name: objectName,
      bucket: "integration-private",
      generation,
      size: String(bytes.length),
      contentType: "application/pdf",
      metadata: {
        documentVerified: "true",
        originalName: name,
        securityStatus: "structure_validated",
        securityPolicy: "structure-only-v1",
        securityGeneration: generation,
        securityHash: createHash("sha256").update(bytes).digest("hex"),
      },
    },
  });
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

function isolatedEnvironment(overrides = {}) {
  const environment = {};
  for (const key of ["HOME", "PATH", "USER", "LOGNAME", "LANG", "LC_ALL", "TMPDIR", "TMP", "TEMP"]) {
    if (process.env[key] !== undefined) environment[key] = process.env[key];
  }
  return { ...environment, ...overrides };
}

function run(command, args, options = {}) {
  const { env, ...execOptions } = options;
  return execFileSync(command, args, {
    cwd: workspaceRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...execOptions,
    env: isolatedEnvironment(env),
  });
}

function insertUnattachedHistoricalConvention(name, responsableProjet) {
  const literal = value => `'${value.replaceAll("'", "''")}'`;
  const query = `INSERT INTO conventions (nom_convention, rattachement, responsable_projet) VALUES (${literal(name)}, NULL, ${literal(responsableProjet)}) RETURNING id`;
  const output = run("psql", [
    "--no-psqlrc",
    "-qAt",
    databaseUrl,
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    query,
  ]);
  return { id: Number(output.trim()), nomConvention: name };
}

function insertDivisionConventionWithoutResponsable(name, rattachement) {
  const literal = value => `'${value.replaceAll("'", "''")}'`;
  const query = `INSERT INTO conventions (nom_convention, rattachement, responsable_projet) VALUES (${literal(name)}, ${literal(rattachement)}, NULL) RETURNING id`;
  const output = run("psql", [
    "--no-psqlrc", "-qAt", databaseUrl, "-v", "ON_ERROR_STOP=1", "-c", query,
  ]);
  return { id: Number(output.trim()), nomConvention: name };
}

function insertConventionWithDocument(name, rattachement, responsableProjet, documentPath) {
  const literal = value => `'${value.replaceAll("'", "''")}'`;
  const query = `
    INSERT INTO conventions (
      nom_convention, rattachement, responsable_projet, document_convention
    )
    VALUES (
      ${literal(name)}, ${literal(rattachement)}, ${literal(responsableProjet)}, ${literal(documentPath)}
    )
    RETURNING id
  `;
  const output = run("psql", [
    "--no-psqlrc", "-qAt", databaseUrl, "-v", "ON_ERROR_STOP=1", "-c", query,
  ]);
  return { id: Number(output.trim()), nomConvention: name };
}

function insertUnattachedConvention(name) {
  const literal = value => `'${value.replaceAll("'", "''")}'`;
  const query = `INSERT INTO conventions (nom_convention, rattachement, responsable_projet) VALUES (${literal(name)}, NULL, NULL) RETURNING id`;
  const output = run("psql", [
    "--no-psqlrc", "-qAt", databaseUrl, "-v", "ON_ERROR_STOP=1", "-c", query,
  ]);
  return { id: Number(output.trim()), nomConvention: name };
}

function vieillirNotification(id) {
  assert.ok(Number.isSafeInteger(id) && id > 0);
  run("psql", [
    "--no-psqlrc",
    "-qAt",
    databaseUrl,
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    `UPDATE convention_notifications SET created_at = NOW() - INTERVAL '11 minutes' WHERE id = ${id}`,
  ]);
}

function insertConventionForFiche() {
  const literal = value => `'${value.replaceAll("'", "''")}'`;
  const nomConvention = "Fiche technique — suivi financier et physique";
  const suiviFinancier = JSON.stringify({
    annees: [2025, 2026],
    lignes: [{
      partenaire: "Partenaire de test",
      contributions: [
        { annee: 2025, montant: 1250.5 },
        { annee: 2026, montant: 2000 },
      ],
    }],
  });
  const avancement = JSON.stringify([
    {
      id: "constat-initial",
      dateConstat: "2025-04-15",
      taux: 32.5,
      commentaire: "Démarrage des travaux",
      enregistreLe: "2025-04-15T11:30:00.000Z",
      auteur: "Chef de projet",
    },
    {
      id: "constat-revise",
      dateConstat: "2026-03-12",
      taux: 28.75,
      commentaire: "Réestimation après contrôle",
      enregistreLe: "2026-03-12T13:10:00.000Z",
      auteur: "Direction technique",
    },
  ]);
  const situationVersements = JSON.stringify([
    {
      annee: 2025,
      montantProgramme: 10000,
      montantVerse: 7500,
      tranches: [
        { montant: 5000, dateVersement: "2025-03-08" },
        { montant: 2500, dateVersement: "2025-10-12" },
      ],
    },
    {
      annee: 2026,
      montantProgramme: 8000,
      montantVerse: 2500,
      tranches: [
        { montant: 1000, dateVersement: "2026-01-15" },
        { montant: 1500, dateVersement: "2026-06-30" },
      ],
    },
  ]);
  const query = `
    INSERT INTO conventions (
      nom_convention, nature, contribution_region, suivi_financier, avancement_physique_historique, situation_versements
    )
    VALUES (
      ${literal(nomConvention)},
      'Infrastructure',
      '8000',
      ${literal(suiviFinancier)}::jsonb,
      ${literal(avancement)}::jsonb,
      ${literal(situationVersements)}::jsonb
    )
    RETURNING id
  `;
  const output = run("psql", [
    "--no-psqlrc", "-qAt", databaseUrl, "-v", "ON_ERROR_STOP=1", "-c", query,
  ]);
  return { id: Number(output.trim()), nomConvention };
}

function lireXmlDocumentWord(fichier, chemin = "word/document.xml") {
  return new Promise((resolveXml, reject) => {
    yauzl.fromBuffer(fichier, { lazyEntries: true }, (erreur, archive) => {
      if (erreur || !archive) {
        reject(erreur ?? new Error("Le document Word n'est pas une archive ZIP valide."));
        return;
      }
      archive.on("error", reject);
      archive.once("end", () => reject(new Error("Partie Word manquante " + chemin)));
      archive.on("entry", entree => {
        if (entree.fileName !== chemin) {
          archive.readEntry();
          return;
        }
        archive.openReadStream(entree, (erreurFlux, flux) => {
          if (erreurFlux || !flux) {
            reject(erreurFlux ?? new Error("Le contenu Word ne peut pas être lu."));
            archive.close();
            return;
          }
          const morceaux = [];
          flux.on("data", morceau => morceaux.push(morceau));
          flux.on("error", reject);
          flux.on("end", () => {
            archive.close();
            resolveXml(Buffer.concat(morceaux).toString("utf8"));
          });
        });
      });
      archive.readEntry();
    });
  });
}

async function findAvailablePort() {
  const server = createServer();
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const { port } = address;
  await new Promise((resolveClose, reject) => {
    server.close(error => error ? reject(error) : resolveClose());
  });
  return port;
}

async function apiRequest(baseUrl, path, { cookie, origin, method = "GET", body } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  if (body !== undefined) headers["content-type"] = "application/json";
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function waitForOperationalError(baseUrl, cookie, errorCode) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const response = await apiRequest(baseUrl, "/admin/operations/errors?limit=100", { cookie });
    assert.equal(response.status, 200);
    const result = await response.json();
    const entry = result.items.find(item => item.errorCode === errorCode);
    if (entry) return entry;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail(`Événement ${errorCode} absent du journal des erreurs`);
}

async function notificationsFor(baseUrl, cookie, conventionId) {
  const response = await apiRequest(baseUrl, "/notifications?limit=50", { cookie });
  assert.equal(response.status, 200, "la liste des notifications est accessible");
  const page = await response.json();
  return page.items.filter(item => item.conventionId === conventionId);
}

async function loginAs(baseUrl, origin, username) {
  const response = await apiRequest(baseUrl, "/auth/login", {
    origin,
    method: "POST",
    body: { username, password: fixturePassword },
  });
  assert.equal(response.status, 200, `la connexion de ${username} doit réussir`);
  const cookieHeader = response.headers.getSetCookie()
    .find(cookie => cookie.startsWith("region_session="));
  assert.ok(cookieHeader, `la connexion de ${username} doit émettre le cookie de session`);
  return cookieHeader.split(";", 1)[0];
}

async function assertAccountAdminRequired(baseUrl, origin, cookie, expectedStatus) {
  const requests = [
    { path: "/admin/users", method: "GET" },
    {
      path: "/admin/users",
      method: "POST",
      body: { username: "unauthorized-account", password: fixturePassword, role: "directeur_general_services" },
    },
    { path: "/admin/users/999999", method: "PATCH", body: { username: "unauthorized-update" } },
    { path: "/admin/users/999999", method: "DELETE" },
    { path: "/admin/users/999999/password", method: "POST", body: { password: fixturePassword } },
  ];
  for (const request of requests) {
    const response = await apiRequest(baseUrl, request.path, {
      cookie,
      origin,
      method: request.method,
      body: request.body,
    });
    assert.equal(response.status, expectedStatus, `${request.method} ${request.path} doit refuser l'accès`);
  }
}

async function createConvention(baseUrl, cookie, origin, body) {
  const response = await apiRequest(baseUrl, "/conventions", {
    cookie,
    origin,
    method: "POST",
    body: {
      objetConventionFr: "Convention fictive de test",
      session: "2026-01-01",
      ...body,
    },
  });
  const payload = await response.json();
  assert.equal(response.status, 201, `la convention « ${body.nomConvention} » doit être créée : ${JSON.stringify(payload)}`);
  return payload;
}

function assertConventionNames(payload, expectedNames, message) {
  assert.deepEqual(
    payload.items.map(item => item.nomConvention).sort(),
    [...expectedNames].sort(),
    message,
  );
}

before(async () => {
  temporaryDirectory = mkdtempSync(join(tmpdir(), "conventions-api-integration-"));
  databaseDirectory = join(temporaryDirectory, "postgres-data");
  socketDirectory = join(temporaryDirectory, "socket");
  mkdirSync(socketDirectory);

  run("initdb", [
    "-D", databaseDirectory,
    "--auth=trust",
    "--no-sync",
  ]);
  run("pg_ctl", [
    "-D", databaseDirectory,
    "-l", join(temporaryDirectory, "postgres.log"),
    "-o", `-c listen_addresses='' -c unix_socket_directories=${socketDirectory}`,
    "-w", "start",
  ]);

  const databaseUser = process.env.USER || "runner";
  databaseUrl = `postgresql:///postgres?host=${encodeURIComponent(socketDirectory)}&user=${encodeURIComponent(databaseUser)}`;

  // The database is a fresh local cluster under this test's temporary directory.
  run("pnpm", ["--filter", "@workspace/db", "run", "push"], {
    env: { DATABASE_URL: databaseUrl },
  });
  await startObjectStorageEmulator();
});

after(async () => {
  if (databaseDirectory) {
    try {
      run("pg_ctl", ["-D", databaseDirectory, "-m", "fast", "-w", "stop"]);
    } catch {
      // Still remove the temporary cluster if startup or shutdown failed.
    }
  }
  if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true, force: true });
  storedObjects.clear();
  if (objectStorageServer) {
    await new Promise((resolve, reject) => {
      objectStorageServer.close(error => error ? reject(error) : resolve());
    });
  }
});

test("les sessions et les périmètres de conventions sont vérifiés en base", {
  timeout: 45_000,
}, async t => {
  const port = await findAvailablePort();
  const serverProcess = spawn(process.execPath, ["dist/index.mjs"], {
    cwd: packageDir,
    env: isolatedEnvironment({
      DATABASE_URL: databaseUrl,
      PORT: String(port),
      NODE_ENV: "test",
      ADMIN_BOOTSTRAP_PASSWORD: fixturePassword,
      INITIAL_ADMIN_PASSWORD: "",
      PRIVATE_OBJECT_DIR: "/integration-private/private",
      STORAGE_EMULATOR_HOST: objectStorageEmulatorHost,
    }),
    stdio: ["ignore", "pipe", "pipe"],
  });

  let serverOutput = "";
  serverProcess.stdout.setEncoding("utf8").on("data", chunk => { serverOutput += chunk; });
  serverProcess.stderr.setEncoding("utf8").on("data", chunk => { serverOutput += chunk; });

  const baseUrl = `http://127.0.0.1:${port}/api`;
  let serverReady = false;
  const deadline = Date.now() + startupTimeoutMs;
  try {
    while (Date.now() < deadline) {
      if (serverProcess.exitCode !== null) {
        throw new Error(`L’API s’est arrêtée au démarrage.\n${serverOutput}`);
      }
      try {
        const response = await fetch(`${baseUrl}/healthz`);
        if (response.ok) {
          serverReady = true;
          break;
        }
      } catch {
        // Retry until the server is listening or the deadline expires.
      }
      await new Promise(resolveDelay => setTimeout(resolveDelay, 150));
    }
    assert.ok(serverReady, `L’API n’a pas démarré à temps.\n${serverOutput}`);

    const health = await fetch(`${baseUrl}/healthz`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("cache-control"), "no-store");

    const unauthenticated = await fetch(`${baseUrl}/auth/me`);
    assert.equal(unauthenticated.status, 401);
    const notificationsUnauthenticated = await apiRequest(baseUrl, "/notifications");
    assert.equal(notificationsUnauthenticated.status, 401);
    const assistantUnauthenticated = await apiRequest(baseUrl, "/assistant/conventions", {
      origin: `http://127.0.0.1:${port}`,
      method: "POST",
      body: { question: "Combien de conventions ?" },
    });
    assert.equal(assistantUnauthenticated.status, 401, "l’assistant exige une session active");

    const origin = `http://127.0.0.1:${port}`;
    const forbiddenOrigin = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: fixturePassword }),
    });
    assert.equal(forbiddenOrigin.status, 403);
    const mismatchedOrigin = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: {
        origin: "https://attacker.example",
        "x-forwarded-host": "attacker.example",
        "content-type": "application/json",
      },
      body: JSON.stringify({ username: "admin", password: fixturePassword }),
    });
    assert.equal(mismatchedOrigin.status, 403, "une origine étrangère reste refusée même avec un X-Forwarded-Host forgé");
    const malformedOrigin = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { origin: `${origin}/path`, "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: fixturePassword }),
    });
    assert.equal(malformedOrigin.status, 403, "une origine avec chemin est refusée");

    await assertAccountAdminRequired(baseUrl, origin, undefined, 401);

    const invalidPassword = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "incorrect-password" }),
    });
    assert.equal(invalidPassword.status, 401);

    const login = await fetch(`${baseUrl}/auth/login`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: fixturePassword }),
    });
    assert.equal(login.status, 200);
    const user = await login.json();
    assert.equal(user.username, "admin");
    assert.equal(user.role, "admin");
    assert.equal(Object.hasOwn(user, "passwordHash"), false);

    const cookieHeader = login.headers.getSetCookie()
      .find(cookie => cookie.startsWith("region_session="));
    assert.ok(cookieHeader, "la connexion doit émettre le cookie de session");
    const cookie = cookieHeader.split(";", 1)[0];

    const conventionFiche = insertConventionForFiche();
    const ficheTechnique = await apiRequest(
      baseUrl,
      `/conventions/${conventionFiche.id}/fiche-technique`,
      { cookie },
    );
    assert.equal(ficheTechnique.status, 200);
    assert.match(
      ficheTechnique.headers.get("content-type") ?? "",
      /application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document/,
    );
    const fichierFiche = Buffer.from(await ficheTechnique.arrayBuffer());
    const contenuFiche = await lireXmlDocumentWord(fichierFiche);
    const entete = await lireXmlDocumentWord(fichierFiche, "word/header1.xml");
    const relations = await lireXmlDocumentWord(fichierFiche, "word/_rels/header1.xml.rels");
    assert.match(contenuFiche, /<w:headerReference[^>]*w:type="default"/);
    assert.doesNotMatch(contenuFiche, /<w:footerReference/);
    assert.match(entete, /<wp:anchor[^>]*behindDoc="1"/);
    assert.match(entete, /<wp:positionH relativeFrom="page"><wp:posOffset>0</);
    assert.match(entete, /<wp:positionV relativeFrom="page"><wp:posOffset>0</);
    assert.match(entete, /<wp:extent cx="7562089" cy="10689336"/);
    assert.match(relations, /Target="media\/[^"]+\.jpg"/);
    assert.ok(contenuFiche.includes("MONTAGE FINANCIER"), "le tableau financier reste présent dans la fiche");
    assert.ok(contenuFiche.includes("Partenaire de test"));
    assert.ok(contenuFiche.includes("1.250,50"), "le montant financier est rendu au format MAD");
    assert.ok(contenuFiche.includes("AVANCEMENT PHYSIQUE DU PROJET"));
    assert.ok(contenuFiche.includes("28,75"), "le taux le plus récent doit figurer dans la fiche");
    assert.ok(contenuFiche.includes("Réestimation après contrôle"));
    assert.equal(
      contenuFiche.includes("Direction technique"),
      false,
      "les auteurs des constats ne sont pas exposés dans la fiche technique",
    );
    assert.ok(contenuFiche.includes("SITUATION DES VERSEMENTS DES PARTENAIRES"));
    assert.ok(contenuFiche.includes("Contribution du partenaire"));
    assert.ok(contenuFiche.includes("Date de versement"));
    assert.ok(contenuFiche.includes("Montant des tranches"));
    assert.ok(contenuFiche.includes("Total versé"));
    assert.ok(contenuFiche.includes("Taux de versement"));
    assert.ok(contenuFiche.includes("08/03/2025"));
    assert.ok(contenuFiche.includes("12/10/2025"));
    assert.ok(contenuFiche.includes("30/06/2026"));
    assert.ok(contenuFiche.includes("7.500,00"));
    assert.ok(contenuFiche.includes("75 %"));
    assert.ok(contenuFiche.includes("31,25 %"));
    assert.ok(
      contenuFiche.indexOf("12/03/2026") < contenuFiche.indexOf("15/04/2025"),
      "les constats doivent être présentés du plus récent au plus ancien",
    );

    const currentSession = await fetch(`${baseUrl}/auth/me`, {
      headers: { cookie },
    });
    assert.equal(currentSession.status, 200);
    assert.equal((await currentSession.json()).username, "admin");

    const listedUsers = await apiRequest(baseUrl, "/admin/users", { cookie });
    assert.equal(listedUsers.status, 200);
    const initialAdmin = (await listedUsers.json()).find(user => user.username === "admin");
    assert.ok(initialAdmin, "l'administrateur initial doit être présent");

    await t.test("une révocation de session échouée annule la réinitialisation du mot de passe", async () => {
      const username = "password-reset-rollback-fixture";
      const createAccount = await apiRequest(baseUrl, "/admin/users", {
        cookie,
        origin,
        method: "POST",
        body: {
          username,
          password: fixturePassword,
          role: "directeur_general_services",
        },
      });
      assert.equal(createAccount.status, 201, "le compte fictif doit être créé");
      const target = await createAccount.json();
      const existingSession = await loginAs(baseUrl, origin, username);
      const sql = query => run("psql", [
        "--no-psqlrc", "-qAt", databaseUrl, "-v", "ON_ERROR_STOP=1", "-c", query,
      ]).trim();
      const passwordHashBefore = sql(
        `SELECT password_hash FROM app_users WHERE id = ${target.id}`,
      );
      assert.ok(passwordHashBefore, "le hash initial doit être présent");
      assert.equal(sql(
        `SELECT count(*) FROM app_sessions WHERE user_id = ${target.id}`,
      ), "1", "une session existante doit être révoquée par la réinitialisation");

      sql(`
        CREATE FUNCTION reject_fixture_session_revocation() RETURNS trigger AS $$
        BEGIN
          IF OLD.user_id = ${target.id} THEN
            RAISE EXCEPTION 'Injected session revocation failure';
          END IF;
          RETURN OLD;
        END;
        $$ LANGUAGE plpgsql;
        CREATE TRIGGER reject_fixture_session_revocation
          BEFORE DELETE ON app_sessions
          FOR EACH ROW EXECUTE FUNCTION reject_fixture_session_revocation();
      `);

      try {
        const reset = await apiRequest(baseUrl, `/admin/users/${target.id}/password`, {
          cookie,
          origin,
          method: "POST",
          body: { password: "New-reset-password-77!" },
        });
        assert.equal(reset.status, 500, "l'échec SQL de révocation doit faire échouer la réinitialisation");
        assert.equal(
          sql(`SELECT password_hash FROM app_users WHERE id = ${target.id}`),
          passwordHashBefore,
          "le hash du mot de passe doit rester inchangé après l'annulation de la transaction",
        );
        assert.equal(
          sql(`SELECT count(*) FROM app_sessions WHERE user_id = ${target.id}`),
          "1",
          "la session existante doit rester en base après le rollback",
        );
        assert.equal(
          (await apiRequest(baseUrl, "/auth/me", { cookie: existingSession })).status,
          200,
          "la session existante doit rester utilisable après l'échec",
        );

        const oldPasswordLogin = await apiRequest(baseUrl, "/auth/login", {
          origin,
          method: "POST",
          body: { username, password: fixturePassword },
        });
        assert.equal(oldPasswordLogin.status, 200, "l'ancien mot de passe doit encore fonctionner");
        const newPasswordLogin = await apiRequest(baseUrl, "/auth/login", {
          origin,
          method: "POST",
          body: { username, password: "New-reset-password-77!" },
        });
        assert.equal(newPasswordLogin.status, 401, "le nouveau mot de passe ne doit pas être enregistré");
      } finally {
        sql(`
          DROP TRIGGER reject_fixture_session_revocation ON app_sessions;
          DROP FUNCTION reject_fixture_session_revocation();
        `);
      }
    });

    const downgradeLastAdmin = await apiRequest(baseUrl, `/admin/users/${initialAdmin.id}`, {
      cookie,
      origin,
      method: "PATCH",
      body: { role: "directeur_general_services" },
    });
    assert.equal(downgradeLastAdmin.status, 409, "le dernier administrateur actif ne peut pas être rétrogradé");
    const deleteLastAdmin = await apiRequest(baseUrl, `/admin/users/${initialAdmin.id}`, {
      cookie,
      origin,
      method: "DELETE",
    });
    assert.equal(deleteLastAdmin.status, 403, "un compte administrateur ne peut pas être supprimé");
    assert.equal((await apiRequest(baseUrl, "/auth/me", { cookie })).status, 200);

    const direction = "Direction des Affaires Financières, Territoriales et des Ressources";
    const division = "Division des Ressources Humaines et des Moyens Généraux";
    const otherDivision = "Division des Affaires Financières, du Budget et de la Programmation";
    const otherDirectionDivision = "Division de l'Inclusion Sociale et Solidaire";
    const service = "Service de la Formation et du Développement des Compétences";
    const peerService = "Service des Moyens Généraux";
    const otherDivisionService = "Service du Budget et de la Comptabilité";
    const otherDirectionService = "Service de l'Économie Sociale et Solidaire";
    const dgsService = "Service Coopération";
    const roles = [
      {
        key: "chef_service",
        username: "chef-service-fixture",
        profile: { role: "chef_service", direction, division, service },
      },
      {
        key: "chef_division",
        username: "chef-division-fixture",
        profile: { role: "chef_division", direction, division },
      },
      {
        key: "directeur",
        username: "directeur-fixture",
        profile: { role: "directeur", direction },
      },
      {
        key: "directeur_general_services",
        username: "dgs-fixture",
        profile: { role: "directeur_general_services" },
      },
    ];
    const cookies = {};
    for (const account of roles) {
      const creation = await apiRequest(baseUrl, "/admin/users", {
        cookie,
        origin,
        method: "POST",
        body: {
          username: account.username,
          password: fixturePassword,
          ...account.profile,
        },
      });
      assert.equal(creation.status, 201, `le compte ${account.username} doit être créé`);
      cookies[account.key] = await loginAs(baseUrl, origin, account.username);
    }

    await t.test("l’assistant agrège uniquement les conventions visibles selon le rôle", async () => {
      for (const nom of [
        "Province de Agadir-Ida-Ou-Tanane",
        "Province de Tata",
        "Commune de Agadir",
        "Commune d'Aourir",
      ]) {
        const reference = await apiRequest(baseUrl, "/admin/reference-data/maitrises-ouvrage", {
          cookie,
          origin,
          method: "POST",
          body: { nom },
        });
        assert.equal(reference.status, 200, `le territoire « ${nom} » doit être ajouté au référentiel de test`);
      }

      const incoherente = await apiRequest(baseUrl, "/conventions", {
        cookie, origin, method: "POST",
        body: {
          nomConvention: "Rattachement incohérent", objetConventionFr: "Test", session: "2026-01-01",
          rattachement: division, responsableProjet: service,
          provincesPrefectures: ["Province de Tata"], communes: ["Commune de Agadir"],
        },
      });
      assert.equal(incoherente.status, 400);
      assert.match((await incoherente.json()).error, /Chaque commune/);

      const fixtures = [
        {
          name: `Assistant — service ${Date.now()}`,
          rattachement: division,
          responsableProjet: service,
          secteur: "Assistant secteur service",
          enveloppeBudgetaire: 1000,
          contributionRegion: 400,
        },
        {
          name: `Assistant — division ${Date.now()}`,
          rattachement: division,
          responsableProjet: peerService,
          secteur: "Assistant secteur division",
          enveloppeBudgetaire: 2000,
          contributionRegion: 800,
        },
        {
          name: `Assistant — hors division ${Date.now()}`,
          rattachement: otherDivision,
          responsableProjet: otherDivisionService,
          secteur: "Assistant secteur hors périmètre",
          enveloppeBudgetaire: 100000,
          contributionRegion: 50000,
        },
      ];
      const fixtureIds = [];
      for (const fixture of fixtures) {
        const created = await createConvention(baseUrl, cookie, origin, {
          nomConvention: fixture.name,
          rattachement: fixture.rattachement,
          responsableProjet: fixture.responsableProjet,
          secteur: fixture.secteur,
          enveloppeBudgetaire: fixture.enveloppeBudgetaire,
          contributionRegion: fixture.contributionRegion,
          ...(fixture.secteur === "Assistant secteur service"
            ? {
              provincesPrefectures: ["Province de Agadir-Ida-Ou-Tanane"],
              communes: ["Commune de Agadir", "Commune d'Aourir"],
            }
            : {}),
          session: "2026-01-15",
        });
        if (fixture.secteur === "Assistant secteur service") {
          assert.equal(created.communes.length, 2);
          for (const provincesPrefectures of [null, [], ["Province de Tata"]]) {
            const result = await apiRequest(baseUrl, `/conventions/${created.id}`, {
              cookie, origin, method: "PATCH", body: { version: created.version, provincesPrefectures },
            });
            assert.equal(result.status, 400);
            assert.match((await result.json()).error, /Chaque commune/);
          }
        }
        fixtureIds.push(Number(created.id));
      }

      async function ask(cookieForRole) {
        const response = await apiRequest(baseUrl, "/assistant/conventions", {
          cookie: cookieForRole,
          origin,
          method: "POST",
          body: { question: "Quel est le budget alloué par secteur ?" },
        });
        assert.equal(response.status, 200);
        return response.json();
      }

      const serviceAnswer = await ask(cookies.chef_service);
      assert.deepEqual(serviceAnswer.groups.map(group => group.label), ["Assistant secteur service"]);
      assert.equal(serviceAnswer.groups[0].budget, 1000);

      const territorial = await apiRequest(baseUrl, "/assistant/conventions", {
        cookie: cookies.chef_service,
        origin,
        method: "POST",
        body: { question: "Quel est le budget alloué par province ?" },
      });
      assert.equal(territorial.status, 200);
      const territorialAnswer = await territorial.json();
      assert.deepEqual(territorialAnswer.groups, [{
        label: "Agadir-Ida-Ou-Tanane",
        nombre: 1,
        budget: 1000,
      }], "deux communes dans une province ne doublent pas le montant de la convention");

      const repartition = await apiRequest(baseUrl, "/assistant/conventions", {
        cookie: cookies.chef_service,
        origin,
        method: "POST",
        body: { question: "répartition des conventions par province" },
      });
      assert.equal(repartition.status, 200);
      const repartitionAnswer = await repartition.json();
      assert.deepEqual(repartitionAnswer.groups, [{
        label: "Agadir-Ida-Ou-Tanane",
        nombre: 1,
      }]);
      assert.doesNotMatch(repartitionAnswer.message, /budget alloué/u);

      const divisionAnswer = await ask(cookies.chef_division);
      assert.deepEqual(
        divisionAnswer.groups.map(group => group.label).sort(),
        ["Assistant secteur division", "Assistant secteur service"],
      );
      assert.equal(divisionAnswer.groups.reduce((sum, group) => sum + group.budget, 0), 3000);

      const globalAnswer = await ask(cookies.directeur_general_services);
      assert.deepEqual(
        globalAnswer.groups.map(group => group.label).sort(),
        ["Assistant secteur division", "Assistant secteur hors périmètre", "Assistant secteur service"],
      );
      assert.equal(globalAnswer.groups.reduce((sum, group) => sum + group.budget, 0), 103000);

      const unsupported = await apiRequest(baseUrl, "/assistant/conventions", {
        cookie: cookies.chef_service,
        origin,
        method: "POST",
        body: { question: "Donne moi la liste des conventions de mon service" },
      });
      assert.equal(unsupported.status, 200);
      assert.deepEqual((await unsupported.json()).groups, [], "les demandes de dossiers individuels sont refusées");

      const invalid = await apiRequest(baseUrl, "/assistant/conventions", {
        cookie: cookies.chef_service,
        origin,
        method: "POST",
        body: { question: "x" },
      });
      assert.equal(invalid.status, 400);
      run("psql", [
        "--no-psqlrc", "-qAt", databaseUrl, "-v", "ON_ERROR_STOP=1",
        "-c", `DELETE FROM conventions WHERE id IN (${fixtureIds.join(",")})`,
      ]);
    });

    await t.test("des connexions concurrentes conservent trois sessions et révoquent la plus ancienne", async () => {
      const accountResponse = await apiRequest(baseUrl, "/admin/users", {
        cookie,
        origin,
        method: "POST",
        body: {
          username: "session-cap-fixture",
          password: fixturePassword,
          role: "chef_service",
          direction,
          division,
          service,
        },
      });
      assert.equal(accountResponse.status, 201);
      const account = await accountResponse.json();
      const sessionCookies = [];

      for (let index = 0; index < 2; index++) {
        sessionCookies.push(await loginAs(baseUrl, origin, account.username));
      }
      const beforeLimit = await Promise.all(sessionCookies.map(sessionCookie =>
        apiRequest(baseUrl, "/auth/me", { cookie: sessionCookie }),
      ));
      assert.ok(beforeLimit.every(response => response.status === 200), "les premières sessions restent valides");

      const concurrentLogins = await Promise.all(Array.from(
        { length: 2 },
        () => loginAs(baseUrl, origin, account.username),
      ));
      sessionCookies.push(...concurrentLogins);
      const afterLimit = await Promise.all(sessionCookies.map(sessionCookie =>
        apiRequest(baseUrl, "/auth/me", { cookie: sessionCookie }),
      ));
      assert.deepEqual(
        afterLimit.map(response => response.status),
        [401, 200, 200, 200],
        "la quatrième connexion révoque la plus ancienne sans toucher aux trois plus récentes",
      );
    });

    await t.test("le référentiel est administrable et ses erreurs sont validées", async () => {
      const readableReference = await apiRequest(baseUrl, "/reference-data", { cookie: cookies.chef_service });
      assert.equal(readableReference.status, 200, "un utilisateur connecté peut lire le référentiel");
      const referenceData = await readableReference.json();
      assert.ok(Array.isArray(referenceData.maitrisesOuvrage));

      const forbiddenCreate = await apiRequest(baseUrl, "/admin/reference-data/maitrises-ouvrage", {
        cookie: cookies.chef_service,
        origin,
        method: "POST",
        body: { nom: "Référentiel interdit — test" },
      });
      assert.equal(forbiddenCreate.status, 403, "seul un administrateur peut modifier le référentiel");

      const invalidKind = await apiRequest(baseUrl, "/admin/reference-data/inconnu", {
        cookie,
        origin,
        method: "POST",
        body: { nom: "Type inconnu" },
      });
      assert.equal(invalidKind.status, 400);

      const missingParent = await apiRequest(baseUrl, "/admin/reference-data/services", {
        cookie,
        origin,
        method: "POST",
        body: { nom: "Service sans parent", parentId: 999999 },
      });
      assert.equal(missingParent.status, 400, "un service ne peut pas être créé sans division valide");

      const firstName = "Maîtrise d’ouvrage intégration — source";
      const secondName = "Maîtrise d’ouvrage intégration — cible";
      const createFirst = await apiRequest(baseUrl, "/admin/reference-data/maitrises-ouvrage", {
        cookie,
        origin,
        method: "POST",
        body: { nom: firstName },
      });
      assert.equal(createFirst.status, 200);
      const createdReference = await createFirst.json();
      const firstEntry = createdReference.maitrisesOuvrage.find(entry => entry.nom === firstName);
      assert.ok(firstEntry, "l’entrée créée est renvoyée dans le référentiel");

      const divisionWithService = referenceData.organisation
        .flatMap(direction => direction.divisions)
        .find(entry => entry.services.length > 0 &&
          entry.nom !== roles.find(account => account.key === "chef_service").profile.division);
      assert.ok(divisionWithService, "le référentiel contient au moins un service valide");
      const linkedConvention = await createConvention(baseUrl, cookie, origin, {
        nomConvention: "Test — renommage du référentiel",
        rattachement: divisionWithService.nom,
        responsableProjet: divisionWithService.services[0].nom,
        maitriseOuvrage: [firstName],
      });

      const createSecond = await apiRequest(baseUrl, "/admin/reference-data/maitrises-ouvrage", {
        cookie,
        origin,
        method: "POST",
        body: { nom: secondName },
      });
      assert.equal(createSecond.status, 200);
      const secondEntry = (await createSecond.json()).maitrisesOuvrage.find(entry => entry.nom === secondName);
      assert.ok(secondEntry);

      const duplicate = await apiRequest(baseUrl, "/admin/reference-data/maitrises-ouvrage", {
        cookie,
        origin,
        method: "POST",
        body: { nom: firstName },
      });
      assert.equal(duplicate.status, 409, "les doublons sont refusés");

      const conflictingRename = await apiRequest(
        baseUrl,
        `/admin/reference-data/maitrises-ouvrage/${secondEntry.id}`,
        { cookie, origin, method: "PATCH", body: { nom: firstName } },
      );
      assert.equal(conflictingRename.status, 409, "un renommage vers un nom déjà utilisé est refusé");

      const forbiddenRename = await apiRequest(
        baseUrl,
        `/admin/reference-data/maitrises-ouvrage/${firstEntry.id}`,
        {
          cookie: cookies.chef_service,
          origin,
          method: "PATCH",
          body: { nom: "Renommage interdit" },
        },
      );
      assert.equal(forbiddenRename.status, 403);

      const rename = await apiRequest(
        baseUrl,
        `/admin/reference-data/maitrises-ouvrage/${firstEntry.id}`,
        { cookie, origin, method: "PATCH", body: { nom: "Maîtrise d’ouvrage intégration — renommée" } },
      );
      assert.equal(rename.status, 200);
      const renamedReference = await rename.json();
      assert.ok(renamedReference.maitrisesOuvrage.some(entry => entry.id === firstEntry.id &&
        entry.nom === "Maîtrise d’ouvrage intégration — renommée"));
      const linkedAfterRename = await apiRequest(baseUrl, `/conventions/${linkedConvention.id}`, { cookie });
      assert.equal(linkedAfterRename.status, 200);
      const updatedLinkedConvention = await linkedAfterRename.json();
      assert.deepEqual(
        updatedLinkedConvention.maitriseOuvrage,
        ["Maîtrise d’ouvrage intégration — renommée"],
        "le renommage met à jour les conventions déjà liées à cette entrée",
      );
      const cleanupLinkedConvention = await apiRequest(
        baseUrl,
        `/conventions/${linkedConvention.id}?version=${updatedLinkedConvention.version}`,
        { cookie, origin, method: "DELETE" },
      );
      assert.equal(cleanupLinkedConvention.status, 204, "la convention créée par le test est nettoyée");

      const missingRename = await apiRequest(
        baseUrl,
        "/admin/reference-data/maitrises-ouvrage/999999",
        { cookie, origin, method: "PATCH", body: { nom: "Entrée absente" } },
      );
      assert.equal(missingRename.status, 404);

      const renameDirectionName = "Direction intégration — renommages";
      const createDirection = await apiRequest(baseUrl, "/admin/reference-data/directions", {
        cookie,
        origin,
        method: "POST",
        body: { nom: renameDirectionName },
      });
      assert.equal(createDirection.status, 200);
      const directionEntry = (await createDirection.json()).organisation
        .find(entry => entry.direction === renameDirectionName);
      assert.ok(directionEntry, "la direction de test est créée");

      const divisionName = "Division intégration — source";
      const renamedDivisionName = "Division intégration — renommée";
      const divisionConflictName = "Division intégration — cible";
      const createDivision = async nom => apiRequest(baseUrl, "/admin/reference-data/divisions", {
        cookie,
        origin,
        method: "POST",
        body: { nom, parentId: directionEntry.id },
      });
      const createdDivision = await createDivision(divisionName);
      assert.equal(createdDivision.status, 200);
      const conflictDivision = await createDivision(divisionConflictName);
      assert.equal(conflictDivision.status, 200);
      const referenceAfterDivisions = await (await apiRequest(baseUrl, "/reference-data", { cookie })).json();
      const divisionEntry = referenceAfterDivisions.organisation
        .flatMap(entry => entry.divisions)
        .find(entry => entry.nom === divisionName);
      const divisionConflictEntry = referenceAfterDivisions.organisation
        .flatMap(entry => entry.divisions)
        .find(entry => entry.nom === divisionConflictName);
      assert.ok(divisionEntry);
      assert.ok(divisionConflictEntry);

      const serviceName = "Service intégration — source";
      const renamedServiceName = "Service intégration — renommé";
      const serviceConflictName = "Service intégration — cible";
      const createService = async nom => apiRequest(baseUrl, "/admin/reference-data/services", {
        cookie,
        origin,
        method: "POST",
        body: { nom, parentId: divisionEntry.id },
      });
      const createdService = await createService(serviceName);
      assert.equal(createdService.status, 200);
      const conflictService = await createService(serviceConflictName);
      assert.equal(conflictService.status, 200);
      const referenceAfterServices = await (await apiRequest(baseUrl, "/reference-data", { cookie })).json();
      const serviceEntry = referenceAfterServices.organisation
        .flatMap(entry => entry.divisions)
        .flatMap(entry => entry.services)
        .find(entry => entry.nom === serviceName);
      const serviceConflictEntry = referenceAfterServices.organisation
        .flatMap(entry => entry.divisions)
        .flatMap(entry => entry.services)
        .find(entry => entry.nom === serviceConflictName);
      assert.ok(serviceEntry);
      assert.ok(serviceConflictEntry);

      const renameAccountResponse = await apiRequest(baseUrl, "/admin/users", {
        cookie,
        origin,
        method: "POST",
        body: {
          username: "reference-rename-fixture",
          password: fixturePassword,
          role: "chef_service",
          direction: renameDirectionName,
          division: divisionName,
          service: serviceName,
        },
      });
      assert.equal(renameAccountResponse.status, 201, "le compte lié à la division et au service est créé");
      const renameAccount = await renameAccountResponse.json();
      const renameConvention = await createConvention(baseUrl, cookie, origin, {
        nomConvention: "Test — rattachements après renommage",
        rattachement: divisionName,
        responsableProjet: serviceName,
      });

      const conflictingDivisionRename = await apiRequest(
        baseUrl,
        `/admin/reference-data/divisions/${divisionEntry.id}`,
        { cookie, origin, method: "PATCH", body: { nom: divisionConflictName } },
      );
      assert.equal(conflictingDivisionRename.status, 409, "un doublon de division est refusé");
      const missingDivisionRename = await apiRequest(
        baseUrl,
        "/admin/reference-data/divisions/999999",
        { cookie, origin, method: "PATCH", body: { nom: "Division absente" } },
      );
      assert.equal(missingDivisionRename.status, 404, "une division introuvable est refusée");

      const conflictingServiceRename = await apiRequest(
        baseUrl,
        `/admin/reference-data/services/${serviceEntry.id}`,
        { cookie, origin, method: "PATCH", body: { nom: serviceConflictName } },
      );
      assert.equal(conflictingServiceRename.status, 409, "un doublon de service est refusé");
      const missingServiceRename = await apiRequest(
        baseUrl,
        "/admin/reference-data/services/999999",
        { cookie, origin, method: "PATCH", body: { nom: "Service absent" } },
      );
      assert.equal(missingServiceRename.status, 404, "un service introuvable est refusé");

      const divisionRename = await apiRequest(
        baseUrl,
        `/admin/reference-data/divisions/${divisionEntry.id}`,
        { cookie, origin, method: "PATCH", body: { nom: renamedDivisionName } },
      );
      assert.equal(divisionRename.status, 200);
      const usersAfterDivisionRename = await apiRequest(baseUrl, "/admin/users", { cookie });
      assert.equal(usersAfterDivisionRename.status, 200);
      const renamedAccountAfterDivision = (await usersAfterDivisionRename.json())
        .find(entry => entry.id === renameAccount.id);
      assert.equal(renamedAccountAfterDivision?.division, renamedDivisionName,
        "le renommage de division met à jour l’affectation du compte");
      const conventionAfterDivisionRename = await apiRequest(
        baseUrl,
        `/conventions/${renameConvention.id}`,
        { cookie },
      );
      assert.equal(conventionAfterDivisionRename.status, 200);
      assert.equal((await conventionAfterDivisionRename.json()).rattachement, renamedDivisionName,
        "le renommage de division met à jour le rattachement de la convention");

      const serviceRename = await apiRequest(
        baseUrl,
        `/admin/reference-data/services/${serviceEntry.id}`,
        { cookie, origin, method: "PATCH", body: { nom: renamedServiceName } },
      );
      assert.equal(serviceRename.status, 200);
      const usersAfterServiceRename = await apiRequest(baseUrl, "/admin/users", { cookie });
      assert.equal(usersAfterServiceRename.status, 200);
      const renamedAccountAfterService = (await usersAfterServiceRename.json())
        .find(entry => entry.id === renameAccount.id);
      assert.equal(renamedAccountAfterService?.service, renamedServiceName,
        "le renommage de service met à jour l’affectation du compte");
      const conventionAfterServiceRename = await apiRequest(
        baseUrl,
        `/conventions/${renameConvention.id}`,
        { cookie },
      );
      assert.equal(conventionAfterServiceRename.status, 200);
      const updatedConventionAfterService = await conventionAfterServiceRename.json();
      assert.equal(updatedConventionAfterService.rattachement, renamedDivisionName);
      assert.equal(updatedConventionAfterService.responsableProjet, renamedServiceName,
        "le renommage de service met à jour le responsable de la convention");
      const deleteRenameConvention = await apiRequest(
        baseUrl,
        `/conventions/${renameConvention.id}?version=${updatedConventionAfterService.version}`,
        { cookie, origin, method: "DELETE" },
      );
      assert.equal(deleteRenameConvention.status, 204, "la convention de test est nettoyée");
      const deleteRenameAccount = await apiRequest(baseUrl, `/admin/users/${renameAccount.id}`, {
        cookie,
        origin,
        method: "DELETE",
      });
      assert.equal(deleteRenameAccount.status, 204, "le compte de test est nettoyé");
    });

    await t.test("un montant historique sans détail survit aux modifications des autres années", async () => {
      const c = await createConvention(baseUrl, cookie, origin, {
        nomConvention: "Historique sans détail",
        rattachement: "Direction Générale des Services",
        responsableProjet: "Service Coopération",
      });
      const path = `/conventions/${c.id}`;
      const patch = (version, situationVersements) => apiRequest(baseUrl, path, {
        cookie, origin, method: "PATCH", body: { version, situationVersements },
      });
      const old = { annee: 2023, partenaire: "Région Souss Massa", montantVerse: 1250, tranches: [] };
      assert.equal((await patch(c.version, [old])).status, 400);
      assert.ok(Number.isSafeInteger(c.id));
      run("psql", ["--no-psqlrc", "-qAt", databaseUrl, "-v", "ON_ERROR_STOP=1", "-c",
        `UPDATE conventions SET situation_versements = '${JSON.stringify([old])}'::jsonb WHERE id = ${c.id}`]);
      const next = { ...old, annee: 2024, montantVerse: 25, tranches: [{ montant: 10 }, { montant: 15 }] };
      for (const altered of [[], [{ ...old, montantVerse: 0 }], [{ ...old, montantVerse: 5 }],
        [old, old], [{ ...old, annee: 2022 }], [{ ...old, tranches: [{ montant: 1250 }] }]]) {
        assert.equal((await patch(c.version, altered)).status, 400);
      }
      const result = await patch(c.version, [next, { ...old, partenaire: "Région Souss-Massa" }]);
      const saved = await result.json();
      assert.equal(result.status, 200, JSON.stringify(saved));
      const read = await apiRequest(baseUrl, path, { cookie, origin });
      assert.deepEqual((await read.json()).situationVersements, [old, next]);
      const cleanup = await apiRequest(baseUrl, `${path}?version=${saved.version}`, { cookie, origin, method: "DELETE" });
      assert.ok(cleanup.ok);
    });

    await t.test("la situation des versements respecte les partenaires et préserve les lignes historiques", async () => {
      const partner = `Partenaire de versements — intégration ${Date.now()}`;
      const referenceResponse = await apiRequest(baseUrl, "/admin/reference-data/maitrises-ouvrage", {
        cookie, origin, method: "POST", body: { nom: partner },
      });
      const referenceBody = await referenceResponse.json();
      assert.equal(referenceResponse.status, 200, JSON.stringify(referenceBody));
      assert.ok(referenceBody.maitrisesOuvrage.some(entry => entry.nom === partner),
        "le partenaire de test est présent dans le référentiel");

      const convention = await createConvention(baseUrl, cookie, origin, {
        nomConvention: "Test — partenaires des versements",
        rattachement: "Direction Générale des Services",
        responsableProjet: "Service Coopération",
      });
      assert.deepEqual(convention.situationVersements, []);
      const path = `/conventions/${convention.id}`;
      const update = (version, fields) => apiRequest(baseUrl, path, {
        cookie, origin, method: "PATCH", body: { version, ...fields },
      });
      const payment = {
        annee: 2026, partenaire: partner, montantVerse: 25,
        tranches: [{ montant: 25, dateVersement: "2026-03-15" }],
      };
      const regionalPayment = { ...payment, partenaire: "Région Souss-Massa" };

      const missingPartner = await update(convention.version, { situationVersements: [payment] });
      assert.equal(missingPartner.status, 400);
      assert.match((await missingPartner.json()).error, /ne figure pas parmi les partenaires/);

      const duplicateRegion = await update(convention.version, {
        situationVersements: [
          regionalPayment,
          { ...regionalPayment, partenaire: "Région Souss Massa" },
        ],
      });
      assert.equal(duplicateRegion.status, 400);
      assert.match((await duplicateRegion.json()).error, /une ligne de versement par année/);

      const added = await update(convention.version, {
        partenaires: [partner], situationVersements: [payment, regionalPayment],
      });
      const saved = await added.json();
      assert.equal(added.status, 200, JSON.stringify(saved));
      assert.deepEqual(saved.situationVersements, [
        payment,
        { ...regionalPayment, partenaire: "Région Souss Massa" },
      ]);

      const removedPartner = await update(saved.version, {
        partenaires: [], situationVersements: saved.situationVersements,
      });
      const historical = await removedPartner.json();
      assert.equal(removedPartner.status, 200, JSON.stringify(historical));
      assert.deepEqual(historical.situationVersements, saved.situationVersements);

      const changedHistoricalPayment = await update(historical.version, {
        situationVersements: [{
          ...payment, montantVerse: 30, tranches: [{ montant: 30 }],
        }],
      });
      assert.equal(changedHistoricalPayment.status, 400);
      assert.match((await changedHistoricalPayment.json()).error, /ne figure pas parmi les partenaires/);

      const cleared = await update(historical.version, { situationVersements: [] });
      const clearedConvention = await cleared.json();
      assert.equal(cleared.status, 200, JSON.stringify(clearedConvention));
      assert.deepEqual(clearedConvention.situationVersements, []);
      const cleanup = await apiRequest(baseUrl, `${path}?version=${clearedConvention.version}`, {
        cookie, origin, method: "DELETE",
      });
      assert.equal(cleanup.status, 204);
    });

    await t.test("le tableau d’exploitation est réservé à l’administration", async () => {
      const response = await apiRequest(baseUrl, "/admin/operations", { cookie });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const snapshot = await response.json();
      assert.equal(snapshot.database.status, "ready");
      assert.equal("antivirus" in snapshot, false);
      assert.ok(Number.isInteger(snapshot.requests.total));
      assert.equal(snapshot.scope, "instance");
      assert.equal(JSON.stringify(snapshot).includes("clamscan"), false);
      assert.equal(JSON.stringify(snapshot).includes("/tmp/"), false);

      const forbidden = await apiRequest(baseUrl, "/admin/operations", {
        cookie: cookies.chef_service,
      });
      assert.equal(forbidden.status, 403);
    });

    const missingSessionDate = await apiRequest(baseUrl, "/conventions", {
      cookie,
      origin,
      method: "POST",
      body: {
        nomConvention: "Test — date de session obligatoire",
        rattachement: "Direction de test",
        responsableProjet: "Service de test",
      },
    });
    assert.equal(missingSessionDate.status, 400, "la date de session est obligatoire à la création");

    const uploadSansSession = await apiRequest(baseUrl, "/storage/uploads/request-url", {
      origin,
      method: "POST",
      body: { name: "preuve.pdf", size: 9, contentType: "application/pdf" },
    });
    assert.equal(uploadSansSession.status, 401, "un téléversement nécessite une session");

    const uploadLectureSeule = await apiRequest(baseUrl, "/storage/uploads/request-url", {
      cookie: cookies.directeur_general_services,
      origin,
      method: "POST",
      body: { name: "preuve.pdf", size: 9, contentType: "application/pdf" },
    });
    assert.equal(uploadLectureSeule.status, 403, "un profil en lecture seule ne peut pas réserver un dépôt");

    const uploadTypeIncoherent = await apiRequest(baseUrl, "/storage/uploads/request-url", {
      cookie,
      origin,
      method: "POST",
      body: { name: "preuve.pdf", size: 9, contentType: "application/msword" },
    });
    assert.equal(uploadTypeIncoherent.status, 400, "l’extension et le type MIME doivent correspondre");

    const octetsPdf = Buffer.from("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n");
    const reservationUpload = await apiRequest(baseUrl, "/storage/uploads/request-url", {
      cookie,
      origin,
      method: "POST",
      body: { name: "preuve.pdf", size: octetsPdf.length, contentType: "application/pdf" },
    });
    assert.equal(reservationUpload.status, 200, "un utilisateur autorisé peut réserver un dépôt");
    const ticketUpload = await reservationUpload.json();
    assert.match(ticketUpload.objectPath, /^\/objects\/uploads\/[0-9a-f-]{36}$/i);

    const finalisationTropTot = await apiRequest(baseUrl, "/storage/uploads/complete", {
      cookie,
      origin,
      method: "POST",
      body: { objectPath: ticketUpload.objectPath, name: "preuve.pdf" },
    });
    assert.equal(finalisationTropTot.status, 409, "un dépôt sans octets reçus ne peut pas être finalisé");

    const uploadAutreProprietaire = await fetch(new URL(ticketUpload.uploadURL, baseUrl), {
      method: "PUT",
      headers: {
        cookie: cookies.chef_service,
        origin,
        "content-type": "application/pdf",
      },
    });
    assert.equal(uploadAutreProprietaire.status, 404, "le jeton de dépôt ne peut pas être utilisé par un autre compte");

    const televersement = await fetch(new URL(ticketUpload.uploadURL, baseUrl), {
      method: "PUT",
      headers: {
        cookie,
        origin,
        "content-type": "application/pdf",
        "content-length": String(octetsPdf.length),
      },
      body: octetsPdf,
    });
    assert.equal(televersement.status, 204, "les octets conformes à la taille et au type sont reçus");

    const televersementRejoue = await fetch(new URL(ticketUpload.uploadURL, baseUrl), {
      method: "PUT",
      headers: {
        cookie,
        origin,
        "content-type": "application/pdf",
        "content-length": String(octetsPdf.length),
      },
      body: octetsPdf,
    });
    assert.equal(televersementRejoue.status, 409, "un dépôt reçu est à usage unique");

    await t.test("un document refusé expose son motif dans le journal administrateur", async () => {
      const rejected = await apiRequest(baseUrl, "/storage/uploads/complete", {
        cookie, origin, method: "POST",
        body: { objectPath: ticketUpload.objectPath, name: "preuve.pdf" },
      });
      assert.equal(rejected.status, 423);
      const payload = await rejected.json();
      assert.equal(payload.code, "DOCUMENT_REJECTED");
      assert.equal(payload.reasonCode, undefined, "le motif détaillé reste dans le journal administrateur");

      const entry = await waitForOperationalError(baseUrl, cookie, "DOCUMENT_REJECTED");
      assert.equal(entry.reasonCode, "PDF_TRAILER_INVALID");
      assert.equal(entry.status, 423);
      assert.equal(entry.route, "/storage/uploads/complete");
      assert.equal(entry.category, "document");
    });

    await t.test("les mesures distinguent réception, attente, refus de structure et total", async () => {
      const path = "/admin/operations/document-storage";
      assert.equal((await apiRequest(baseUrl, path, { cookie: cookies.chef_service })).status, 403);
      let metrics;
      for (let attempt = 0; attempt < 50; attempt++) {
        const response = await apiRequest(baseUrl, path, { cookie });
        assert.equal(response.status, 200);
        const data = await response.json();
        assert.equal(data.retentionDays, 30);
        assert.ok(!JSON.stringify(data).includes("preuve.pdf"));
        assert.ok(!JSON.stringify(data).includes(ticketUpload.objectPath));
        metrics = new Map(data.operations.map(row => [row.operation, row]));
        if (["upload_transfer", "validation_wait", "structure_check", "upload_total"].every(k => metrics.has(k))) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.equal(metrics.get("upload_transfer")?.requestCount, 1, "le PUT rejoué est ignoré");
      assert.equal(metrics.get("upload_transfer")?.bytesProcessed, octetsPdf.length);
      assert.equal(metrics.get("validation_wait")?.failedCount, 0);
      assert.equal(metrics.get("structure_check")?.failedCount, 1);
      assert.equal(metrics.get("upload_total")?.failedCount, 1);
      assert.equal(metrics.get("upload_total")?.requestCount, 1);
      assert.equal(metrics.has("document_upload"), false, "aucune écriture pour le PDF refusé");
    });

    await t.test("le journal conserve les sessions et filtre avant de paginer", async () => {
      const path = "/admin/operations/errors";
      async function readPage(query) {
        const response = await apiRequest(baseUrl, path + "?" + query, { cookie });
        assert.equal(response.status, 200);
        return response.json();
      }
      assert.equal((await apiRequest(baseUrl, path + "?category=session", { cookie: cookies.chef_service })).status, 403);
      assert.equal((await apiRequest(baseUrl, path + "?category=unknown", { cookie })).status, 400);
      // Attendre les deux écritures asynchrones avant de comparer les pages.
      const sessionsAvant = (await readPage("category=session&limit=1")).total;
      for (let index = 0; index < 2; index++) {
        assert.equal((await apiRequest(baseUrl, "/auth/me")).status, 401);
      }
      let sessions;
      for (let attempt = 0; attempt < 50; attempt++) {
        sessions = await readPage("category=session&limit=1");
        if (sessions.total >= sessionsAvant + 2) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.ok(sessions.total >= sessionsAvant + 2);
      assert.equal(sessions.items.length, 1);
      assert.equal(sessions.items[0].route, "/auth/me");
      assert.equal(sessions.items[0].status, 401);
      const second = await readPage("category=session&limit=1&offset=1");
      assert.notEqual(second.items[0].id, sessions.items[0].id);
      const incidents = await readPage("category=incidents&limit=100");
      assert.ok(incidents.items.every(item => item.category !== "session"));
      assert.ok(incidents.items.some(item => item.status === 403 && item.category === "security"));
      assert.ok(incidents.items.some(item => item.errorCode === "DOCUMENT_REJECTED"));
      const docs = await readPage("category=document&statusClass=client");
      assert.ok(docs.items.length && docs.items.every(item => item.errorCode === "DOCUMENT_REJECTED"));
      assert.equal((await readPage("category=session&statusClass=server")).total, 0);
      assert.equal((await readPage("category=session")).total + incidents.total, (await readPage("")).total);
    });

    await t.test("la perte d’une connexion PostgreSQL inactive est journalisée et l’API se reconnecte", async () => {
      const terminated = run("psql", ["--no-psqlrc", "-qAt", databaseUrl, "-v", "ON_ERROR_STOP=1", "-c", `
        SELECT pg_terminate_backend(pid)
        FROM pg_stat_activity
        WHERE datname = current_database() AND pid <> pg_backend_pid()
          AND backend_type = 'client backend' AND state = 'idle'
        LIMIT 1
      `]);
      assert.equal(terminated.trim(), "t", "une connexion du pool de l’API de test a été interrompue");

      const entry = await waitForOperationalError(baseUrl, cookie, "IDLE_DATABASE_CONNECTION_LOST");
      assert.equal(entry.databaseCode, "57P01");
      assert.equal(entry.category, "technical");
      assert.equal(entry.databaseSeverity, "FATAL");
      assert.match(entry.databaseRoutine, /^[\w]+$/u);
      assert.equal(entry.databaseMessage, "terminating connection due to administrator command");
      assert.equal(serverProcess.exitCode, null);
      assert.equal((await apiRequest(baseUrl, "/auth/me", { cookie })).status, 200);
    });

    await assertAccountAdminRequired(baseUrl, origin, cookies.chef_service, 403);

    const scopeAccountResponse = await apiRequest(baseUrl, "/admin/users", {
      cookie,
      origin,
      method: "POST",
      body: {
        username: "scope-change-fixture",
        password: fixturePassword,
        role: "chef_service",
        direction,
        division,
        service,
      },
    });
    assert.equal(scopeAccountResponse.status, 201);
    const scopeAccount = await scopeAccountResponse.json();
    const scopeAccountSession = await loginAs(baseUrl, origin, scopeAccount.username);
    const serviceScopeChange = await apiRequest(baseUrl, `/admin/users/${scopeAccount.id}`, {
      cookie,
      origin,
      method: "PATCH",
      body: { service: peerService },
    });
    assert.equal(serviceScopeChange.status, 200, "le périmètre de service peut être modifié");
    assert.equal(
      (await apiRequest(baseUrl, "/auth/me", { cookie: scopeAccountSession })).status,
      401,
      "la session est invalidée après un changement de périmètre",
    );
    const deleteScopeAccount = await apiRequest(baseUrl, `/admin/users/${scopeAccount.id}`, {
      cookie,
      origin,
      method: "DELETE",
    });
    assert.equal(deleteScopeAccount.status, 204);

    const managedAccount = await apiRequest(baseUrl, "/admin/users", {
      cookie,
      origin,
      method: "POST",
      body: {
        username: "admin-managed-account",
        password: fixturePassword,
        role: "directeur_general_services",
        email: "admin-managed@example.ma",
      },
    });
    assert.equal(managedAccount.status, 201, "l'administrateur peut créer un compte");
    const createdAccount = await managedAccount.json();
    assert.equal(createdAccount.username, "admin-managed-account");
    assert.equal(createdAccount.email, "admin-managed@example.ma");
    assert.equal(createdAccount.active, true);
    assert.equal(Object.hasOwn(createdAccount, "passwordHash"), false);

    const accountSession = await loginAs(baseUrl, origin, createdAccount.username);
    const persistedCreate = await apiRequest(baseUrl, "/admin/users", { cookie });
    assert.equal(persistedCreate.status, 200);
    const usersAfterCreate = await persistedCreate.json();
    assert.ok(
      usersAfterCreate.some(user => user.id === createdAccount.id && user.username === "admin-managed-account"),
      "le compte créé est enregistré en base",
    );

    const updateAccount = await apiRequest(baseUrl, `/admin/users/${createdAccount.id}`, {
      cookie,
      origin,
      method: "PATCH",
      body: { username: "admin-managed-account-renamed", email: "managed-renamed@example.ma" },
    });
    assert.equal(updateAccount.status, 200, "l'administrateur peut modifier un compte");
    const updatedAccount = await updateAccount.json();
    assert.equal(updatedAccount.username, "admin-managed-account-renamed");
    assert.equal(updatedAccount.email, "managed-renamed@example.ma");

    const invalidEmail = await apiRequest(baseUrl, `/admin/users/${createdAccount.id}`, {
      cookie,
      origin,
      method: "PATCH",
      body: { email: "adresse-invalide" },
    });
    assert.equal(invalidEmail.status, 400, "une adresse e-mail invalide est refusée");

    const promoteAccount = await apiRequest(baseUrl, `/admin/users/${createdAccount.id}`, {
      cookie,
      origin,
      method: "PATCH",
      body: { role: "admin" },
    });
    assert.equal(promoteAccount.status, 200, "un rôle peut être modifié");
    assert.equal(
      (await apiRequest(baseUrl, "/auth/me", { cookie: accountSession })).status,
      401,
      "la session est invalidée après un changement de rôle",
    );
    const promotedAccountSession = await loginAs(baseUrl, origin, "admin-managed-account-renamed");
    const restoreAccountRole = await apiRequest(baseUrl, `/admin/users/${createdAccount.id}`, {
      cookie,
      origin,
      method: "PATCH",
      body: { role: "directeur_general_services" },
    });
    assert.equal(restoreAccountRole.status, 200);
    assert.equal(
      (await apiRequest(baseUrl, "/auth/me", { cookie: promotedAccountSession })).status,
      401,
      "la session est aussi invalidée lors d'un changement de rôle vers un profil de lecture seule",
    );
    const accountSessionAfterRoleChange = await loginAs(baseUrl, origin, "admin-managed-account-renamed");

    const deactivateAccount = await apiRequest(baseUrl, `/admin/users/${createdAccount.id}`, {
      cookie,
      origin,
      method: "PATCH",
      body: { active: false },
    });
    assert.equal(deactivateAccount.status, 200, "l'administrateur peut désactiver un compte");
    assert.equal((await deactivateAccount.json()).active, false);
    const usersAfterDeactivate = await apiRequest(baseUrl, "/admin/users", { cookie });
    assert.equal(usersAfterDeactivate.status, 200);
    const deactivatedUser = (await usersAfterDeactivate.json()).find(user => user.id === createdAccount.id);
    assert.equal(deactivatedUser?.username, "admin-managed-account-renamed");
    assert.equal(deactivatedUser?.active, false, "la désactivation est persistée");

    const disabledSession = await apiRequest(baseUrl, "/auth/me", { cookie: accountSessionAfterRoleChange });
    assert.equal(disabledSession.status, 401, "la session d'un compte désactivé ne donne plus accès");

    const deleteAccount = await apiRequest(baseUrl, `/admin/users/${createdAccount.id}`, {
      cookie,
      origin,
      method: "DELETE",
    });
    assert.equal(deleteAccount.status, 204, "l'administrateur peut supprimer un compte");
    const usersAfterDelete = await apiRequest(baseUrl, "/admin/users", { cookie });
    assert.equal(usersAfterDelete.status, 200);
    assert.equal(
      (await usersAfterDelete.json()).some(user => user.id === createdAccount.id),
      false,
      "la suppression est persistée",
    );

    const ownService = await createConvention(baseUrl, cookie, origin, {
      nomConvention: "Test périmètre — service propre",
      rattachement: division,
      responsableProjet: service,
    });
    await t.test("l’audit admin est paginé, filtrable et protégé", async () => {
      const page = await apiRequest(baseUrl, "/admin/audit?limit=1&offset=0", { cookie });
      assert.equal(page.status, 200);
      const firstPage = await page.json();
      assert.ok(Number.isInteger(firstPage.total) && firstPage.total > 0);
      assert.ok(firstPage.items.length <= 1, "la limite de pagination est appliquée");

      const conventionAudit = await apiRequest(
        baseUrl,
        `/admin/audit?conventionId=${ownService.id}`,
        { cookie },
      );
      assert.equal(conventionAudit.status, 200);
      const filteredAudit = await conventionAudit.json();
      assert.ok(filteredAudit.total > 0, "la création de convention est conservée dans l’audit");
      assert.ok(filteredAudit.items.every(item => item.conventionId === ownService.id));

      const invalidPage = await apiRequest(baseUrl, "/admin/audit?limit=201", { cookie });
      assert.equal(invalidPage.status, 400);
      const invalidConvention = await apiRequest(baseUrl, "/admin/audit?conventionId=0", { cookie });
      assert.equal(invalidConvention.status, 400);

      const forbidden = await apiRequest(baseUrl, "/admin/audit", { cookie: cookies.chef_service });
      assert.equal(forbidden.status, 403, "l’audit est réservé à l’administration");
    });
    const peerServiceConvention = await createConvention(baseUrl, cookie, origin, {
      nomConvention: "Test périmètre — service voisin",
      rattachement: division,
      responsableProjet: peerService,
    });
    const conventionAvecDocumentVoisin = insertConventionWithDocument(
      "Test périmètre — document d'un service voisin",
      division,
      peerService,
      "/objects/documents/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );
    await t.test("une pièce jointe hors périmètre ne peut pas être téléchargée", async () => {
      const objectPath = "/objects/documents/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const documentName = "piece-fictive-perimetre.pdf";
      const documentBytes = buildMinimalPdf();
      storeVerifiedDocument(objectPath, documentName, documentBytes);

      const authorizedDownload = await apiRequest(
        baseUrl,
        `/conventions/${conventionAvecDocumentVoisin.id}/documents/documentConvention`,
        { cookie: cookies.chef_division },
      );
      assert.equal(
        authorizedDownload.status,
        200,
        "la pièce fictive existante doit être téléchargeable par le chef de la division concernée",
      );
      assert.match(
        authorizedDownload.headers.get("content-disposition") ?? "",
        /piece-fictive-perimetre\.pdf/u,
      );
      assert.deepEqual(
        Buffer.from(await authorizedDownload.arrayBuffer()),
        documentBytes,
        "le compte autorisé reçoit bien le contenu du fichier enregistré dans le stockage de test",
      );
      const storageRequestsAfterAuthorizedDownload = objectStorageRequestCount;
      assert.ok(storageRequestsAfterAuthorizedDownload > 0, "le téléchargement autorisé doit consulter le stockage");

      const unauthorizedDownload = await apiRequest(
        baseUrl,
        `/conventions/${conventionAvecDocumentVoisin.id}/documents/documentConvention`,
        { cookie: cookies.chef_service },
      );
      assert.equal(
        unauthorizedDownload.status,
        404,
        "le chef de service ne peut pas télécharger la pièce jointe d'une convention d'un autre service",
      );
      assert.equal(
        objectStorageRequestCount,
        storageRequestsAfterAuthorizedDownload,
        "le refus de périmètre intervient avant tout nouvel accès au stockage",
      );
    });
    const divisionWithoutService = insertDivisionConventionWithoutResponsable(
      "Test périmètre — service non renseigné",
      division,
    );
    const otherDivisionConvention = await createConvention(baseUrl, cookie, origin, {
      nomConvention: "Test périmètre — autre division",
      rattachement: otherDivision,
      responsableProjet: otherDivisionService,
    });
    const otherDirectionConvention = await createConvention(baseUrl, cookie, origin, {
      nomConvention: "Test périmètre — autre direction",
      rattachement: otherDirectionDivision,
      responsableProjet: otherDirectionService,
    });
    const dgsConvention = await createConvention(baseUrl, cookie, origin, {
      nomConvention: "Test périmètre — DGS",
      rattachement: "Direction Générale des Services",
      responsableProjet: dgsService,
    });
    const notificationDgs = (await notificationsFor(baseUrl, cookies.directeur_general_services, dgsConvention.id))[0];
    assert.equal(notificationDgs?.kind, "creation", "la DGS reçoit la création d'un service qui lui est rattaché");
    assert.equal(notificationDgs?.actorUsername, "admin", "la notification identifie son auteur");
    assert.equal(notificationDgs?.conventionName, dgsConvention.nomConvention);
    const unattachedConvention = insertUnattachedConvention(
      "Test périmètre — sans rattachement historique",
    );
    const unattachedHistoricalConvention = insertUnattachedHistoricalConvention(
      "Test périmètre — service connu sans rattachement",
      service,
    );

    const expectedAll = [
      ownService.nomConvention,
      peerServiceConvention.nomConvention,
      conventionAvecDocumentVoisin.nomConvention,
      divisionWithoutService.nomConvention,
      otherDivisionConvention.nomConvention,
      otherDirectionConvention.nomConvention,
      dgsConvention.nomConvention,
      unattachedConvention.nomConvention,
      unattachedHistoricalConvention.nomConvention,
      conventionFiche.nomConvention,
    ];
    const adminList = await apiRequest(baseUrl, "/conventions", { cookie });
    assert.equal(adminList.status, 200);
    assertConventionNames(
      await adminList.json(),
      expectedAll,
      "l’administrateur conserve la lecture globale des conventions",
    );
    const chefServiceList = await apiRequest(baseUrl, "/conventions", {
      cookie: cookies.chef_service,
    });
    assert.equal(chefServiceList.status, 200);
    const chefServiceData = await chefServiceList.json();
    assertConventionNames(chefServiceData, [ownService.nomConvention], "le chef de service ne voit que son service");
    assert.equal(chefServiceData.total, 1);

    const chefServiceFilter = await apiRequest(
      baseUrl,
      `/conventions?rattachement=${encodeURIComponent(otherDivision)}&responsableProjet=${encodeURIComponent(otherDivisionService)}`,
      { cookie: cookies.chef_service },
    );
    assert.equal(chefServiceFilter.status, 200);
    assertConventionNames(await chefServiceFilter.json(), [], "un filtre hors périmètre ne doit pas élargir la liste");
    const chefServiceOtherId = await apiRequest(baseUrl, `/conventions/${peerServiceConvention.id}`, {
      cookie: cookies.chef_service,
    });
    assert.equal(chefServiceOtherId.status, 404, "un identifiant voisin ne donne pas accès à une autre convention");
    const chefServiceUnattachedId = await apiRequest(baseUrl, `/conventions/${unattachedConvention.id}`, {
      cookie: cookies.chef_service,
    });
    assert.equal(chefServiceUnattachedId.status, 404, "une convention sans rattachement n'est pas attribuée au service");
    const chefServiceHistoricalId = await apiRequest(
      baseUrl,
      `/conventions/${unattachedHistoricalConvention.id}`,
      { cookie: cookies.chef_service },
    );
    assert.equal(chefServiceHistoricalId.status, 404, "le service historique seul ne rattache pas implicitement la convention");

    const chefDivisionList = await apiRequest(baseUrl, "/conventions", {
      cookie: cookies.chef_division,
    });
    assert.equal(chefDivisionList.status, 200);
    const chefDivisionData = await chefDivisionList.json();
    assertConventionNames(
      chefDivisionData,
      [
        ownService.nomConvention,
        peerServiceConvention.nomConvention,
        conventionAvecDocumentVoisin.nomConvention,
        divisionWithoutService.nomConvention,
      ],
      "le chef de division voit les services de sa division, pas les autres rattachements",
    );
    const chefDivisionFilter = await apiRequest(
      baseUrl,
      `/conventions?rattachement=${encodeURIComponent(otherDivision)}`,
      { cookie: cookies.chef_division },
    );
    assert.equal(chefDivisionFilter.status, 200);
    assertConventionNames(await chefDivisionFilter.json(), [], "un filtre explicite ne doit pas outrepasser le périmètre de division");
    const chefDivisionOtherId = await apiRequest(baseUrl, `/conventions/${otherDivisionConvention.id}`, {
      cookie: cookies.chef_division,
    });
    assert.equal(chefDivisionOtherId.status, 404);
    const chefDivisionUnattachedId = await apiRequest(baseUrl, `/conventions/${unattachedConvention.id}`, {
      cookie: cookies.chef_division,
    });
    assert.equal(chefDivisionUnattachedId.status, 404, "une convention sans rattachement n'est pas attribuée à la division");
    const chefDivisionHistoricalId = await apiRequest(
      baseUrl,
      `/conventions/${unattachedHistoricalConvention.id}`,
      { cookie: cookies.chef_division },
    );
    assert.equal(chefDivisionHistoricalId.status, 404, "un service historique sans rattachement ne donne pas accès à la convention");

    for (const role of ["directeur", "directeur_general_services"]) {
      const response = await apiRequest(baseUrl, "/conventions", { cookie: cookies[role] });
      assert.equal(response.status, 200);
      assertConventionNames(await response.json(), expectedAll, `${role} conserve la lecture transversale, y compris sans rattachement`);
    }

    const chefServiceUpdate = await apiRequest(baseUrl, `/conventions/${ownService.id}`, {
      cookie: cookies.chef_service,
      origin,
      method: "PATCH",
      body: { version: ownService.version, nomConvention: "Test périmètre — service modifié" },
    });
    assert.equal(chefServiceUpdate.status, 200, "le chef de service peut modifier une convention de son service");
    const serviceReadAfterUpdate = await apiRequest(baseUrl, `/conventions/${ownService.id}`, {
      cookie: cookies.chef_service,
    });
    assert.equal(serviceReadAfterUpdate.status, 200);
    assert.equal(
      (await serviceReadAfterUpdate.json()).nomConvention,
      "Test périmètre — service modifié",
      "la modification est persistée et visible à la relecture",
    );
    const staleServiceUpdate = await apiRequest(baseUrl, `/conventions/${ownService.id}`, {
      cookie: cookies.chef_service,
      origin,
      method: "PATCH",
      body: { version: ownService.version, nomConvention: "Modification avec version périmée" },
    });
    assert.equal(staleServiceUpdate.status, 409, "une version périmée ne doit pas écraser une modification");
    const chefServiceEscalation = await apiRequest(baseUrl, `/conventions/${ownService.id}`, {
      cookie: cookies.chef_service,
      origin,
      method: "PATCH",
      body: { version: ownService.version + 1, responsableProjet: peerService },
    });
    assert.equal(chefServiceEscalation.status, 403, "le chef de service ne peut pas réaffecter une convention à un service voisin");
    const chefServiceUpdateOther = await apiRequest(baseUrl, `/conventions/${peerServiceConvention.id}`, {
      cookie: cookies.chef_service,
      origin,
      method: "PATCH",
      body: { version: peerServiceConvention.version, nomConvention: "Modification hors service" },
    });
    assert.equal(chefServiceUpdateOther.status, 404);
    const chefServiceDeleteOther = await apiRequest(
      baseUrl,
      `/conventions/${peerServiceConvention.id}?version=${peerServiceConvention.version}`,
      { cookie: cookies.chef_service, origin, method: "DELETE" },
    );
    assert.equal(chefServiceDeleteOther.status, 404);
    const chefServiceCreate = await createConvention(baseUrl, cookies.chef_service, origin, {
      nomConvention: "Test périmètre — création du service",
    });
    assert.equal(chefServiceCreate.rattachement, division);
    assert.equal(chefServiceCreate.responsableProjet, service);
    const serviceOwnedDetail = await apiRequest(baseUrl, `/conventions/${chefServiceCreate.id}`, {
      cookie: cookies.chef_service,
    });
    assert.equal(serviceOwnedDetail.status, 200, "le chef de service peut relire sa convention créée");
    assert.equal(
      (await notificationsFor(baseUrl, cookies.chef_division, chefServiceCreate.id))[0]?.kind,
      "creation",
      "la création d'un chef de service avertit son chef de division",
    );
    assert.equal(
      (await notificationsFor(baseUrl, cookies.chef_service, chefServiceCreate.id)).length,
      0,
      "l'auteur ne reçoit pas de notification sur sa propre création",
    );
    const serviceDeleteFixture = await createConvention(baseUrl, cookies.chef_service, origin, {
      nomConvention: "Test périmètre — suppression du service",
    });
    const serviceDelete = await apiRequest(
      baseUrl,
      `/conventions/${serviceDeleteFixture.id}?version=${serviceDeleteFixture.version}`,
      { cookie: cookies.chef_service, origin, method: "DELETE" },
    );
    assert.equal(serviceDelete.status, 204, "le chef de service peut supprimer une convention de son service");
    assert.equal(
      (await apiRequest(baseUrl, `/conventions/${serviceDeleteFixture.id}`, { cookie: cookies.chef_service })).status,
      404,
      "la convention supprimée n’est plus accessible au chef de service",
    );

    let revision = chefServiceCreate.version;
    for (const commentaire of ["Première correction", "Deuxième correction"]) {
      const update = await apiRequest(baseUrl, `/conventions/${chefServiceCreate.id}`, {
        cookie: cookies.chef_service,
        origin,
        method: "PATCH",
        body: { version: revision, commentaires: commentaire },
      });
      assert.equal(update.status, 200, "la correction doit être enregistrée");
      revision = (await update.json()).version;
    }
    let corrections = await notificationsFor(baseUrl, cookies.chef_division, chefServiceCreate.id);
    const correctionGroupee = corrections.find(item => item.kind === "minor");
    assert.equal(correctionGroupee?.eventCount, 2, "les corrections rapprochées sont regroupées");
    assert.match(correctionGroupee?.summary ?? "", /regroupés/);

    const sameValueUpdate = await apiRequest(baseUrl, `/conventions/${chefServiceCreate.id}`, {
      cookie: cookies.chef_service,
      origin,
      method: "PATCH",
      body: { version: revision, commentaires: "Deuxième correction" },
    });
    assert.equal(sameValueUpdate.status, 200);
    revision = (await sameValueUpdate.json()).version;
    corrections = await notificationsFor(baseUrl, cookies.chef_division, chefServiceCreate.id);
    assert.equal(corrections.find(item => item.kind === "minor")?.eventCount, 2, "une valeur inchangée ne crée pas de nouvel événement");

    const versionConcurrente = revision;
    const concurrentes = await Promise.all([
      apiRequest(baseUrl, `/conventions/${chefServiceCreate.id}`, {
        cookie: cookies.chef_service, origin, method: "PATCH",
        body: { version: versionConcurrente, commentaires: "Correction concurrente A" },
      }),
      apiRequest(baseUrl, `/conventions/${chefServiceCreate.id}`, {
        cookie: cookies.chef_service, origin, method: "PATCH",
        body: { version: versionConcurrente, commentaires: "Correction concurrente B" },
      }),
    ]);
    assert.deepEqual(
      concurrentes.map(response => response.status).sort(),
      [200, 409],
      "une seule modification concurrente sur la même version est acceptée",
    );
    const modificationGagnee = concurrentes.find(response => response.status === 200);
    assert.ok(modificationGagnee);
    revision = (await modificationGagnee.json()).version;
    corrections = await notificationsFor(baseUrl, cookies.chef_division, chefServiceCreate.id);
    assert.equal(
      corrections.find(item => item.kind === "minor")?.eventCount,
      3,
      "une seule des corrections concurrentes est regroupée",
    );

    vieillirNotification(corrections.find(item => item.kind === "minor").id);
    const correctionAprèsFenêtre = await apiRequest(baseUrl, `/conventions/${chefServiceCreate.id}`, {
      cookie: cookies.chef_service,
      origin,
      method: "PATCH",
      body: { version: revision, commentaires: "Correction après expiration du regroupement" },
    });
    assert.equal(correctionAprèsFenêtre.status, 200);
    revision = (await correctionAprèsFenêtre.json()).version;
    corrections = await notificationsFor(baseUrl, cookies.chef_division, chefServiceCreate.id);
    const notificationsMineures = corrections.filter(item => item.kind === "minor");
    assert.equal(notificationsMineures.length, 2, "une correction après dix minutes ouvre un nouveau regroupement");
    assert.deepEqual(
      notificationsMineures.map(item => item.eventCount).sort(),
      [1, 3],
      "les événements antérieurs restent conservés dans leur groupe",
    );

    const notificationPersonnelle = corrections.find(item => item.kind === "minor");
    assert.ok(notificationPersonnelle);
    const lectureInterdite = await apiRequest(baseUrl, `/notifications/${notificationPersonnelle.id}/read`, {
      cookie: cookies.chef_service,
      origin,
      method: "PATCH",
      body: { observedAt: notificationPersonnelle.updatedAt },
    });
    assert.equal(lectureInterdite.status, 404, "un utilisateur ne peut pas lire la notification d'un autre");
    const lectureInvalide = await apiRequest(baseUrl, `/notifications/${notificationPersonnelle.id}/read`, {
      cookie: cookies.chef_division,
      origin,
      method: "PATCH",
      body: { observedAt: null },
    });
    assert.equal(lectureInvalide.status, 400, "une date d'observation invalide est refusée");
    const lecture = await apiRequest(baseUrl, `/notifications/${notificationPersonnelle.id}/read`, {
      cookie: cookies.chef_division,
      origin,
      method: "PATCH",
      body: { observedAt: notificationPersonnelle.updatedAt },
    });
    assert.equal(lecture.status, 204, "le destinataire peut marquer sa notification comme lue");
    const correctionAprèsLecture = await apiRequest(baseUrl, `/conventions/${chefServiceCreate.id}`, {
      cookie: cookies.chef_service,
      origin,
      method: "PATCH",
      body: { version: revision, commentaires: "Correction après lecture" },
    });
    assert.equal(correctionAprèsLecture.status, 200);
    revision = (await correctionAprèsLecture.json()).version;
    corrections = await notificationsFor(baseUrl, cookies.chef_division, chefServiceCreate.id);
    const nouvelleAprèsLecture = corrections.filter(item => item.kind === "minor")[0];
    assert.ok(nouvelleAprèsLecture);
    assert.notEqual(nouvelleAprèsLecture.id, notificationPersonnelle.id);
    assert.equal(nouvelleAprèsLecture.eventCount, 1, "une correction postérieure à la lecture crée une nouvelle notification");

    const avantChangementImportant = await apiRequest(baseUrl, "/notifications?limit=50", {
      cookie: cookies.chef_division,
    });
    const instantObserve = (await avantChangementImportant.json()).asOf;
    const changementImportant = await apiRequest(baseUrl, `/conventions/${chefServiceCreate.id}`, {
      cookie: cookies.chef_service,
      origin,
      method: "PATCH",
      body: { version: revision, contributionRegion: 100 },
    });
    assert.equal(changementImportant.status, 200);
    revision = (await changementImportant.json()).version;
    corrections = await notificationsFor(baseUrl, cookies.chef_division, chefServiceCreate.id);
    const notificationImportante = corrections.find(item => item.kind === "important");
    assert.ok(notificationImportante, "la modification budgétaire produit une notification importante");
    assert.ok(notificationImportante.changedFields.includes("Contribution de la Région"));
    const lectureTout = await apiRequest(baseUrl, "/notifications/read-all", {
      cookie: cookies.chef_division,
      origin,
      method: "PATCH",
      body: { observedAt: instantObserve },
    });
    assert.equal(lectureTout.status, 204);
    assert.equal(
      (await notificationsFor(baseUrl, cookies.chef_division, chefServiceCreate.id))
        .find(item => item.id === notificationImportante.id)?.readAt,
      null,
      "le marquage global ne masque pas une notification créée après l'instant observé",
    );

    const chefServiceCreateOther = await apiRequest(baseUrl, "/conventions", {
      cookie: cookies.chef_service,
      origin,
      method: "POST",
      body: {
        nomConvention: "Test périmètre — création interdite",
        objetConventionFr: "Convention fictive hors périmètre",
        session: "2026-01-01",
        rattachement: division,
        responsableProjet: peerService,
      },
    });
    assert.equal(chefServiceCreateOther.status, 403);

    const chefDivisionUpdateOther = await apiRequest(baseUrl, `/conventions/${otherDivisionConvention.id}`, {
      cookie: cookies.chef_division,
      origin,
      method: "PATCH",
      body: {
        version: otherDivisionConvention.version,
        rattachement: division,
        responsableProjet: service,
      },
    });
    assert.equal(chefDivisionUpdateOther.status, 404, "un identifiant hors division reste inaccessible même si le corps demande une réaffectation locale");
    const chefDivisionEscalation = await apiRequest(baseUrl, `/conventions/${peerServiceConvention.id}`, {
      cookie: cookies.chef_division,
      origin,
      method: "PATCH",
      body: {
        version: peerServiceConvention.version,
        rattachement: otherDivision,
        responsableProjet: otherDivisionService,
      },
    });
    assert.equal(chefDivisionEscalation.status, 403, "le chef de division ne peut pas déplacer une convention hors de sa division");
    const chefDivisionUpdate = await apiRequest(baseUrl, `/conventions/${peerServiceConvention.id}`, {
      cookie: cookies.chef_division,
      origin,
      method: "PATCH",
      body: { version: peerServiceConvention.version, nomConvention: "Test périmètre — division modifiée" },
    });
    assert.equal(chefDivisionUpdate.status, 200, "le chef de division peut modifier une convention de sa division");
    const chefDivisionCreate = await createConvention(baseUrl, cookies.chef_division, origin, {
      nomConvention: "Test périmètre — création de division",
      responsableProjet: service,
    });
    assert.equal(chefDivisionCreate.rattachement, division);
    const divisionOwnedDetail = await apiRequest(baseUrl, `/conventions/${chefDivisionCreate.id}`, {
      cookie: cookies.chef_division,
    });
    assert.equal(divisionOwnedDetail.status, 200, "le chef de division peut relire sa convention créée");
    const divisionDeleteFixture = await createConvention(baseUrl, cookies.chef_division, origin, {
      nomConvention: "Test périmètre — suppression de division",
      responsableProjet: service,
    });
    const divisionDelete = await apiRequest(
      baseUrl,
      `/conventions/${divisionDeleteFixture.id}?version=${divisionDeleteFixture.version}`,
      { cookie: cookies.chef_division, origin, method: "DELETE" },
    );
    assert.equal(divisionDelete.status, 204, "le chef de division peut supprimer une convention de sa division");
    assert.equal(
      (await apiRequest(baseUrl, `/conventions/${divisionDeleteFixture.id}`, { cookie: cookies.chef_division })).status,
      404,
      "la convention supprimée n’est plus accessible au chef de division",
    );
    const notificationService = (await notificationsFor(baseUrl, cookies.chef_service, chefDivisionCreate.id))[0];
    assert.equal(notificationService?.kind, "creation", "la création d'un chef de division avertit le chef de service concerné");
    assert.equal(notificationService?.actorUsername, "chef-division-fixture");
    const chefDivisionCreateOther = await apiRequest(baseUrl, "/conventions", {
      cookie: cookies.chef_division,
      origin,
      method: "POST",
      body: {
        nomConvention: "Test périmètre — création hors division",
        objetConventionFr: "Convention fictive hors division",
        session: "2026-01-01",
        rattachement: otherDivision,
        responsableProjet: otherDivisionService,
      },
    });
    assert.equal(chefDivisionCreateOther.status, 403);
    const chefDivisionDeleteOther = await apiRequest(
      baseUrl,
      `/conventions/${otherDivisionConvention.id}?version=${otherDivisionConvention.version}`,
      { cookie: cookies.chef_division, origin, method: "DELETE" },
    );
    assert.equal(chefDivisionDeleteOther.status, 404);

    const reaffectation = await apiRequest(baseUrl, `/conventions/${chefServiceCreate.id}`, {
      cookie,
      origin,
      method: "PATCH",
      body: { version: revision, rattachement: otherDivision, responsableProjet: otherDivisionService },
    });
    assert.equal(reaffectation.status, 200);
    assert.equal(
      (await notificationsFor(baseUrl, cookies.chef_division, chefServiceCreate.id)).length,
      0,
      "les anciennes notifications disparaissent quand la convention quitte le périmètre du destinataire",
    );
    assert.equal(
      (await notificationsFor(baseUrl, cookies.chef_service, chefServiceCreate.id)).length,
      0,
      "la réaffectation retire aussi l'accès des autres anciens destinataires",
    );
    const reaffectee = await reaffectation.json();
    const suppressionAvecVersionPerimee = await apiRequest(
      baseUrl,
      `/conventions/${chefServiceCreate.id}?version=${chefServiceCreate.version}`,
      { cookie, origin, method: "DELETE" },
    );
    assert.equal(suppressionAvecVersionPerimee.status, 409, "la suppression refuse une version devenue périmée");
    const suppression = await apiRequest(
      baseUrl,
      `/conventions/${chefServiceCreate.id}?version=${reaffectee.version}`,
      { cookie, origin, method: "DELETE" },
    );
    assert.equal(suppression.status, 204);
    assert.equal(
      (await apiRequest(baseUrl, `/conventions/${chefServiceCreate.id}`, { cookie })).status,
      404,
      "une convention supprimée ne peut plus être relue",
    );
    assert.equal(
      (await notificationsFor(baseUrl, cookie, chefServiceCreate.id)).length,
      0,
      "une convention supprimée n'expose plus ses notifications, même à l'administration",
    );

    for (const role of ["directeur", "directeur_general_services"]) {
      const deniedCreate = await apiRequest(baseUrl, "/conventions", {
        cookie: cookies[role],
        origin,
        method: "POST",
        body: { nomConvention: `Test périmètre — création interdite ${role}` },
      });
      assert.equal(deniedCreate.status, 403, `${role} ne peut pas créer de convention`);
      const deniedUpdate = await apiRequest(baseUrl, `/conventions/${ownService.id}`, {
        cookie: cookies[role],
        origin,
        method: "PATCH",
        body: { version: ownService.version + 1 },
      });
      assert.equal(deniedUpdate.status, 403, `${role} ne peut pas modifier de convention`);
      const deniedDelete = await apiRequest(
        baseUrl,
        `/conventions/${ownService.id}?version=${ownService.version + 1}`,
        { cookie: cookies[role], origin, method: "DELETE" },
      );
      assert.equal(deniedDelete.status, 403, `${role} ne peut pas supprimer de convention`);
    }

    await t.test("le rate limiting bloque la treizième tentative de connexion", async () => {
      const username = "rate-limit-integration-fixture";
      for (let attempt = 1; attempt <= 12; attempt++) {
        const response = await apiRequest(baseUrl, "/auth/login", {
          origin,
          method: "POST",
          body: { username, password: "incorrect-password" },
        });
        assert.equal(response.status, 401, `la tentative ${attempt} doit rester une erreur d'identifiants`);
      }
      const blocked = await apiRequest(baseUrl, "/auth/login", {
        origin,
        method: "POST",
        body: { username, password: "incorrect-password" },
      });
      assert.equal(blocked.status, 429);
      assert.ok(Number(blocked.headers.get("retry-after")) > 0);
    });

    await t.test("l’export Excel respecte le périmètre et produit un classeur lisible", async () => {
      const response = await apiRequest(baseUrl, "/conventions/export", {
        cookie: cookies.chef_service,
      });
      assert.equal(response.status, 200);
      assert.match(
        response.headers.get("content-type") ?? "",
        /application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/,
      );
      assert.match(response.headers.get("content-disposition") ?? "", /attachment; filename="conventions-/);
      assert.equal(response.headers.get("cache-control"), "private, no-store");

      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
      const sheet = workbook.getWorksheet("Conventions");
      assert.ok(sheet, "le classeur contient la feuille Conventions");
      assert.equal(sheet.getCell(1, 1).value, "Convention visée");
      const names = [];
      sheet.eachRow((row, rowNumber) => {
        if (rowNumber > 1 && typeof row.getCell(1).value === "string") names.push(row.getCell(1).value);
      });
      assert.deepEqual(
        names.sort(),
        ["Test périmètre — création de division", "Test périmètre — service modifié"].sort(),
        "l'export inclut toutes les conventions du service, quel que soit leur créateur",
      );
    });

    const logout = await fetch(`${baseUrl}/auth/logout`, {
      method: "POST",
      headers: { origin, cookie },
    });
    assert.equal(logout.status, 204);

    const revokedSession = await fetch(`${baseUrl}/auth/me`, {
      headers: { cookie },
    });
    assert.equal(revokedSession.status, 401);
  } finally {
    if (serverProcess.exitCode === null) {
      serverProcess.kill("SIGTERM");
      await Promise.race([
        new Promise(resolveExit => serverProcess.once("exit", resolveExit)),
        new Promise(resolveTimeout => setTimeout(resolveTimeout, 5_000)),
      ]);
      if (serverProcess.exitCode === null) serverProcess.kill("SIGKILL");
    }
  }
});
