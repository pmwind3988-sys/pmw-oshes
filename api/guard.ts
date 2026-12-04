import { setCorsHeaders } from "./_utils/auth.js";
import { createDataverseClient, dataverseToken } from "./_utils/guard/dataverse.js";
import { handleGuard } from "./_utils/guard/handler.js";
import { createLoginBrake } from "./_utils/guard/session.js";
import { createDataverseGuardStore } from "./_utils/guard/store.js";
import { isMemberOfAny } from "./_utils/formBuilderAccess.js";
import { logError } from "./_utils/logger.js";

interface ApiRequest {
  method: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body: unknown;
}

interface ApiResponse {
  status(code: number): ApiResponse;
  json(data: object): void;
  setHeader(name: string, value: string | string[]): void;
  end(): void;
}

const brake = createLoginBrake();
let built: { url: string; client: ReturnType<typeof createDataverseClient>; store: ReturnType<typeof createDataverseGuardStore> } | null = null;

/** The Dataverse client and store, built once per Dataverse address. */
function dataverseFor(url: string) {
  if (!built || built.url !== url) {
    const client = createDataverseClient({ baseUrl: url, getToken: dataverseToken(url) });
    built = { url, client, store: createDataverseGuardStore(client) };
  }
  return built;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** First entry of `x-forwarded-for`, which Vercel sets to the caller's address. */
function clientIp(headers: ApiRequest["headers"]): string {
  return (first(headers["x-forwarded-for"]) ?? "").split(",")[0].trim() || "unknown";
}

/**
 * Guardhouse page: sign-in, gate lists, guard section, exit/undo and supervisor
 * records — one function so the deployment stays inside its function budget.
 * Logic lives in `_utils/guard/handler.ts`, where it is tested. Does not call
 * `validateApiKey`: guards use their own session cookie, supervisors a delegated token.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  setCorsHeaders(res);
  if (req.method === "OPTIONS") return res.status(200).end();

  const dataverseUrl = (process.env.DATAVERSE_URL || "").trim();
  const password = process.env.GUARD_PASSWORD || "";
  const secret = process.env.GUARD_SESSION_SECRET || "";
  if (!dataverseUrl || !password || secret.length < 32) {
    logError("guard", "DATAVERSE_URL, GUARD_PASSWORD or GUARD_SESSION_SECRET (32+ chars) is not configured");
    return res.status(500).json({ error: "Halaman pengawal belum disediakan. Hubungi OSHES." });
  }

  try {
    const { client, store } = dataverseFor(dataverseUrl);
    const query: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.query ?? {})) {
      const value = first(v);
      if (value !== undefined) query[k] = value;
    }
    const result = await handleGuard(
      {
        method: req.method,
        query,
        body: req.body,
        cookie: first(req.headers.cookie),
        authorization: first(req.headers.authorization),
        ip: clientIp(req.headers),
      },
      {
        store,
        dataverse: client,
        isMember: isMemberOfAny,
        password,
        secret,
        brake,
        now: () => new Date(),
        sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      },
    );
    if (result.setCookie) res.setHeader("Set-Cookie", result.setCookie);
    return res.status(result.status).json(result.body);
  } catch {
    // Never log the error itself: Dataverse errors can echo personal data.
    logError("guard", "Guard function failed");
    return res.status(500).json({ error: "Ralat pelayan." });
  }
}
