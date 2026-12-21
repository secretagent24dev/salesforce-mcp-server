import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Config } from "../src/config.js";
import { createServer } from "../src/server.js";
import { config, describe } from "./helpers.js";

/** Connects a real MCP client to the server. Only Salesforce is fake. */
async function connect(t: TestContext, overrides: Partial<Config> = {}, records: Record<string, unknown>[] = []) {
  const queries: string[] = [];
  const updates: unknown[][] = [];
  const server = createServer({ ...config, ...overrides }, {
    describe,
    query: async (soql) => {
      queries.push(soql);
      return { totalSize: 1234, records };
    },
    update: async (...args) => {
      updates.push(args);
    },
  });
  const client = new Client({ name: "test", version: "1.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  t.after(() => client.close());

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0]!.text;
    return result.isError ? { error: text } : { data: JSON.parse(text) };
  };
  return { client, call, queries, updates };
}

test("a read-only server has no write tool", async (t) => {
  const { client } = await connect(t);
  const names = (await client.listTools()).tools.map((tool) => tool.name);
  assert.deepEqual(names, ["list_objects", "describe_object", "query_records", "count_records"]);
});

test("query returns clean records and reports that there are more", async (t) => {
  const row = { attributes: { type: "Opportunity" }, Name: "Deal", Account: { attributes: {}, Name: "Acme" } };
  const { call, queries } = await connect(t, {}, [row, row, row]);
  const { data } = await call("query_records", { object: "Opportunity", fields: ["Name", "Account.Name"], limit: 2 });
  assert.deepEqual(data, { records: Array(2).fill({ Name: "Deal", Account: { Name: "Acme" } }), hasMore: true });
  assert.match(queries[0]!, /LIMIT 3$/);
});

test("the row limit cannot be raised by the caller", async (t) => {
  const { call, queries } = await connect(t);
  assert.ok((await call("query_records", { object: "Account", fields: ["Name"], limit: 5000 })).error);
  assert.equal(queries.length, 0);
});

test("count uses the total from Salesforce", async (t) => {
  const { call } = await connect(t);
  assert.deepEqual((await call("count_records", { object: "Account" })).data, { count: 1234 });
});

test("describe shows active picklist values and parents", async (t) => {
  const { call } = await connect(t);
  const { data } = await call("describe_object", { object: "Opportunity" });
  const byName = Object.fromEntries(data.fields.map((f: { name: string }) => [f.name, f]));
  assert.deepEqual(byName.StageName.values, ["Closed Won"]);
  assert.equal(byName.AccountId.parent, "Account");
});

test("a blocked object returns an error Claude can read", async (t) => {
  const { call } = await connect(t);
  assert.match((await call("describe_object", { object: "User" })).error!, /Available objects: Account, Opportunity/);
});

test("updates only fields on the write list", async (t) => {
  const { call, updates } = await connect(t, { writeFields: ["Opportunity.StageName"] });
  const id = "006000000000001AAA";
  const mixed = await call("update_record", { object: "Opportunity", id, values: { StageName: "Closed Won", Amount: 1 } });
  assert.match(mixed.error!, /Opportunity.Amount cannot be updated/);
  assert.equal(updates.length, 0, "Nothing is saved when one field is refused");

  assert.ok((await call("update_record", { object: "Opportunity", id: "../Account/1", values: { StageName: "x" } })).error);

  const ok = await call("update_record", { object: "opportunity", id, values: { stagename: "Closed Won" } });
  assert.deepEqual(ok.data, { updated: true, id });
  assert.deepEqual(updates, [["Opportunity", id, { StageName: "Closed Won" }]]);
});
