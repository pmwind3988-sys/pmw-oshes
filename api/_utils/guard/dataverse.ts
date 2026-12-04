import { getScopedToken } from "../graphClient.js";

const API_PATH = "/api/data/v9.2";

export class DataverseConflict extends Error {
  constructor(message = "Dataverse record changed since it was read (412).") {
    super(message);
    this.name = "DataverseConflict";
  }
}

export interface DataverseClient {
  get<T>(path: string): Promise<{ body: T; etag?: string }>;
  patch(path: string, body: object, etag: string): Promise<void>;
  fetchXml<T>(set: string, xml: string): Promise<{ value: T[]; total: number; moreRecords: boolean }>;
}

/** Token source for a Dataverse environment, backed by the shared client-credentials cache (keyed by scope). */
export function dataverseToken(baseUrl: string): () => Promise<string> {
  const origin = baseUrl.replace(/\/+$/, "");
  return () => getScopedToken(`${origin}/.default`, "Dataverse");
}

export function createDataverseClient(opts: {
  baseUrl: string;
  getToken: () => Promise<string>;
  fetchImpl?: typeof fetch;
}): DataverseClient {
  const root = `${opts.baseUrl.replace(/\/+$/, "")}${API_PATH}`;
  const doFetch = opts.fetchImpl ?? fetch;

  async function headers(extra: Record<string, string> = {}): Promise<Record<string, string>> {
    return {
      Authorization: `Bearer ${await opts.getToken()}`,
      Accept: "application/json",
      "OData-MaxVersion": "4.0",
      "OData-Version": "4.0",
      ...extra,
    };
  }

  async function failure(verb: string, res: Response): Promise<Error> {
    return new Error(`Dataverse ${verb} ${res.status}: ${await res.text().catch(() => "")}`);
  }

  return {
    async get<T>(path: string) {
      const res = await doFetch(`${root}${path}`, { headers: await headers() });
      if (!res.ok) throw await failure("GET", res);
      const body = (await res.json()) as T & { "@odata.etag"?: string };
      return { body, etag: body["@odata.etag"] ?? res.headers.get("ETag") ?? undefined };
    },

    async patch(path, body, etag) {
      const res = await doFetch(`${root}${path}`, {
        method: "PATCH",
        headers: await headers({ "Content-Type": "application/json", "If-Match": etag }),
        body: JSON.stringify(body),
      });
      if (res.status === 412) throw new DataverseConflict();
      if (!res.ok) throw await failure("PATCH", res);
    },

    async fetchXml<T>(set: string, xml: string) {
      const res = await doFetch(`${root}/${set}?fetchXml=${encodeURIComponent(xml)}`, {
        headers: await headers({ Prefer: 'odata.include-annotations="*"' }),
      });
      if (!res.ok) throw await failure("FetchXML", res);
      const data = (await res.json()) as {
        value?: T[];
        "@Microsoft.Dynamics.CRM.totalrecordcount"?: number;
        "@Microsoft.Dynamics.CRM.morerecords"?: boolean;
      };
      const value = data.value ?? [];
      const total = data["@Microsoft.Dynamics.CRM.totalrecordcount"];
      return {
        value,
        total: typeof total === "number" && total >= 0 ? total : value.length,
        moreRecords: data["@Microsoft.Dynamics.CRM.morerecords"] === true,
      };
    },
  };
}
