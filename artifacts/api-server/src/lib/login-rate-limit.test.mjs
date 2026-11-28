import assert from "node:assert/strict";
import test from "node:test";
import {
  reserveLoginAttempt,
  reserveLoginVerification,
  resetLoginAttempts,
} from "./login-rate-limit.ts";

test("la limite par identifiant bloque après douze essais et une réussite réinitialise seulement ce couple", () => {
  const username = "pair-limit-fixture";
  const ip = "198.51.100.31";

  for (let attempt = 0; attempt < 12; attempt++) {
    assert.equal(reserveLoginAttempt(username, ip), 0);
  }
  assert.ok(reserveLoginAttempt(username, ip) > 0);

  resetLoginAttempts(username, ip);
  assert.equal(reserveLoginAttempt(username, ip), 0);
});

test("la limite IP est partagée entre des identifiants différents", () => {
  const ip = "198.51.100.32";

  for (let attempt = 0; attempt < 120; attempt++) {
    assert.equal(reserveLoginAttempt(`ip-limit-user-${attempt}`, ip), 0);
  }
  assert.ok(reserveLoginAttempt("ip-limit-another-user", ip) > 0);
});

test("le nombre de vérifications simultanées est borné et chaque réservation se libère une fois", () => {
  const releases = Array.from({ length: 4 }, () => reserveLoginVerification());
  assert.ok(releases.every(release => typeof release === "function"));
  assert.equal(reserveLoginVerification(), undefined);

  const releaseFirst = releases[0];
  assert.ok(releaseFirst);
  releaseFirst();
  releaseFirst();
  const nextRelease = reserveLoginVerification();
  assert.equal(typeof nextRelease, "function");

  for (const release of releases.slice(1)) release?.();
  nextRelease?.();
  const finalRelease = reserveLoginVerification();
  assert.equal(typeof finalRelease, "function");
  finalRelease?.();
});
