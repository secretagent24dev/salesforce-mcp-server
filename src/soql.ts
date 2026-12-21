/**
 * Builds SOQL from structured input.
 *
 * Claude never writes SOQL itself. Every object must be on the allowlist, every field must exist,
 * and every value is quoted by type, so a prompt hidden in a Case or an email cannot widen a query.
 */
import type { FieldInfo, ObjectInfo } from "./salesforce.js";

export const OPERATORS = ["=", "!=", "<", "<=", ">", ">=", "contains", "starts with", "in"] as const;
export type Operator = (typeof OPERATORS)[number];
export type Scalar = string | number | boolean | null;

export interface Filter {
  field: string;
  operator: Operator;
  value: Scalar | Scalar[];
}

export interface QueryInput {
  object: string;
  fields: string[];
  filters?: Filter[] | undefined;
  orderBy?: { field: string; direction: "asc" | "desc" } | undefined;
  limit: number;
}

export type Describe = (objectName: string) => Promise<ObjectInfo>;

const QUOTED = new Set([
  "string", "id", "reference", "picklist", "multipicklist", "email", "phone", "url", "combobox", "textarea", "encryptedstring",
]);
const NUMERIC = new Set(["int", "double", "currency", "percent", "long"]);
const TEXT_SEARCH = new Set(["string", "picklist", "email", "phone", "url", "combobox", "textarea"]);
const RELATIVE_DATE =
  /^(TODAY|YESTERDAY|TOMORROW|(THIS|LAST|NEXT)_(WEEK|MONTH|QUARTER|YEAR)|(LAST|NEXT)_N_(DAYS|WEEKS|MONTHS):[1-9]\d{0,3})$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;

/** Finds the allowlisted spelling of an object name, or explains what is allowed. */
export function resolveObject(name: string, allowed: string[]): string {
  const match = allowed.find((item) => item.toLowerCase() === name.toLowerCase());
  if (!match) throw new Error(`"${name}" is not available. Available objects: ${allowed.join(", ")}.`);
  return match;
}

export async function buildQuery(input: QueryInput, allowed: string[], describe: Describe): Promise<string> {
  const object = resolveObject(input.object, allowed);
  const resolve = (path: string) => resolveField(object, path, allowed, describe);

  const paths = new Map<string, string>([["id", "Id"]]);
  for (const field of input.fields) {
    const { path } = await resolve(field);
    paths.set(path.toLowerCase(), path);
  }
  let soql = `SELECT ${[...paths.values()].join(", ")} FROM ${object}${await buildWhere(input.filters, resolve)}`;

  if (input.orderBy) {
    const { path, info } = await resolve(input.orderBy.field);
    if (!info.sortable) throw new Error(`${path} cannot be used for sorting.`);
    soql += ` ORDER BY ${path} ${input.orderBy.direction === "desc" ? "DESC" : "ASC"} NULLS LAST`;
  }
  return `${soql} LIMIT ${input.limit}`;
}

export async function buildCount(
  objectName: string, filters: Filter[] | undefined, allowed: string[], describe: Describe,
): Promise<string> {
  const object = resolveObject(objectName, allowed);
  const where = await buildWhere(filters, (path) => resolveField(object, path, allowed, describe));
  return `SELECT COUNT() FROM ${object}${where}`;
}

interface ResolvedField {
  path: string;
  info: FieldInfo;
}

/** Accepts "Field" or "Parent.Field". The parent object must be on the allowlist too. */
async function resolveField(
  object: string, path: string, allowed: string[], describe: Describe,
): Promise<ResolvedField> {
  const parts = path.split(".");
  if (parts.length > 2) throw new Error(`"${path}": only one level of parent fields is supported.`);

  const description = await describe(object);
  if (parts.length === 1) {
    const info = findField(description, path);
    return { path: info.name, info };
  }

  const [relationship, fieldName] = parts as [string, string];
  const lookup = description.fields.find((f) => f.relationshipName?.toLowerCase() === relationship.toLowerCase());
  if (!lookup?.relationshipName) throw new Error(`${object} has no parent called "${relationship}".`);
  if (lookup.referenceTo.length !== 1) throw new Error(`${relationship} can point to several objects, so it is not supported.`);
  const parent = resolveObject(lookup.referenceTo[0]!, allowed);
  const info = findField(await describe(parent), fieldName);
  return { path: `${lookup.relationshipName}.${info.name}`, info };
}

function findField(description: ObjectInfo, name: string): FieldInfo {
  const info = description.fields.find((f) => f.name.toLowerCase() === name.toLowerCase());
  if (!info) throw new Error(`${description.name} has no field "${name}". Use describe_object to see the fields.`);
  return info;
}

async function buildWhere(
  filters: Filter[] | undefined, resolve: (path: string) => Promise<ResolvedField>,
): Promise<string> {
  const conditions: string[] = [];
  for (const filter of filters ?? []) {
    const { path, info } = await resolve(filter.field);
    if (!info.filterable) throw new Error(`${path} cannot be used in a filter.`);
    conditions.push(buildCondition(path, info, filter));
  }
  return conditions.length ? ` WHERE ${conditions.join(" AND ")}` : "";
}

function buildCondition(path: string, info: FieldInfo, { operator, value }: Filter): string {
  if (operator === "in") {
    if (!Array.isArray(value) || value.length === 0) throw new Error(`"in" needs a list of values for ${path}.`);
    return `${path} IN (${value.map((item) => literal(info, item)).join(", ")})`;
  }
  if (Array.isArray(value)) throw new Error(`Use the "in" operator for a list of values (${path}).`);

  if (operator === "contains" || operator === "starts with") {
    if (typeof value !== "string" || !value || !TEXT_SEARCH.has(info.type)) {
      throw new Error(`"${operator}" works only with text fields and a non-empty text value (${path}).`);
    }
    const text = escape(value).replace(/[%_]/g, "\\$&");
    return `${path} LIKE '${operator === "contains" ? "%" : ""}${text}%'`;
  }
  return `${path} ${operator} ${literal(info, value)}`;
}

/** Writes a value in the form its field type needs. Rejects anything that does not fit. */
function literal(info: FieldInfo, value: Scalar): string {
  if (value === null) return "null";
  if (QUOTED.has(info.type) && typeof value !== "boolean") return `'${escape(String(value))}'`;
  if (NUMERIC.has(info.type) && typeof value === "number" && Number.isFinite(value)) return plainNumber(value);
  if (info.type === "boolean" && typeof value === "boolean") return String(value);
  if (typeof value === "string") {
    if ((info.type === "date" || info.type === "datetime") && RELATIVE_DATE.test(value)) return value;
    if (info.type === "date" && DATE.test(value)) return value;
    if (info.type === "datetime" && DATETIME.test(value)) return value;
  }
  throw new Error(`${JSON.stringify(value)} is not a valid value for ${info.name} (type ${info.type}).`);
}

/** SOQL does not accept exponents such as 1e21. */
function plainNumber(value: number): string {
  const text = String(value);
  return text.includes("e") ? value.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 20 }) : text;
}

function escape(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r");
}
