# Guardhouse Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fast, password-only guard page at `/guard` that reads and writes the two Dataverse gate tables, plus a supervisor-only "Rekod Pengawal" portal screen with paginated records and Excel/CSV export.

**Architecture:** One new Vercel function `api/guard.ts` whose logic lives in tested modules under `api/_utils/guard/` (Dataverse client, gate mapping, time conventions, session cookie, handler). The guard page is one static file `public/guard.html` with inline CSS/JS and no framework. The supervisor screen is a lazy portal screen that calls the same function with the user's delegated SharePoint token, checked against the admin/auditor groups.

**Tech Stack:** TypeScript (Vercel Node functions), Dataverse Web API v9.2 (OData + FetchXML), vanilla HTML/JS, React 19 + MUI (portal), ExcelJS through `src/utils/xlsxTable.ts`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-guardhouse-page-design.md`

## Global Constraints

- Dataverse: `DATAVERSE_URL` = `https://org07dd3269.crm5.dynamics.com`, Web API `/api/data/v9.2`, token scope `${DATAVERSE_URL}/.default` via client credentials (`SYSTEM_CLIENT_ID` / `SYSTEM_CLIENT_SECRET` / `VITE_AZURE_TENANT_ID`).
- New env vars: `DATAVERSE_URL`, `GUARD_PASSWORD`, `GUARD_SESSION_SECRET` (≥ 32 chars). None ever reach the browser; none in the repo except names in `.env.example`.
- Contractor table `cr336_companyemployeedetails52ed` / set `cr336_companyemployeedetails52eds`; visitor table `cr336_visitordata` / set `cr336_visitordatas`. Column names exactly as in the spec's "The two tables".
- Guard-writable columns only — contractor: `cr336_namapengawalbertugas`, `cr336_safetyhelmet`, `cr336_safetyshoe`, `cr336_longpants`, `cr336_nopass`, `cr336_guardsign`, `cr336_masakeluarkenderaan`; visitor: `cr336_nopass`, `cr336_timeout`. Writes are PATCH (never create).
- Gates: `f1f2`, `f3`, `f4`, `corporate`, mapped as in the spec's "Gates" table (visitor F1/F2 includes Office `471810004`; Corporate is `471810004` for contractors, `471810005` for visitors).
- Time: contractor exit written as **Malaysia wall-clock labelled UTC** (now + 8 h, `Z`); visitor time out written as **true UTC**. Display everything as Malaysia local `DD/MM/YYYY HH:mm`.
- Guard lists: records with `createdon` in the last 24 hours only. Session 12 h. Login: ~1 s delay on failure; 5 failures per IP → 5-minute refusal (per instance).
- Text inputs ≤ 100 characters; signature must match `^data:image/png;base64,` and be ≤ 200,000 characters.
- `api/` will have 12 functions — the Hobby cap. Add no other function.
- Labels in Malay as in the canvas mockups; no emoji; logs via `api/_utils/logger.ts` with no names, phone numbers or signatures.
- Supervisor screen: OSHES admins and auditors only; pages of 25/50/100 (default 50); export cap 5,000 rows fetched in pages of 500; date range ≤ 92 days, by `createdon` in Malaysia time.

## Review Focus

1. **Two devices act on the same record** — the second gets "Sudah dikemas kini oleh peranti lain" and a refreshed list, never a silent overwrite (handler test: ETag `If-Match` 412 → 409).
2. **Guard taps Keluar twice fast / Hantar twice** — one write only: the button disables in flight and the server refuses an exit that already exists (handler test: second `exit` → 409).
3. **Batal after the 2-minute window or after someone else changed the exit** — refused, exit stays (handler test: `undo-exit` with stale `at` or after 120 s → 409).
4. **Password changed in Vercel** — every existing cookie stops working at once (session test).
5. **Supervisor flips filters quickly** — the table shows the newest request's page, never a late older one (screen test: two overlapping loads, first resolves last, table shows second).

---

### Task 1: Dataverse client, gates and time conventions

**Files:**
- Create: `api/_utils/guard/dataverse.ts`, `api/_utils/guard/gates.ts`, `api/_utils/guard/time.ts`
- Modify: `api/_utils/graphClient.ts` (export the existing `acquireClientCredentialsToken` and the token-cache helper so it is reused, not copied)
- Test: `api/_utils/guard/gates.test.ts`, `api/_utils/guard/time.test.ts`, `api/_utils/guard/dataverse.test.ts`

**Interfaces:**
- Produces:
  - `type GuardKind = "contractor" | "visitor"`; `type GateKey = "f1f2" | "f3" | "f4" | "corporate"`
  - `gateChoices(kind: GuardKind, gate: GateKey): number[]`; `isGateKey(v: unknown): v is GateKey`; `TABLES: Record<GuardKind, { set: string; id: string; location: string; exit: string; created: "createdon" }>`
  - `wallClockAsUtc(now: Date): string` (now + 8 h as ISO `Z`); `exitValueFor(kind: GuardKind, now: Date): string`; `realTimeOfExit(kind: GuardKind, stored: string): Date`; `displayMyt(kind: GuardKind, column: "entry" | "exit" | "created", stored: string | null): string` (→ `DD/MM/YYYY HH:mm` or `""`)
  - `createDataverseClient(opts: { baseUrl: string; getToken: () => Promise<string>; fetchImpl?: typeof fetch }): DataverseClient` with `get<T>(path: string): Promise<{ body: T; etag?: string }>`, `patch(path: string, body: object, etag: string): Promise<void>` (throws `DataverseConflict` on 412), `fetchXml<T>(set: string, xml: string): Promise<{ value: T[]; total: number; moreRecords: boolean }>` (sends `Prefer: odata.include-annotations="*"`, reads `@Microsoft.Dynamics.CRM.totalrecordcount`).

- [ ] **Step 1: Write the failing tests**

```ts
// gates.test.ts
expect(gateChoices("contractor", "f1f2")).toEqual([471810000, 471810001]);
expect(gateChoices("visitor", "f1f2")).toEqual([471810000, 471810001, 471810004]);
expect(gateChoices("contractor", "corporate")).toEqual([471810004]);
expect(gateChoices("visitor", "corporate")).toEqual([471810005]);
expect(isGateKey("f5")).toBe(false);
// time.test.ts — now = 2026-12-04T07:50:00Z (15:50 MYT)
expect(exitValueFor("contractor", now)).toBe("2026-12-04T15:50:00.000Z");
expect(exitValueFor("visitor", now)).toBe("2026-12-04T07:50:00.000Z");
expect(realTimeOfExit("contractor", "2026-12-04T15:50:00.000Z").toISOString()).toBe("2026-12-04T07:50:00.000Z");
expect(displayMyt("contractor", "entry", "2026-12-04T15:46:00Z")).toBe("04/12/2026 15:46");
expect(displayMyt("visitor", "entry", "2026-12-04T06:38:00Z")).toBe("04/12/2026 14:38");
expect(displayMyt("visitor", "exit", null)).toBe("");
// dataverse.test.ts (fake fetch)
// - get sends Authorization: Bearer <token>, Accept json, OData-Version 4.0; returns ETag from @odata.etag
// - patch sends If-Match: <etag>; a 412 rejects with DataverseConflict
// - fetchXml url-encodes the xml into ?fetchXml= and returns total from the annotation
```

- [ ] **Step 2: Run** `npx vitest run api/_utils/guard` — Expected: FAIL (modules not found).
- [ ] **Step 3: Implement the three modules.** `displayMyt`: contractor `entry`/`exit` columns are already wall-clock → format the UTC fields as-is; everything else (+8 h). Token cache keyed by scope, same pattern as Graph.
- [ ] **Step 4: Run** `npx vitest run api/_utils/guard` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Guard: Dataverse client, gate map, time conventions"`

### Task 2: Guard session and login brake

**Files:**
- Create: `api/_utils/guard/session.ts`
- Test: `api/_utils/guard/session.test.ts`

**Interfaces:**
- Produces: `checkPassword(input: string, expected: string): boolean` (constant time, `timingSafeEqual` over SHA-256 digests); `issueSession(secret: string, password: string, now: Date): string` (`<expMs>.<hmac>`, 12 h); `readSession(cookieHeader: string | undefined, secret: string, password: string, now: Date): boolean`; `sessionCookie(value: string): string` and `clearedCookie(): string` (`guard_session=…; HttpOnly; Secure; SameSite=Strict; Path=/api/guard; Max-Age=43200` / `Max-Age=0`); `createLoginBrake(opts?: { max?: number; windowMs?: number }): { blocked(ip: string, now: number): boolean; fail(ip: string, now: number): void; succeed(ip: string): void }` (defaults 5 / 300,000).

- [ ] **Step 1: Write the failing tests** — valid cookie accepted; at 12 h + 1 ms rejected; tampered hmac rejected; same cookie with a different `password` rejected; different `secret` rejected; brake: 5 fails → `blocked` true, after 300,000 ms false; `succeed` resets.
- [ ] **Step 2: Run** `npx vitest run api/_utils/guard/session.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** HMAC key = `HMAC-SHA256(secret, password)`; cookie hmac = `HMAC-SHA256(key, expMs)`, base64url.
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Guard: session cookie and login brake"`

### Task 3: Guard handler (guard-page actions)

**Files:**
- Create: `api/_utils/guard/handler.ts`, `api/_utils/guard/store.ts`
- Test: `api/_utils/guard/handler.test.ts`

**Interfaces:**
- Consumes: Task 1 (`gateChoices`, `TABLES`, `exitValueFor`, `realTimeOfExit`, `displayMyt`, `DataverseClient`, `DataverseConflict`), Task 2.
- Produces:
  - `interface GuardStore { list(kind, gate, sinceIso): Promise<{ waiting: ListRow[]; inside: ListRow[] }>; get(kind, id): Promise<{ record: Detail; etag: string } | null>; patch(kind, id, fields: Record<string, unknown>, etag: string): Promise<void> }` — `createDataverseGuardStore(client)` in `store.ts`. List `$select` excludes signatures and phone numbers; `ListRow = { id, title, subtitle, time }` (contractor title = vehicle no., subtitle = company · purpose label; visitor title = name, subtitle = company · purpose label).
  - `handleGuard(req: { method: string; query: Record<string, string>; body: unknown; cookie?: string; ip: string }, deps: { store: GuardStore; password: string; secret: string; brake; now: () => Date; sleep: (ms: number) => Promise<void> }): Promise<{ status: number; body: object; setCookie?: string }>`
  - Actions: `login` `{password}` → 200 + cookie | 401 after `sleep(1000)` | 429 when braked; `logout`; `list` `?kind&gate`; `get` `?kind&id&gate`; `guard` `{kind,id,gate,guardName,helmet,shoe,longPants,pass,signature}` (contractor) / `{kind,id,gate,pass}` (visitor); `exit` `{kind,id,gate}` → `{ at }`; `undo-exit` `{kind,id,gate,at}`.

- [ ] **Step 1: Write the failing tests** (fake store, fixed `now`):
  - no cookie → 401 on every action except `login`.
  - wrong password → 401 and `sleep` called with 1000; 6th try from same ip → 429.
  - `list` with gate `f3` asks the store for since = now − 24 h.
  - `get` of a record whose location is outside the gate, or created > 24 h ago → 404.
  - `guard` contractor: writes exactly the 6 allow-listed columns; drops unknown fields; `guardName` blank → 400; 101-char pass → 400; signature not PNG data URL or > 200,000 chars → 400; record already has `cr336_namapengawalbertugas` → 409.
  - `guard` visitor: blank pass → 400; writes only `cr336_nopass`.
  - store `patch` throws `DataverseConflict` → 409 `{ error: "Sudah dikemas kini oleh peranti lain." }` (Review Focus 1).
  - `exit` contractor at 07:50Z writes `cr336_masakeluarkenderaan = "2026-12-04T15:50:00.000Z"` and returns `{ at }` with that value; a second `exit` on a record with an exit → 409 (Review Focus 2).
  - `undo-exit` within 120 s with matching `at` writes `null`; with a different stored value or at 121 s → 409 (Review Focus 3).
  - invalid GUID id or unknown gate/kind → 400.
- [ ] **Step 2: Run** `npx vitest run api/_utils/guard/handler.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement `handler.ts` and `store.ts`.** Store builds OData `$filter` from `gateChoices` (`(loc eq a or loc eq b) and createdon ge <since>`), `$orderby=createdon desc`, `$top=200`; waiting/inside split per the spec's list rules.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Guard: handler for list, guard section, exit and undo"`

### Task 4: Supervisor `records` action

**Files:**
- Create: `api/_utils/guard/records.ts`
- Modify: `api/_utils/guard/handler.ts` (route `action=records` before the cookie check), `api/_utils/formBuilderAccess.ts` (export a `isMemberOfAny(token, groups: string[], get?)` built from the existing membership code; `resolveFormBuilder` keeps working)
- Test: `api/_utils/guard/records.test.ts`

**Interfaces:**
- Produces: `buildRecordsFetchXml(kind, opts: { gates: number[] | "all"; fromIso: string; toIso: string; page: number; pageSize: number; includeSignatures: boolean }): string`; `mapRecord(kind, raw): Record<string, string>` (labels for choices, `displayMyt` for times, `Ada`/`Tiada` when signatures not included); handler action `records` → `{ rows, total, page, pageSize, columns: string[] }`.
- Columns (header order): contractor `Masuk, Keluar, Lokasi, No Kenderaan, Nama Penuh, Nama Syarikat, Jumlah Pekerja, Tujuan, Tel Pemandu, Tel Pembantu, No TNB, Pengawal, Helmet, Shoe, Long Pants, No Pelawat, Tandatangan Pemandu, Tandatangan Pengawal`; visitor `Tarikh, Masuk, Keluar, Lokasi, Nama, Syarikat, Tujuan, Lain-lain, No Pas, Tandatangan`.

- [ ] **Step 1: Write the failing tests** — caller not in admin or auditor group → 403; pageSize 30 → 400; pageSize 500 without `export=1` → 400; range > 92 days → 400; FetchXML has `page="3" count="50" returntotalrecordcount="true"`, an `in` condition on the location for one gate, `createdon` `ge`/`lt` from MYT midnights, `<order attribute="createdon" descending="true"/>`; signatures absent from `<attribute>` unless `includeSignatures`; `mapRecord` turns `471810007` into `Construction Works` and booleans into `Ya`/`Tidak`.
- [ ] **Step 2: Run** `npx vitest run api/_utils/guard/records.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Delegated token comes in the `Authorization: Bearer` header; groups from `VITE_OSHES_ADMIN_GROUP` and `VITE_OSHES_AUDITOR_GROUP`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Guard: supervisor records action with paging"`

### Task 5: Function entry, routing and configuration

**Files:**
- Create: `api/guard.ts`
- Modify: `vercel.json` (rewrite `{ "source": "/guard", "destination": "/guard.html" }` **before** the SPA catch-all; `Cache-Control: no-store` header for `/api/guard`), `vite.config.ts` (dev rewrite `/guard` → `/guard.html` only if the dev server does not already serve it), `.env.example` (the three names, empty), `api/AGENTS.md` (row for `guard.ts`; note it uses its own cookie and does not call `validateApiKey`)

**Interfaces:**
- Consumes: `handleGuard`, `createDataverseGuardStore`, `createDataverseClient`, `createLoginBrake`.
- Produces: `POST/GET /api/guard?action=…`.

- [ ] **Step 1: Implement `api/guard.ts`** in the shape of `api/smoking.ts`: CORS via `setCorsHeaders`, OPTIONS → 200, missing `DATAVERSE_URL`/`GUARD_PASSWORD` or `GUARD_SESSION_SECRET` < 32 chars → 500 `{ error: "Halaman pengawal belum disediakan. Hubungi OSHES." }` and `logError`; ip from `x-forwarded-for` first entry; `Set-Cookie` when returned. Module-level brake and store.
- [ ] **Step 2: Run** `npm run build` — Expected: exit 0. Run `ls api/*.ts | wc -l` — Expected: `12`.
- [ ] **Step 3: Commit** `git commit -m "Guard: function entry, /guard rewrite, env names"`

### Task 6: The guard page

**Files:**
- Create: `public/guard.html`

**Interfaces:**
- Consumes: `/api/guard` actions from Task 3 (`credentials: "same-origin"`).

Build to the canvas screens 1–4 (`https://claude.ai/artifact/4CupRUfYRGyPzVngbKant1`): colours `#161B24` / `#1A5FD0` / `#F5F7FB`, system font stack (no web font, for speed), square buttons, ≥ 44 px targets, labels in Malay.

- [ ] **Step 1: Write the page** with these behaviours:
  - Sign-in: password, gate buttons, guard name; gate and name in `localStorage` (`guard.gate`, `guard.name`); 401 on any call → back to sign-in; 429 → "Terlalu banyak cubaan. Cuba lagi dalam 5 minit."
  - Tabs Kenderaan/Kontraktor and Pelawat; lists refresh every 60 s and on `visibilitychange` to visible.
  - Detail screen per spec; signature pad on `<canvas>` with pointer events, scaled to ≤ 600 px wide, exported as PNG; **Padam** clears.
  - Every action button: `disabled` + spinner while its request runs (Review Focus 2); a failed save keeps the input and shows the error with **Cuba lagi**.
  - **Keluar**: one tap → `exit` → row removed → bar "[title] keluar HH:mm · Batal" for 60 s; Batal → `undo-exit` with the returned `at`.
  - 409 → show the server's message and reload the list.
  - Total page weight under 40 KB, no external requests.
- [ ] **Step 2: Verify in the browser** with `npm run dev:api` and a fake Dataverse (set `DATAVERSE_URL` to a local stub, or test against the real environment once Task 8's setup is done): sign in, submit a contractor guard section, Keluar then Batal, wrong password ×6. Expected: each behaves as listed; network tab shows one request per tap.
- [ ] **Step 3: Commit** `git commit -m "Guard: the /guard page"`

### Task 7: Supervisor screen "Rekod Pengawal"

**Files:**
- Create: `src/pages/portal/GuardhouseRecordsScreen.tsx`, `src/utils/guardhouse/recordsApi.ts`, `src/utils/guardhouse/export.ts`
- Modify: `src/types/portal.ts` (`PortalScreen` gains `"guardhouse"`), `src/utils/portalRole.ts` (`manageScreens`: push `"guardhouse"` when `isAdmin || isAuditor`), `src/components/portal/ManageLayout.tsx` (row "Rekod Pengawal", `ManageSection` gains `"guardhouse"`), `src/components/portal/PortalShell.tsx` (`MANAGE_SCREENS`), `src/pages/PortalPage.tsx` (case `"guardhouse"`, lazy)
- Test: `src/utils/guardhouse/export.test.ts`, `src/pages/portal/GuardhouseRecordsScreen.test.tsx`, `src/utils/portalRole.test.ts` (extend)

**Interfaces:**
- Consumes: Task 4's `records` response; `buildXlsxTable(headers, rows, sheetName)` and `downloadBlob(blob, name)` from `src/utils/xlsxTable.ts`; `csvRow` from `src/utils/csv.ts`; `malaysiaDateStamp`.
- Produces: `fetchRecords(params, signal: AbortSignal): Promise<RecordsPage>` (gets the delegated token like `TestRunLauncher` does: `acquireAccessTokenSilentOrRedirect` with `testRunSharePointScope()`); `fetchAllForExport(params, onProgress: (loaded: number, total: number) => void): Promise<{ columns: string[]; rows: string[][]; capped: boolean }>`; `guardhouseCsv(columns, rows): string` (BOM + CRLF; data-URI cells → `Ada`); `exportFileName(kind, gate, from, to, ext): string` → `rekod-kenderaan-f3-2026-12-01-2026-12-04.xlsx` / `rekod-pelawat-semua-…`.

- [ ] **Step 1: Write the failing tests**
  - `portalRole`: admin and auditor get `"guardhouse"` in `manageScreens`; a plain user does not.
  - `guardhouseCsv`: starts with the BOM, quotes embedded quotes, `data:image/png;base64,…` → `Ada`.
  - `exportFileName("visitor", "all", "2026-12-01", "2026-12-04", "csv")` → `rekod-pelawat-semua-2026-12-01-2026-12-04.csv`.
  - Screen (mock `fetchRecords`): shows skeleton rows with `aria-busy="true"` and every filter/page/download control disabled while loading; renders "1–50 daripada 1,284"; clicking page 2 requests `page: 2`; changing gate requests `page: 1`; two overlapping loads where the first resolves last → table shows the second's rows (Review Focus 5); a rejected load shows the error and **Cuba lagi**, controls enabled.
- [ ] **Step 2: Run** `npx vitest run src/utils/guardhouse src/pages/portal/GuardhouseRecordsScreen.test.tsx src/utils/portalRole.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** to canvas screen 5. MUI and `ManageLayout active="guardhouse"`, like `ToolboxScreen`. Default range today–today (MYT), max 92 days enforced in the date inputs. Skeleton shimmer off under `prefers-reduced-motion`. Excel button: spinner + "Menyediakan fail… n / total"; cap hit → notice "Hanya 5,000 rekod pertama dimuat turun."
- [ ] **Step 4: Run** the same tests — Expected: PASS. Run `npm run lint` and `npm run build` — Expected: exit 0.
- [ ] **Step 5: Commit** `git commit -m "Portal: Rekod Pengawal screen with paging and export"`

### Task 8: Admin setup guide

**Files:**
- Create: `docs/guardhouse-setup.md`
- Modify: `SETUP.md` (one line linking it)

- [ ] **Step 1: Write the guide** in plain steps for a non-developer: Power Platform admin centre → environment `org07dd3269` → Settings → Users + permissions → Application users → New app user → the OSHES app registration (client ID ending `…f171`) → business unit → security role. Create role "OSHES Guardhouse": Read + Write, Organization, on REKOD MASUK KELUAR and Visitor Data only. Then Vercel → Settings → Environment Variables: `DATAVERSE_URL`, `GUARD_PASSWORD`, `GUARD_SESSION_SECRET` (generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) → Redeploy. How to change the guard password (and that it signs every device out). Guard device link: `https://pmw-oshes.vercel.app/guard`.
- [ ] **Step 2: Commit** `git commit -m "Docs: guardhouse setup"`

### Task 9: Whole-branch check

- [ ] **Step 1: Run** `npx vitest run` — Expected: all pass. `npm run lint` and `npm run build` — Expected: exit 0.
- [ ] **Step 2:** After the user has done Task 8's setup on a preview deployment, test `/guard` against real Dataverse on one record the user picks; confirm the exit shows correctly next to the entry in the model-driven app. Report anything not verified.
