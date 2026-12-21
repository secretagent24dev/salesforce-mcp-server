import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCount, buildQuery, type Filter, type QueryInput } from "../src/soql.js";
import { config, describe } from "./helpers.js";

const query = (input: Partial<QueryInput>) =>
  buildQuery({ object: "Opportunity", fields: ["Name"], limit: 10, ...input }, config.readObjects, describe);
const where = async (filter: Filter) => (await query({ filters: [filter] })).match(/WHERE (.*) LIMIT/)![1];

test("builds a query with parent fields, filters and sorting", async () => {
  const soql = await query({
    object: "opportunity",
    fields: ["name", "Name", "account.name", "Amount"],
    filters: [
      { field: "Amount", operator: ">=", value: 10000 },
      { field: "IsClosed", operator: "=", value: false },
      { field: "CloseDate", operator: "=", value: "THIS_QUARTER" },
    ],
    orderBy: { field: "Amount", direction: "desc" },
  });
  assert.equal(
    soql,
    "SELECT Id, Name, Account.Name, Amount FROM Opportunity " +
      "WHERE Amount >= 10000 AND IsClosed = false AND CloseDate = THIS_QUARTER ORDER BY Amount DESC NULLS LAST LIMIT 10",
  );
});

test("escapes text, so a value cannot change the query", async () => {
  assert.equal(
    await where({ field: "Name", operator: "=", value: "x' OR Name != '" }),
    String.raw`Name = 'x\' OR Name != \''`,
  );
  assert.equal(await where({ field: "Name", operator: "=", value: "x\\' OR" }), String.raw`Name = 'x\\\' OR'`);
  assert.equal(await where({ field: "Name", operator: "contains", value: "50%_" }), String.raw`Name LIKE '%50\%\_%'`);
});

test("writes values by field type", async () => {
  assert.equal(await where({ field: "StageName", operator: "in", value: ["A", "B"] }), "StageName IN ('A', 'B')");
  assert.equal(await where({ field: "Amount", operator: "=", value: null }), "Amount = null");
  assert.equal(await where({ field: "Amount", operator: "<", value: 1e21 }), "Amount < 1000000000000000000000");
  assert.equal(
    await where({ field: "CreatedDate", operator: ">", value: "2026-01-31T10:00:00Z" }), "CreatedDate > 2026-01-31T10:00:00Z",
  );
});

test("rejects values that do not fit the field type", async () => {
  const bad: Filter[] = [
    { field: "Amount", operator: "=", value: "1 OR Amount > 0" },
    { field: "CloseDate", operator: "=", value: "2026-01-31 OR IsClosed = true" },
    { field: "CloseDate", operator: "=", value: "LAST_N_DAYS:30 OR" },
    { field: "IsClosed", operator: "=", value: "true" },
    { field: "Name", operator: "=", value: ["a"] },
    { field: "Name", operator: "in", value: [] },
    { field: "Amount", operator: "contains", value: "1" },
  ];
  for (const filter of bad) await assert.rejects(where(filter), JSON.stringify(filter));
});

test("blocks objects and fields outside the allowlist", async () => {
  await assert.rejects(query({ object: "User" }), /not available/);
  await assert.rejects(query({ fields: ["Owner.Email"] }), /"User" is not available/);
  await assert.rejects(query({ fields: ["Secret__c"] }), /has no field/);
  await assert.rejects(query({ fields: ["Id FROM User"] }), /has no field/);
  await assert.rejects(query({ fields: ["Account.Owner.Name"] }), /one level/);
  await assert.rejects(query({ object: "Account", filters: [{ field: "Description", operator: "=", value: "a" }] }), /filter/);
});

test("builds a count", async () => {
  assert.equal(
    await buildCount("Account", [{ field: "Name", operator: "starts with", value: "Ac" }], config.readObjects, describe),
    "SELECT COUNT() FROM Account WHERE Name LIKE 'Ac%'",
  );
});
