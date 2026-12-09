# Guardhouse — admin setup

A one-time setup for the IT / OSHES admin. No coding is needed; everything is done in
the Power Platform admin centre and the Vercel dashboard.

## What this is

- **Guards** open `https://pmw-oshes.vercel.app/guard` on the shared gate phones. They
  type one shared password, pick their gate, and record arrivals and departures of
  contractors, vehicles and visitors. They do not need a Microsoft account.
- **Supervisors** use **Rekod Pengawal** in the OSHES portal to look through the records
  and download them as Excel or CSV. They sign in with their normal Microsoft account.
  OSHES admins and auditors see it in the menu automatically; nobody else does.

Records are kept in Dataverse, in the tables **REKOD MASUK KELUAR** and **Visitor Data**.
Until the steps below are done, the guard page shows
"Halaman pengawal belum disediakan. Hubungi OSHES." and nothing can be saved.

---

## 1. Let the app use Dataverse

The OSHES app registration needs permission to read and write those two tables. This is
done by creating a purpose-made role, then adding the app as an "application user" with
that role.

### First, create the role "OSHES Guardhouse"

Use a new role, not System Administrator, so the app can touch only what it needs.

1. Open the **Power Platform admin centre** and choose the environment
   `org07dd3269`.
2. Go to **Settings → Users + permissions → Security roles**, choose **New role** and
   name it **OSHES Guardhouse**.
3. Give it **Read** and **Write** at **Organization** level on these two tables only:
   - **REKOD MASUK KELUAR**
   - **Visitor Data**
4. Save the role.

### Then, add the application user

1. In the same environment, go to **Settings → Users + permissions → Application users**.
2. Choose **New app user**, then **Add an app**, and pick the OSHES app registration
   (its client ID ends in `…f171`).
3. Choose the **business unit**, add the security role **OSHES Guardhouse**, and
   **Create**.

---

## 2. Set the three values in Vercel

In Vercel, open the project → **Settings → Environment Variables**. Add the following to
Production (and Preview and Development if you test there).

| Name | What to put |
|---|---|
| `DATAVERSE_URL` | The address of the Dataverse environment, with no trailing slash |
| `GUARD_PASSWORD` | The shared password the guards will type. Choose something hard to guess |
| `GUARD_SESSION_SECRET` | A long random value of at least 32 characters (see below) |

Generate `GUARD_SESSION_SECRET` by running this on any computer with Node installed, and
paste the result in:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Keep both values private. Do not put them in email, chat or the repository.

Then go to **Deployments**, open the latest one and choose **Redeploy**. Vercel only
reads new values when it deploys, so skipping this step leaves the page unconfigured.

---

## 3. Check it works

1. Open `https://pmw-oshes.vercel.app/guard` on a phone or computer.
2. Sign in with the guard password and a guard name.
3. Pick a gate. Today's arrivals for that gate should appear. If nothing arrived today
   the lists will simply be empty, so record a test arrival first if needed.
4. Mark one record as having left (**Keluar**). Then open the model-driven app and check
   the same record: its **Keluar** time should sit after its **Masuk** time and match
   the moment you tapped.
5. Open **Rekod Pengawal** in the OSHES portal as an OSHES admin or auditor and confirm
   the same record is listed for today.
6. On the guard page, tap **Keluar** on a record and then **Batal** within a minute, and
   confirm the exit clears and the record is back in the list.
7. In **Rekod Pengawal**, download **Excel** for a week of records and confirm the file
   opens with the signature pictures.

Remove or ignore any test records afterwards.

---

## Changing the guard password

1. Change `GUARD_PASSWORD` in Vercel (**Settings → Environment Variables**).
2. **Redeploy**.
3. Tell the guards the new password.

Changing the password **signs every device out**, so each guard has to sign in again with
the new one. Do this whenever a guard leaves or the password may have been shared too
widely. Changing `GUARD_SESSION_SECRET` also signs everyone out, and nothing else.

Without a change, a sign-in lasts 12 hours.

Five wrong passwords lock sign-in for 5 minutes. Several gate phones on the same mobile
network may share one lockout, so if one phone is locked out the others may be too.

## The guard link

Put this on each gate phone's home screen:

```
https://pmw-oshes.vercel.app/guard
```

---

## If something is wrong

| What you see | Likely cause | What to do |
|---|---|---|
| Guard page says **"Halaman pengawal belum disediakan"** | One of the three values is missing, `GUARD_SESSION_SECRET` is shorter than 32 characters, or the project was not redeployed after setting them | Check all three in Vercel, lengthen the secret if needed, then **Redeploy** |
| Guard signs in but the lists are empty or show an error | The application user or its security role is missing, or the role lacks Read/Write on one of the two tables | Repeat section 1 and confirm the **OSHES Guardhouse** role is assigned to the application user |
| **Rekod Pengawal** is missing, or says the person has no access | The person is not in the OSHES admin or auditor group | Add them to the group named in `VITE_OSHES_ADMIN_GROUP` or `VITE_OSHES_AUDITOR_GROUP` (see `SETUP.md`, section A) |
| Guards are asked to sign in again unexpectedly | The password or secret was changed, or 12 hours have passed | Expected; sign in again |
