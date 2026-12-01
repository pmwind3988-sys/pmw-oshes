# Toolbox Form

A public log of workers taking a toolbox out. No sign-in; submission only.
Public link: `/toolbox` (QR poster under Manage › Toolbox Form).

## One-time setup

1. **Create the form**: Manage › Toolbox Form › **Set up Toolbox Form**. One press
   creates the responses list, publishes the questions and adds the form to the
   forms list (public, no approval layers). It does nothing if the form exists.
   You can still edit and republish it in the form builder afterwards, but keep
   these question names:

   | Name | Type | Required |
   |---|---|---|
   | `FullName` | Single-line text | Yes |
   | `PassportIC` | Single-line text (passport or IC no.) | Yes |
   | `Factory` | Dropdown: F1, F2, F3, F4, F5 | Yes |
   | `ToolboxType` | Single-line text, read-only | No (the server fills it) |
   | `SessionAt` | Date and time, read-only | No (the server fills it) |
   | `ConductedBy` | Single-line text, read-only | No (the server fills it) |
   | `Signature` | Signature pad | Yes |

   Its old `/form/toolbox-form` link forwards to `/toolbox`.
2. **Add toolbox types**: Manage › Toolbox Form › Toolbox & session. Add at least
   two, give each a Malay name, and pick the one the form logs. The form stays
   closed until one is picked. Then set its **date & time** (Malaysia time) and
   **conducted by**; the form shows "Not set" until you do.
3. **Lock down the submissions**: Manage › Toolbox Form › Link, poster & access ›
   *Restrict to site owners*. The “Toolbox Form” list then stops inheriting the
   site's permissions and only the site's Owners group can read it. The server
   keeps writing with its own app permission.

## What the app adds on top of the builder

- Language choice (Bahasa Melayu / English) before the form, remembered on the device.
- Full name and passport / IC no. remembered on the device after a submit.
  Factory and signature start blank every time.
- The toolbox type, date & time and conducted-by are set by OSHES and locked.
  `api/submit-form.ts` overwrites whatever the browser sends with the active
  row of the **Toolbox Types** list (`Title`, `SessionAt`, `ConductedBy`).
- Rows from before passport and IC were one answer show both, joined with " / ".
  Opening Manage › Toolbox Form adds any column a newer version writes.
- Admin log with date range, pagination, and CSV / Excel (.xlsx) export.

Code: `src/pages/ToolboxFormPage.tsx`, `src/pages/portal/ToolboxScreen.tsx`,
`src/utils/toolbox/`, `api/_utils/toolbox.ts`.
