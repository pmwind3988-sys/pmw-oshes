# Toolbox Form

A public log of workers taking a toolbox out. No sign-in; submission only.
Public link: `/toolbox` (QR poster under Manage › Toolbox Form).

## One-time setup

1. **Build the form in the form builder** (`pmw-hrform`, `/admin/builder?site=oshes`):
   - Title exactly **Toolbox Form**, public, **no approval layers**.
   - Questions, with these exact names:

     | Name | Type | Required |
     |---|---|---|
     | `FullName` | Single-line text | Yes |
     | `PassportNo` | Single-line text | No |
     | `ICNumber` | Single-line text | No |
     | `Factory` | Dropdown: F1, F2, F3, F4, F5 | Yes |
     | `ToolboxType` | Single-line text, read-only | No (the server fills it) |
     | `Signature` | Signature pad | Yes |

   - Publish it. It then shows in the forms list like any other, and its old
     `/form/<slug>` link forwards to `/toolbox`.
2. **Add toolbox types**: Manage › Toolbox Form › Toolbox types. Add at least
   two, give each a Malay name, and pick the one the form logs. The form stays
   closed until one is picked.
3. **Lock down the submissions**: Manage › Toolbox Form › Link, poster & access ›
   *Restrict to site owners*. The “Toolbox Form” list then stops inheriting the
   site's permissions and only the site's Owners group can read it. The server
   keeps writing with its own app permission.

## What the app adds on top of the builder

- Language choice (Bahasa Melayu / English) before the form, remembered on the device.
- Full name, passport no. and IC number remembered on the device after a submit.
  Factory, toolbox type and signature start blank every time.
- The toolbox type is set by OSHES and locked. `api/submit-form.ts` overwrites
  whatever the browser sends with the active type from the **Toolbox Types** list.
- Admin log with date range, pagination, and CSV / Excel (.xlsx) export.

Code: `src/pages/ToolboxFormPage.tsx`, `src/pages/portal/ToolboxScreen.tsx`,
`src/utils/toolbox/`, `api/_utils/toolbox.ts`.
