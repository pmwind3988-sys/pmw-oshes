# Guardhouse page — design

Date: 2026-12-04
Status: reviewed, awaiting the user's approval

## Purpose

Security guards at each PMW gate fill in their part of the entry/exit record
for contractor vehicles and for visitors. Today they do that in the
model-driven app "PMW In Out Guard House Data App" (and "Visitor In-Out
Tracking App"), which needs a Microsoft account and is slow on the gate
phones/tablets. Guards have **no Microsoft 365 accounts** and use **several
shared devices**.

The guard page is a plain, fast-loading web page on the OSHES site, behind one
shared password, that reads and writes the **same two Dataverse tables**, so
office staff keep seeing everything in the model-driven apps as before.

## Goals

- Loads in about a second on a weak mobile connection: one small HTML page, no
  framework, no Microsoft sign-in library.
- A guard can, for their gate: see who is waiting for the guard section, fill
  it in and submit; see who is still inside and mark them out with one tap.
- Every change lands in Dataverse immediately, in the same columns the
  model-driven forms use, in the same formats.

## Non-goals

- Creating arrival records. Drivers/contractors and visitors still create
  their own records through the existing arrival forms.
- Editing the driver's or visitor's own answers.
- Reports, history browsing and exports **on the guard page**. Supervisors
  export from the OSHES portal instead (see "Supervisor records and export").
- Changing the Dataverse tables, views or forms.

## Anti-goals (would be a failure even if it "works")

- Visitor phone numbers, names and signatures readable by anyone who finds the
  URL, or browsable far into the past from a gate device.
- The shared password, or any Dataverse credential, in the repo, the page
  source, or the browser.
- Times written in a different convention from the existing records, so that
  entry and exit no longer line up in the model-driven app.

## The two tables

Environment: `https://org07dd3269.crm5.dynamics.com`, Web API `v9.2`.

### Contractor / vehicle — `cr336_companyemployeedetails52ed` ("REKOD MASUK KELUAR")

Entity set `cr336_companyemployeedetails52eds`, id
`cr336_companyemployeedetails52edid`.

Shown read-only to the guard (filled by the arrival form):

| Column | Label |
|---|---|
| `cr336_fullname52ed` | Nama Penuh |
| `cr336_vehiclenumber52ed` | No Kenderaan |
| `cr336_companyname52ed` | Nama Syarikat |
| `cr336_totalemployees52ed` | Jumlah Pekerja |
| `cr336_lokasi` | Lokasi (choice) |
| `cr336_purposeofvisit` | Purpose of Visit (choice) |
| `cr336_contactnumber52ed` | No Tel Pemandu/Pembekal |
| `cr336_email52ed` | No Tel Pembantu/Pengikut (sic — column is named email) |
| `cr336_address52ed` | No TNB- NTSP/NTSLP (sic) |
| `cr336_driversignature` | Tandatangan Pemandu (PNG data URL in a memo column) |
| `cr336_masakemasukankenderaan` | Tarikh dan Masa Kemasukan Kenderaan |

Filled by the guard (the form's "Bahagian Pengawal Keselamatan" section):

| Column | Type | Label |
|---|---|---|
| `cr336_namapengawalbertugas` | text | Nama Pengawal Bertugas |
| `cr336_safetyhelmet` | yes/no | Safety Helmet |
| `cr336_safetyshoe` | yes/no | Safety Shoe |
| `cr336_longpants` | yes/no | Long Pants |
| `cr336_nopass` | text | No Pelawat |
| `cr336_guardsign` | memo | Tandatangan Pengawal Keselamatan — PNG data URL, same format as `cr336_driversignature` |
| `cr336_masakeluarkenderaan` | date+time | Tarikh dan Masa Keluar Kenderaan — set by the **Keluar** button |

`cr336_tarikh` (Tarikh Pendaftaran) is already set by the arrival form on every
record seen; the page leaves it alone.

Lokasi choices: F1 `471810000`, F2 `471810001`, F3 `471810002`, F4
`471810003`, Corporate `471810004`.

Purpose choices: Loading Pole `471810000`, Cement `471810001`, Sand & Chipping
`471810002`, Store `471810003`, Maintenance `471810004`, Scrap & Garbage
`471810005`, Lain-Lain Tugasan `471810006`, Construction Works `471810007`.

### Visitor — `cr336_visitordata` ("Visitor Data")

Entity set `cr336_visitordatas`, id `cr336_visitordataid`.

Shown read-only: `cr336_name`, `cr336_companyname`, `cr336_location`,
`cr336_purposeofvisiting` (choice), `cr336_others`, `cr336_purposeofvisit`
(memo), `cr336_date`, `cr336_timein`, `cr336_signature`.

Filled by the guard: **`cr336_nopass`** (No Pass) and **`cr336_timeout`**
(Time Out, set by the **Keluar** button). Nothing else.

Location choices: F1 `471810000`, F2 `471810001`, F3 `471810002`, F4
`471810003`, Office `471810004`, PMW Corporate `471810005`.

Purpose choices: Meeting `471810000`, Training `471810001`, Service visit
`471810002`, Interview `471810003`, Others `471810004`, TNB FAT `471810005`.

## Gates

A device is set to one gate. The gates mirror the model-driven views:

| Gate | Contractor `cr336_lokasi` | Visitor `cr336_location` |
|---|---|---|
| F1 / F2 | 471810000, 471810001 | 471810000, 471810001, 471810004 (Office) |
| F3 | 471810002 | 471810002 |
| F4 | 471810003 | 471810003 |
| Corporate | 471810004 | 471810005 |

The mapping lives on the server; the browser only ever sends the gate key
(`f1f2`, `f3`, `f4`, `corporate`), never raw choice values.

## What the guard sees

```
┌ PMW Guardhouse · F3 ──────── [Tukar] ┐
│ [ Kenderaan / Kontraktor ] [ Pelawat ]│
│                                       │
│ MENUNGGU PENGAWAL (2)                 │
│  WDU 1234 · ABC Sdn Bhd      15:37 >  │
│  JKL 88   · XYZ Ent          15:11 >  │
│                                       │
│ MASIH DI DALAM (5)                    │
│  ABC 12 · Delta Sdn Bhd  09:15 [Keluar]│
└───────────────────────────────────────┘
```

Labels are in Malay, matching the model-driven forms.

1. **Sign in** — password, gate (F1/F2, F3, F4, Corporate) and guard name
   (free text, remembered on the device). Gate and name stay on the device
   (`localStorage`) and can be changed from the header ("Tukar").
2. **Two tabs**: Kenderaan/Kontraktor and Pelawat.
3. **Menunggu pengawal** (waiting for guard):
   - Contractor: `cr336_namapengawalbertugas` is empty.
   - Visitor: `cr336_nopass` is empty.
4. **Masih di dalam** (still inside):
   - Contractor: guard name filled, `cr336_masakeluarkenderaan` empty.
   - Visitor: pass filled, `cr336_timeout` empty.
5. Both lists only include records **created in the last 24 hours** (see
   "Time window"). Newest first. The page refreshes the lists every 60 s and
   on returning to the tab.
6. **Tap a waiting record** → detail screen: the arrival answers read-only
   (including the driver's signature image), then the guard section:
   - Contractor: guard name (pre-filled from the device), three PPE
     checkboxes, pass no., signature pad, **Hantar** (submit).
   - Visitor: pass no., **Hantar**.
7. **Keluar** on a still-inside row is **one tap, no confirmation**: it
   immediately writes the current date and time (server clock) to the exit
   column in Dataverse and removes the row. A bar then shows "[plate] keluar
   16:02 · **Batal**" for 60 s; Batal clears that exit time again (user
   request, 2026-12-04: guards just tap check-out).
8. After any submit the record moves list and a short confirmation shows.
   A failed save keeps the guard's input on screen with the error and a retry.

## Sign-in and session

- Password from env var **`GUARD_PASSWORD`** (set in Vercel by the admin; never
  in the repo). Compared in constant time.
- On success the server sets a cookie `guard_session`: HMAC-signed
  `{exp}` with `HttpOnly; Secure; SameSite=Strict; Path=/api/guard`, valid
  **12 hours**. The signing key is derived from `API_SECRET_KEY` **and the
  current password**, so changing `GUARD_PASSWORD` logs every device out.
  *Correction after review:* `API_SECRET_KEY` is shipped to the browser
  (`VITE_API_SECRET_KEY`), so it is not secret. Use a new server-only env var
  **`GUARD_SESSION_SECRET`** instead (key = HMAC of it with the password).
  Otherwise anyone with the password could forge a cookie that never expires.
- Wrong password: the response is delayed ~1 s, and after 5 wrong attempts
  from one IP the login refuses for 5 minutes (in-memory per function
  instance — a best-effort brake, not a guarantee; the delay is the reliable
  part). Builder may choose a stronger store if one is already at hand.
- Every data request checks the cookie; without it → 401 and the page shows
  the sign-in screen.
- The guard name typed at sign-in is what gets written to
  `cr336_namapengawalbertugas`; it is not an identity check.

## Server

One new Vercel function **`api/guard.ts`** (the project has 11; this makes 12,
which is the Hobby-plan cap — no further functions can be added without
folding routes together). Actions by `action` field:

| Action | Method | Does |
|---|---|---|
| `login` | POST | password → cookie |
| `logout` | POST | clears cookie |
| `list` | GET `?gate=&kind=contractor\|visitor` | both lists for that gate, minimal columns (no signatures, no phone numbers) |
| `get` | GET `?kind=&id=` | one record's read-only detail incl. driver signature; refused if the record's location is outside the requested gate or older than the window |
| `guard` | POST `{kind,id,gate,...fields}` | writes the guard section (allow-listed columns only) |
| `exit` | POST `{kind,id,gate}` | sets exit time = server now |
| `undo-exit` | POST `{kind,id,gate,at}` | clears the exit time only if it still equals `at` (the value `exit` returned) and was set less than 2 minutes ago |

- Dataverse token: client-credentials with scope
  `${DATAVERSE_URL}/.default`, reusing the existing app registration
  (`SYSTEM_CLIENT_ID` / `SYSTEM_CLIENT_SECRET`) and the token cache pattern in
  `api/_utils/graphClient.ts`. New env var **`DATAVERSE_URL`**.
- Writes are `PATCH` with `If-Match: <etag read just before>` (update only, never create), and only
  the columns listed above. `guard` refuses if the guard section is already
  filled (another device got there first) and `exit` refuses if an exit time
  already exists — both return 409 and the page reloads the list.
- IDs validated as GUIDs before being put in a URL.
- Logging through `_utils/logger.ts`; no names, phone numbers or signatures in
  logs.

## Page

- **`public/guard.html`**, a single file with inline CSS and JS (CSP already
  allows inline). Served at **`/guard`**: add a `vercel.json` rewrite for
  `/guard` → `/guard.html` ahead of the SPA catch-all, which would otherwise
  send `/guard` to the React app. Same rule in the Vite dev server if needed.
- Signature pad: a `<canvas>` with pointer events, exported as
  `data:image/png;base64,...` — the same form as the existing driver
  signatures. Keep it small (scale down to ~600 px wide before export).
  `cr336_guardsign` holds up to 1,048,576 characters; existing driver
  signatures are 13–54 KB. Server cap: 200 KB.

## Required fields and form logic

Checked in Dataverse: neither table has business rules, classic workflows or
solution cloud flows attached, so writing the columns directly behaves the same
as saving the form. In practice guards fill the guard name and PPE ticks but
have never filled the guard signature, and contractor pass numbers are mostly
empty. So **Hantar** requires only the guard name (contractor) or pass no.
(visitor); PPE ticks, pass no. and signature on the contractor record are
optional — a contractor without PPE is still recorded with the boxes unticked.
(My call; the user can make any of them required.)

Column lengths: text columns are 100 characters (`cr336_nopass`,
`cr336_namapengawalbertugas`); the server trims and rejects longer input.
- No external fonts or scripts. Large tap targets; works one-handed on a
  phone; readable in sunlight (high contrast).
- `Cache-Control: no-store` on API responses.

## Time

The existing data is inconsistent and the page must not make it worse:

- Contractor entry time `cr336_masakemasukankenderaan` (UserLocal) is stored
  as **Malaysia wall-clock written as UTC** by the arrival form (created
  07:50Z, entry 15:46Z).
- Contractor exit times written through the model-driven app look like true
  UTC (exit 07:30Z on a record created 07:39Z), so entry and exit are already
  8 h apart in storage.
- Visitor `cr336_timein` is true UTC; `cr336_date` (date-only, time-zone
  independent) carries the Malaysia date.

The user confirmed the raw Dataverse values are 8 h off from real time
(2026-12-04). Decision: **write exit times as true UTC for both tables**, the way
Dataverse's own form already stores guards' exits, so the model-driven app and the
existing records agree. Verified on a real record on 2026-12-09: entry
`09:10:00Z` (wall clock), exit `01:16:00Z` (09:16 MYT). (An earlier version
wrote contractor exits as wall clock; that showed existing exits 8 h early on the
records screen and would have stored new ones 8 h late.) Display all times as
Malaysia local: contractor entry as stored, every other time + 8 h. The conversion
lives in one small helper with tests.

## Time window

Thousands of old records were never closed (≈3,960 contractor records with no
exit time, ≈2,090 visitors with no time out), so "still inside" cannot mean
"no exit time ever". Only records **created in the last 24 hours** appear.
Older open records stay untouched in Dataverse and are handled in the
model-driven app.

## Supervisor records and export (added 2026-12-04)

Exports are **not** on the guard page — the shared gate password keeps its
24-hour limit. Supervisors sign in to the OSHES portal with their Microsoft
account as usual.

- New portal page **Rekod Pengawal** (route `/guardhouse-records`), in the
  navigation for OSHES admins and auditors only (`VITE_OSHES_ADMIN_GROUP`,
  `VITE_OSHES_AUDITOR_GROUP` — the same rule as the Smoking log).
- Filters: table (Kenderaan/Kontraktor or Pelawat), gate (all, or one of the
  four), date range by record created date (= arrival) in Malaysia time (default today, at most
  92 days). Shows a table of the matching records, newest first.
- **Muat turun Excel** and **Muat turun CSV** for what is on screen:
  - Excel through the existing `src/utils/xlsxTable.ts`
    (`buildXlsxTable` / `downloadBlob`): styled table, filter buttons, frozen
    header, auto column width, wrapped text with auto row height,
    signatures drawn as pictures.
  - CSV through the existing `csvRow` (`src/utils/csv.ts`), with a UTF-8 BOM
    so Excel opens Malay text correctly; signatures become `Ada`/`Tiada`.
  - File names: `rekod-kenderaan-<gate>-<from>-<to>.xlsx` /
    `rekod-pelawat-…`.
  - Columns: every column in "The two tables" above, choice values as their
    labels, times in Malaysia local time as `DD/MM/YYYY h:mm AM/PM` (12-hour, since 2026-12-09).
- **Pagination, server-side.** The table loads one page at a time: 50 rows
  (choice of 25 / 50 / 100), newest first. Bar under the table: "1–50 daripada
  1,284", first / previous / page numbers / next / last. The server queries
  Dataverse with FetchXML `page`/`count` and `returntotalrecordcount`, so each
  page is one small request and the total is known. Changing a filter goes
  back to page 1. Signatures are **not** loaded for the on-screen table
  (a "Ada/Tiada" column instead); only the Excel export fetches them.
- **Loading state.** While a page or an export is loading:
  - the table shows skeleton rows (grey shimmering bars in the same column
    layout, `prefers-reduced-motion` → no shimmer) with `aria-busy="true"`;
  - every filter, page button and download button is `disabled`, and a
    request already in flight is cancelled (`AbortController`) if a newer one
    starts, so a late answer never overwrites a newer page;
  - a download button shows a spinner and "Menyediakan fail…" until the file
    is saved; a second click does nothing.
  - On error: the message and a **Cuba lagi** (retry) button in place of the
    rows; filters become usable again.
- **Export** fetches every matching row (in pages of 500 behind the scenes,
  progress "Memuat 1,000 / 1,284…") up to the 5,000-row cap.
- The guard page follows the same rule: **Hantar**, **Keluar** and **Batal**
  are disabled with a spinner while their request runs, so a double tap can
  never save twice.
- Data comes from a `records` action on `api/guard.ts`: it takes the
  caller's delegated SharePoint token (as `resolveFormBuilder` in
  `api/_utils/formBuilderAccess.ts` does), checks membership of the admin or
  auditor group, then queries Dataverse with the app credential. Without that
  membership → 403. Parameters: `kind`, `gate|all`, `from`, `to`, `page`,
  `pageSize` (25/50/100, or 500 with `export=1` and `includeSignatures=1`).
  Returns `{ rows, total, page, pageSize }`. Export stops at 5,000 rows and
  the page says so when the cap is hit.

## Admin setup (one-time, written up for the user)

1. Power Platform admin centre → environment → Settings → Users + permissions →
   **Application users** → New → pick the OSHES app registration.
2. Give it a security role with Read + Write (organization level) on the two
   tables only — a new role "OSHES Guardhouse" rather than System
   Administrator.
3. In Vercel set `DATAVERSE_URL`, `GUARD_PASSWORD` and `GUARD_SESSION_SECRET`
   (a long random value), then redeploy.

Confirmed: the Dataverse environment's tenant is the same tenant as
`VITE_AZURE_TENANT_ID` in `.env.local`, so the existing app registration can
be added as an application user.

## Tests

- Gate → choice mapping, both tables.
- Session cookie: valid, expired, tampered, password changed.
- Allow-list: unknown fields dropped; signature must be a PNG data URL under a
  size cap.
- Time helper: wall-clock-as-UTC and true-UTC both directions.
- `guard`/`exit` refuse double submits (409) and records outside the gate or
  window.

## Approaches considered

| | Approach | Trade-off | Verdict |
|---|---|---|---|
| **A** | Separate plain page on the OSHES site + one server function holding the password check and Dataverse access | One admin step to grant the app access to Dataverse | **Chosen** — only option that is both fast and password-only, and keeps credentials server-side; matches how OSHES already serves public links |
| B | New screen inside the existing React app | Guards download the whole app (MUI, MSAL) for three checkboxes; mixes a password-only area into a Microsoft-sign-in app | Rejected |
| C | Power Pages site | No shared-password login (anonymous write or per-guard accounts), heavier pages, anonymous traffic counts against capacity | Rejected |
| — | Canvas Power App | Needs a Microsoft licence and sign-in per guard | Ruled out |

## Left to the builder

- File layout inside `api/_utils/` (e.g. `dataverse.ts`, `guardSession.ts`,
  `guardGates.ts`).
- Exact visual styling within the constraints above.
- Whether the dev server needs a rewrite for `/guard`.

## Basic HTML layout, search and all records (added 2026-12-09)

- **Look:** plain "basic HTML" page — text links, native controls, plain tables,
  squared corners — in the DESIGN.md colours. Desktop: folder-style links on the
  left (type: Kenderaan / Kontraktor, Pelawat; list: Menunggu pengawal, Masih di
  dalam, Semua rekod) and a table; detail page in two columns. Phone (< 720 px):
  the links wrap on top, each table row becomes a stacked card with its action on
  the right, 44 px touch targets. Browser/Android back leaves a record for the list.
- **Menunggu / Masih di dalam:** 10 rows a page; search by vehicle number,
  driver name, company or purpose (visitor: name, company or purpose), filtered as the guard types, spaces ignored.
  **Carian lanjut** picks a Malaysia date range shared by both lists, within the
  **last 7 days** (today and the 6 before); empty = the last 24 hours as before.
  The list query now asks Dataverse only for open records (guard section empty
  or no exit), up to 500.
- **Semua rekod:** every record of the gate for all time, newest first, server
  pages of 10/25/50 with total count, search (vehicle/driver or visitor name, company, purpose),
  status filter (Menunggu pengawal / Masih di dalam / Sudah keluar) and an
  optional date range. Never signatures or phone numbers in the list.
- **Reading vs changing:** `get` opens any record of the gate (so old ones can be
  viewed from Semua rekod) and returns `status` and `editable`. Guard section,
  Keluar and Batal only work on records created in the 7-day window; older ones
  are read-only on this page.
- **Hantar & rekod masa keluar:** the **…** button beside Hantar offers it; one
  write sets the guard section and the exit time (`exitNow: true`), then the
  usual Batal bar can undo the exit.
- **Hantar & pilih masa keluar… (added 2026-12-09):** the same menu opens a
  date-and-time field (Malaysia time, minute precision, default now). The guard
  section and that exit time are written together (`exitAt: "YYYY-MM-DDTHH:mm"`).
  Refused if before the minute the record was created or more than a minute in
  the future. No Batal bar for a chosen time; the confirmation names the time.
- **Guard section on the record page (added 2026-12-09):** once the guard
  section is filled (Masih di dalam or Sudah keluar), the record page shows it
  read-only beside the arrival details: contractor — guard name, Safety Helmet /
  Safety Shoe / Long Pants (Ya/Tidak), pass number, exit time and the guard's
  signature; visitor — pass number and exit time.
- **12-hour times (added 2026-12-09):** the guard page and the supervisor
  records screen and exports show times as `h:mm AM/PM`.
- This widens what the shared guard password can see (all records of a gate,
  read-only) — decided by the product owner on 2026-12-09.
