import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/config.js";
import { Salesforce } from "../src/salesforce.js";

const env = {
  SF_LOGIN_URL: "https://example.my.salesforce.com",
  SF_CLIENT_ID: "test-id",
  SF_CLIENT_SECRET: "test-secret",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

/** Fake Salesforce: hands out numbered tokens and accepts only those in "valid". */
function fakeSalesforce(valid: string[]) {
  const calls: string[] = [];
  let signIns = 0;
  const http = (async (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url}`);
    if (url.endsWith("/services/oauth2/token")) {
      signIns++;
      return json(200, { access_token: `token${signIns}`, instance_url: "https://example.my.salesforce.com" });
    }
    const token = (init.headers as Record<string, string>).Authorization;
    if (!valid.includes(token!)) return json(401, [{ errorCode: "INVALID_SESSION_ID", message: "Session expired" }]);
    if (url.includes("q=bad")) return json(400, [{ errorCode: "MALFORMED_QUERY", message: "unexpected token" }]);
    return json(200, { totalSize: 0, records: [], fields: [] });
  }) as typeof fetch;
  return { http, calls, signIns: () => signIns };
}

test("signs in once for parallel requests", async () => {
  const fake = fakeSalesforce(["Bearer token1"]);
  const client = new Salesforce(loadConfig(env), fake.http);
  await Promise.all([client.query("a"), client.query("b")]);
  assert.equal(fake.signIns(), 1);
});

test("signs in again when the session expires, but only once", async () => {
  const renewed = fakeSalesforce(["Bearer token2"]);
  await new Salesforce(loadConfig(env), renewed.http).query("a");
  assert.equal(renewed.signIns(), 2);

  const blocked = fakeSalesforce([]);
  await assert.rejects(new Salesforce(loadConfig(env), blocked.http).query("a"), /INVALID_SESSION_ID/);
  assert.equal(blocked.signIns(), 2);
});

test("caches describes and passes on Salesforce errors", async () => {
  const fake = fakeSalesforce(["Bearer token1"]);
  const client = new Salesforce(loadConfig(env), fake.http);
  await client.describe("Account");
  await client.describe("Account");
  assert.equal(fake.calls.filter((call) => call.includes("/describe")).length, 1);
  await assert.rejects(client.query("bad"), /MALFORMED_QUERY: unexpected token/);
});

test("rejects unsafe or incomplete settings", () => {
  assert.throws(() => loadConfig({}), /SF_LOGIN_URL/);
  assert.throws(() => loadConfig({ ...env, SF_LOGIN_URL: "http://example.com" }), /https/);
  assert.throws(() => loadConfig({ ...env, SF_MAX_ROWS: "5000" }), /SF_MAX_ROWS/);
  assert.throws(() => loadConfig({ ...env, SF_READ_OBJECTS: "Account; DROP" }), /SF_READ_OBJECTS/);
  assert.throws(() => loadConfig({ ...env, SF_WRITE_FIELDS: "Case" }), /SF_WRITE_FIELDS/);
  assert.deepEqual(loadConfig(env).writeFields, []);
});
