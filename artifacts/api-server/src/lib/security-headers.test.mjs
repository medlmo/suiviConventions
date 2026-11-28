import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import test from "node:test";
import securityHeaders from "./security-headers.ts";

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const workspaceRoot = resolve(packageDirectory, "../..");
const originalNodeEnv = process.env.NODE_ENV;

async function withApiServer(handler, run) {
  const app = express();
  app.set("trust proxy", 1);
  app.use("/api", securityHeaders);
  app.get("/api/healthz", handler);

  const server = createServer(app);
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolveListen);
  });

  try {
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    await run(`http://127.0.0.1:${address.port}/api/healthz`);
  } finally {
    await new Promise((resolveClose, reject) => {
      server.close(error => error ? reject(error) : resolveClose());
    });
  }
}

test.after(() => {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;
});

test("les réponses API gardent les en-têtes anti-cadrage et de référent", async () => {
  process.env.NODE_ENV = "test";
  await withApiServer((_req, res) => res.status(401).json({ error: "Non autorisé" }), async url => {
    const response = await fetch(url);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.equal(response.headers.get("strict-transport-security"), null);
  });
});

test("HSTS est réservé aux réponses HTTPS de production", async () => {
  process.env.NODE_ENV = "production";
  await withApiServer((_req, res) => res.json({ status: "ok" }), async url => {
    const httpResponse = await fetch(url, {
      headers: { "x-forwarded-proto": "http" },
    });
    assert.equal(httpResponse.headers.get("strict-transport-security"), null);

    const httpsResponse = await fetch(url, {
      headers: { "x-forwarded-proto": "https" },
    });
    assert.equal(httpsResponse.status, 200);
    assert.equal(httpsResponse.headers.get("strict-transport-security"), "max-age=31536000");
    assert.equal(httpsResponse.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(httpsResponse.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  });
});

test("le middleware est branché sur l’API et le site publié configure ses réponses", () => {
  const appSource = readFileSync(resolve(packageDirectory, "src/app.ts"), "utf8");
  assert.match(appSource, /import securityHeaders from "\.\/lib\/security-headers"/);
  assert.match(appSource, /app\.use\(securityHeaders\)/);

  const replConfig = readFileSync(resolve(workspaceRoot, ".replit"), "utf8");
  const headerBlocks = replConfig.split(/(?=\[\[deployment\.responseHeaders\]\])/)
    .filter(block => block.startsWith("[[deployment.responseHeaders]]"));
  const expected = new Map([
    ["Strict-Transport-Security", "max-age=31536000"],
    ["X-Frame-Options", "SAMEORIGIN"],
    ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ]);

  for (const [name, value] of expected) {
    assert.ok(
      headerBlocks.some(block =>
        /^\s*path\s*=\s*"\/\*"\s*$/m.test(block) &&
        new RegExp(`^\\s*name\\s*=\\s*"${name}"\\s*$`, "m").test(block) &&
        new RegExp(`^\\s*value\\s*=\\s*"${value}"\\s*$`, "m").test(block),
      ),
      `.replit doit publier ${name}: ${value} sur /*`,
    );
  }
});
