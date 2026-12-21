import type { Config } from "../src/config.js";
import type { FieldInfo, ObjectInfo } from "../src/salesforce.js";

export const config: Config = {
  auth: { kind: "token", instanceUrl: "https://example.my.salesforce.com", accessToken: "test" },
  apiVersion: "62.0",
  readObjects: ["Account", "Opportunity"],
  writeFields: [],
  maxRows: 50,
};

function field(name: string, type: string, extra: Partial<FieldInfo> = {}): FieldInfo {
  return {
    name, type, label: name, relationshipName: null, referenceTo: [],
    filterable: true, sortable: true, updateable: true, picklistValues: [], ...extra,
  };
}

const objects: Record<string, ObjectInfo> = {
  Account: {
    name: "Account", label: "Account",
    fields: [field("Id", "id"), field("Name", "string"), field("Description", "textarea", { filterable: false, sortable: false })],
  },
  Opportunity: {
    name: "Opportunity", label: "Opportunity",
    fields: [
      field("Id", "id"),
      field("Name", "string"),
      field("Amount", "currency"),
      field("IsClosed", "boolean"),
      field("CloseDate", "date"),
      field("CreatedDate", "datetime"),
      field("StageName", "picklist", { picklistValues: [{ value: "Closed Won", active: true }, { value: "Old", active: false }] }),
      field("AccountId", "reference", { relationshipName: "Account", referenceTo: ["Account"] }),
      field("OwnerId", "reference", { relationshipName: "Owner", referenceTo: ["User"] }),
    ],
  },
};

export async function describe(name: string): Promise<ObjectInfo> {
  const info = objects[name];
  if (!info) throw new Error(`Unexpected describe of ${name}`);
  return info;
}
