/** Reads settings from environment variables and stops early with a clear message when one is missing. */

export interface Config {
  auth:
    | { kind: "token"; instanceUrl: string; accessToken: string }
    | { kind: "clientCredentials"; loginUrl: string; clientId: string; clientSecret: string };
  apiVersion: string;
  /** Objects Claude may read. */
  readObjects: string[];
  /** "Object.Field" pairs Claude may write. Empty means the server is read-only. */
  writeFields: string[];
  maxRows: number;
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const readObjects = list(env.SF_READ_OBJECTS ?? "Account,Contact,Opportunity,Case");
  const writeFields = list(env.SF_WRITE_FIELDS);
  for (const name of readObjects) {
    if (!/^\w+$/.test(name)) throw new Error(`SF_READ_OBJECTS: "${name}" is not an object name.`);
  }
  for (const name of writeFields) {
    if (!/^\w+\.\w+$/.test(name)) throw new Error(`SF_WRITE_FIELDS: "${name}" must look like Object.Field.`);
  }

  const maxRows = Number(env.SF_MAX_ROWS ?? 50);
  if (!Number.isInteger(maxRows) || maxRows < 1 || maxRows > 200) {
    throw new Error("SF_MAX_ROWS must be a whole number from 1 to 200.");
  }
  const apiVersion = env.SF_API_VERSION ?? "62.0";
  if (!/^\d{2,3}\.0$/.test(apiVersion)) throw new Error('SF_API_VERSION must look like "62.0".');

  return { auth: loadAuth(env), apiVersion, readObjects, writeFields, maxRows };
}

function loadAuth(env: Record<string, string | undefined>): Config["auth"] {
  if (env.SF_CLIENT_ID && env.SF_CLIENT_SECRET && env.SF_LOGIN_URL) {
    return {
      kind: "clientCredentials",
      loginUrl: httpsUrl("SF_LOGIN_URL", env.SF_LOGIN_URL),
      clientId: env.SF_CLIENT_ID,
      clientSecret: env.SF_CLIENT_SECRET,
    };
  }
  if (env.SF_ACCESS_TOKEN && env.SF_INSTANCE_URL) {
    return {
      kind: "token",
      instanceUrl: httpsUrl("SF_INSTANCE_URL", env.SF_INSTANCE_URL),
      accessToken: env.SF_ACCESS_TOKEN,
    };
  }
  throw new Error(
    "Set SF_LOGIN_URL, SF_CLIENT_ID and SF_CLIENT_SECRET, or SF_INSTANCE_URL and SF_ACCESS_TOKEN.",
  );
}

function httpsUrl(name: string, value: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url?.protocol !== "https:") throw new Error(`${name} must be an https:// address.`);
  return url.origin;
}

function list(value: string | undefined): string[] {
  return (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
}
