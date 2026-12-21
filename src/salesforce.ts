/** Minimal Salesforce REST client: signs in, retries once when the session expires, reads errors. */
import type { Config } from "./config.js";

export interface FieldInfo {
  name: string;
  label: string;
  type: string;
  relationshipName: string | null;
  referenceTo: string[];
  filterable: boolean;
  sortable: boolean;
  updateable: boolean;
  picklistValues: { value: string; active: boolean }[];
}

export interface ObjectInfo {
  name: string;
  label: string;
  fields: FieldInfo[];
}

export interface QueryResult {
  totalSize: number;
  records: Record<string, unknown>[];
}

type Fetch = typeof fetch;
interface Session {
  instanceUrl: string;
  accessToken: string;
}

export class Salesforce {
  private session?: Promise<Session>;
  private readonly describes = new Map<string, Promise<ObjectInfo>>();

  constructor(
    private readonly config: Config,
    private readonly http: Fetch = fetch,
  ) {}

  describe(objectName: string): Promise<ObjectInfo> {
    let result = this.describes.get(objectName);
    if (!result) {
      result = this.request<ObjectInfo>("GET", `/sobjects/${objectName}/describe`);
      this.describes.set(objectName, result);
      // Do not remember a failure.
      result.catch(() => this.describes.delete(objectName));
    }
    return result;
  }

  query(soql: string): Promise<QueryResult> {
    return this.request<QueryResult>("GET", `/query?q=${encodeURIComponent(soql)}`);
  }

  async update(objectName: string, id: string, values: Record<string, unknown>): Promise<void> {
    await this.request("PATCH", `/sobjects/${objectName}/${id}`, values);
  }

  private async request<T>(method: string, path: string, body?: unknown, isRetry = false): Promise<T> {
    const session = await this.signIn();
    const response = await this.http(`${session.instanceUrl}/services/data/v${this.config.apiVersion}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });

    if (response.status === 401 && !isRetry && this.config.auth.kind === "clientCredentials") {
      this.session = undefined;
      return this.request<T>(method, path, body, true);
    }
    if (!response.ok) throw new Error(await readError(response));
    return (response.status === 204 ? undefined : await response.json()) as T;
  }

  private signIn(): Promise<Session> {
    this.session ??= this.openSession().catch((error: unknown) => {
      this.session = undefined;
      throw error;
    });
    return this.session;
  }

  private async openSession(): Promise<Session> {
    const { auth } = this.config;
    if (auth.kind === "token") return auth;

    const response = await this.http(`${auth.loginUrl}/services/oauth2/token`, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: auth.clientId,
        client_secret: auth.clientSecret,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Salesforce sign-in failed. ${await readError(response)}`);
    const token = (await response.json()) as { access_token: string; instance_url: string };
    return { instanceUrl: token.instance_url, accessToken: token.access_token };
  }
}

/** REST errors are [{errorCode, message}], sign-in errors are {error, error_description}. */
async function readError(response: Response): Promise<string> {
  try {
    const body = await response.json();
    const first = Array.isArray(body) ? body[0] : body;
    const code = first.errorCode ?? first.error;
    const message = first.message ?? first.error_description;
    if (code || message) return `${code}: ${message}`;
  } catch {
    // The body is not JSON. Fall through to the status code.
  }
  return `Salesforce returned HTTP ${response.status}.`;
}
