import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Box, Button, CircularProgress, Menu, MenuItem, Radio, Stack, Tab, Tabs, TextField, Typography,
} from "@mui/material";
import ManageLayout from "../../components/portal/ManageLayout";
import { Callout, PageHeader, Widget } from "../../components/Widget";
import { Pager } from "../../components/simple/Pager";
import { usePortal } from "../../contexts/PortalContext";
import { downloadCsv } from "../../utils/csv";
import { malaysiaDateStamp } from "../../utils/malaysiaTime";
import { paginate } from "../../utils/paginate";
import { formatToolboxDateTime, fromMytLocalInput, toMytLocalInput } from "../../utils/toolbox/config";
import {
  addToolboxType, deleteToolboxType, ensureToolboxTypesList, fetchSignature, loadToolboxRows, loadToolboxTypes,
  readResponseAccess, restrictResponsesToOwners, setActiveToolboxType, updateToolboxType,
  type AdminToolboxType, type ResponseAccess, type ToolboxRow,
} from "../../utils/toolbox/adminStore";
import { downloadBlob, toolboxCsv, toolboxXlsx } from "../../utils/toolbox/export";
import { printToolboxPoster, toolboxFormUrl } from "../../utils/toolbox/poster";
import { ensureToolboxResponseList, masterRowExists, setupToolboxForm } from "../../utils/toolbox/setup";

type View = "log" | "types" | "share";

const DAY_MS = 24 * 60 * 60 * 1000;
const MYT_MS = 8 * 60 * 60 * 1000;

/** Today in Malaysia as yyyy-mm-dd. */
function mytDate(offsetDays = 0): string {
  return new Date(Date.now() + MYT_MS + offsetDays * DAY_MS).toISOString().slice(0, 10);
}

/** Midnight MYT of a yyyy-mm-dd, as an ISO instant. */
function mytMidnightIso(date: string, plusDays = 0): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + plusDays) - MYT_MS).toISOString();
}

function rowMatches(row: ToolboxRow, q: string, type: string, factory: string): boolean {
  if (type && row.toolboxType !== type) return false;
  if (factory && row.factory !== factory) return false;
  if (!q) return true;
  const hay = `${row.fullName} ${row.passportIc} ${row.conductedBy}`.toLowerCase();
  return hay.includes(q.toLowerCase());
}

function SignatureThumb({ url, token }: { url: string; token: () => Promise<string> }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let alive = true;
    let objectUrl = "";
    void (async () => {
      const bytes = await fetchSignature(await token(), url);
      if (!alive || !bytes) return;
      objectUrl = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
      setSrc(objectUrl);
    })();
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, token]);
  if (!url) return <>—</>;
  return src
    ? <Box component="img" src={src} alt="Signature" sx={{ height: 32, maxWidth: 110, objectFit: "contain", display: "block" }} />
    : <Box component="a" href={url} target="_blank" rel="noopener noreferrer" sx={{ fontSize: 13 }}>View</Box>;
}

function LogView({ token }: { token: () => Promise<string> }) {
  const { toast } = usePortal();
  const [from, setFrom] = useState(mytDate(-6));
  const [to, setTo] = useState(mytDate());
  const [rows, setRows] = useState<ToolboxRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [factory, setFactory] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    if (!from || !to || from > to) {
      setError("Choose a From date on or before the To date.");
      return;
    }
    setLoading(true);
    setError("");
    try {
      setRows(await loadToolboxRows(await token(), mytMidnightIso(from), mytMidnightIso(to, 1)));
      setPage(1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load submissions.");
    } finally {
      setLoading(false);
    }
  }, [from, to, token]);

  useEffect(() => { void load(); }, [load]);

  const filtered = useMemo(() => rows.filter((r) => rowMatches(r, q.trim(), type, factory)), [rows, q, type, factory]);
  const shown = paginate(filtered, page, size);
  const types = useMemo(() => [...new Set(rows.map((r) => r.toolboxType).filter(Boolean))].sort(), [rows]);

  const exportCsv = () => {
    setMenu(null);
    downloadCsv(toolboxCsv(filtered), `toolbox-submissions-${malaysiaDateStamp()}.csv`);
    toast(`Exported ${filtered.length} rows`);
  };

  const exportXlsx = async () => {
    setMenu(null);
    setExporting(true);
    try {
      const t = await token();
      const blob = await toolboxXlsx(filtered, (row) => fetchSignature(t, row.signatureUrl));
      downloadBlob(blob, `toolbox-submissions-${malaysiaDateStamp()}.xlsx`);
      toast(`Exported ${filtered.length} rows`);
    } catch (e) {
      toast(e instanceof Error ? `Export failed: ${e.message}` : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const reset = () => {
    setQ(""); setType(""); setFactory(""); setFrom(mytDate(-6)); setTo(mytDate());
  };

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, alignItems: "center" }}>
        <TextField size="small" label="Search name, passport / IC or conductor" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} sx={{ flex: "1 1 240px" }} />
        <TextField select size="small" label="Toolbox type" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} sx={{ minWidth: 180 }}>
          <MenuItem value="">All toolbox types</MenuItem>
          {types.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Factory" value={factory} onChange={(e) => { setFactory(e.target.value); setPage(1); }} sx={{ minWidth: 130 }}>
          <MenuItem value="">All factories</MenuItem>
          {["F1", "F2", "F3", "F4", "F5"].map((f) => <MenuItem key={f} value={f}>{f}</MenuItem>)}
        </TextField>
        <TextField size="small" type="date" label="From" value={from} onChange={(e) => setFrom(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
        <TextField size="small" type="date" label="To" value={to} onChange={(e) => setTo(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
        <Button onClick={reset}>Reset filters</Button>
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" disabled={exporting || filtered.length === 0} onClick={(e) => setMenu(e.currentTarget)} aria-haspopup="menu">
          {exporting ? "Exporting…" : "Export"}
        </Button>
        <Menu anchorEl={menu} open={Boolean(menu)} onClose={() => setMenu(null)}>
          <MenuItem onClick={() => void exportXlsx()}>
            <Box><Typography sx={{ fontWeight: 700 }}>Excel (.xlsx)</Typography><Typography variant="body2" color="text.secondary">Formatted table, sized columns, signatures as pictures</Typography></Box>
          </MenuItem>
          <MenuItem onClick={exportCsv}>
            <Box><Typography sx={{ fontWeight: 700 }}>CSV (.csv)</Typography><Typography variant="body2" color="text.secondary">Plain data; signature as a link</Typography></Box>
          </MenuItem>
        </Menu>
      </Stack>
      <Typography variant="body2" color="text.secondary">Exports include every row matching the filters and date range, not just this page.</Typography>

      {error && <Callout tone="warning">{error}</Callout>}
      <Widget bare>
        <Box sx={{ overflowX: "auto" }}>
          <Box component="table" sx={{ width: "100%", minWidth: 980, borderCollapse: "collapse", fontSize: 14, "& th, & td": { textAlign: "left", px: 1.75, py: 1.25, borderTop: "1px solid", borderColor: "divider" }, "& th": { fontSize: 12, textTransform: "uppercase", letterSpacing: "0.06em", bgcolor: "action.hover", borderTop: 0 } }}>
            <thead>
              <tr><th>Submitted</th><th>Full name</th><th>Passport / IC no.</th><th>Factory</th><th>Toolbox type</th><th>Date &amp; time</th><th>Conducted by</th><th>Signature</th></tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8}><Stack direction="row" spacing={1} sx={{ alignItems: "center", py: 2 }}><CircularProgress size={18} /><span>Loading…</span></Stack></td></tr>
              ) : shown.rows.length === 0 ? (
                <tr><td colSpan={8}>No submissions in this range.</td></tr>
              ) : shown.rows.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{formatToolboxDateTime(r.submittedAt)}</td>
                  <td style={{ fontWeight: 600 }}>{r.fullName}</td>
                  <td>{r.passportIc || "—"}</td>
                  <td>{r.factory}</td>
                  <td>{r.toolboxType}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{r.sessionAt ? formatToolboxDateTime(r.sessionAt) : "—"}</td>
                  <td>{r.conductedBy || "—"}</td>
                  <td><SignatureThumb url={r.signatureUrl} token={token} /></td>
                </tr>
              ))}
            </tbody>
          </Box>
        </Box>
      </Widget>
      <Pager total={filtered.length} page={page} size={size} onPage={setPage} onSize={(s) => { setSize(s); setPage(1); }} />
    </Stack>
  );
}

/** Date/time and conductor of the toolbox on the public form, saved on its type. */
function SessionPanel({ active, busy, onSave }: {
  active: AdminToolboxType;
  busy: boolean;
  onSave: (patch: { sessionAt: string; conductedBy: string }) => void;
}) {
  const [when, setWhen] = useState(toMytLocalInput(active.sessionAt));
  const [who, setWho] = useState(active.conductedBy);
  const changed = when !== toMytLocalInput(active.sessionAt) || who.trim() !== active.conductedBy;
  return (
    <Widget title={`On the form now: ${active.name}`}>
      <Stack spacing={1.5}>
        <Typography color="text.secondary">
          Workers see these locked and can’t change them. Every submission records them as they are when it’s sent.
        </Typography>
        {(!active.sessionAt || !active.conductedBy) && (
          <Callout tone="warning">Set the date &amp; time and who conducts it — the form shows “Not set” until you do.</Callout>
        )}
        <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.25, alignItems: "center" }}>
          <TextField size="small" type="datetime-local" label="Date & time (Malaysia)" value={when} disabled={busy}
            onChange={(e) => setWhen(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} sx={{ flex: "0 1 240px" }} />
          <TextField size="small" label="Conducted by" value={who} disabled={busy} placeholder="Name"
            onChange={(e) => setWho(e.target.value)} slotProps={{ htmlInput: { maxLength: 200 } }} sx={{ flex: "1 1 220px" }} />
          <Button variant="contained" disabled={busy || !changed}
            onClick={() => onSave({ sessionAt: fromMytLocalInput(when), conductedBy: who.trim() })}>
            Save
          </Button>
        </Stack>
      </Stack>
    </Widget>
  );
}

function TypesView({ token }: { token: () => Promise<string> }) {
  const { toast } = usePortal();
  const [types, setTypes] = useState<AdminToolboxType[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");
  const [newNameMs, setNewNameMs] = useState("");

  const refresh = useCallback(async () => {
    try {
      const t = await token();
      await ensureToolboxTypesList(t);
      setTypes(await loadToolboxTypes(t));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load toolbox types.");
    }
  }, [token]);

  useEffect(() => { void refresh(); }, [refresh]);

  const run = async (work: (t: string) => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await work(await token());
      await refresh();
      toast(done);
    } catch (e) {
      toast(e instanceof Error ? e.message : "That didn't save.");
    } finally {
      setBusy(false);
    }
  };

  if (error) return <Callout tone="warning">{error}</Callout>;
  if (!types) return <CircularProgress size={22} />;
  const active = types.find((t) => t.active);

  return (
    <Stack spacing={2} sx={{ maxWidth: 860 }}>
      <Typography color="text.secondary">
        Pick the toolbox the public form logs. Workers see it locked and can’t change it. Renaming a type doesn’t change past submissions.
      </Typography>
      {!active && <Callout tone="warning">No toolbox type is chosen, so the public form is closed. Pick one below.</Callout>}
      {active && (
        <SessionPanel key={`${active.id}|${active.sessionAt}|${active.conductedBy}`} active={active} busy={busy}
          onSave={(patch) => void run((tok) => updateToolboxType(tok, active.id, patch), "Date, time and conductor saved")} />
      )}
      <Widget bare>
        {types.map((t) => (
          <Stack key={t.id} direction="row" sx={{ flexWrap: "wrap", gap: 1.25, alignItems: "center", px: 2, py: 1.5, borderBottom: "1px solid", borderColor: "divider" }}>
            <Radio checked={t.active} disabled={busy} onChange={() => void run((tok) => setActiveToolboxType(tok, types, t.id), `“${t.name}” is now on the public form`)}
              slotProps={{ input: { "aria-label": `Use ${t.name} on the public form` } }} />
            <TextField size="small" label="Name (English)" defaultValue={t.name} disabled={busy} sx={{ flex: "1 1 200px" }}
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== t.name) void run((tok) => updateToolboxType(tok, t.id, { name: v }), "Renamed"); }} />
            <TextField size="small" label="Nama (Bahasa Melayu)" defaultValue={t.nameMs} disabled={busy} sx={{ flex: "1 1 200px" }}
              onBlur={(e) => { const v = e.target.value.trim(); if (v !== t.nameMs) void run((tok) => updateToolboxType(tok, t.id, { nameMs: v }), "Renamed"); }} />
            {t.active && <Typography sx={{ fontSize: 13, fontWeight: 700, color: "primary.main" }}>Locked on form</Typography>}
            <Button color="error" disabled={busy || t.active || types.length <= 2}
              title={t.active ? "Choose another type first" : types.length <= 2 ? "At least two types must exist" : undefined}
              onClick={() => void run((tok) => deleteToolboxType(tok, t.id), "Removed")}>
              Remove
            </Button>
          </Stack>
        ))}
        <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.25, alignItems: "center", px: 2, py: 1.5 }}>
          <TextField size="small" label="New type (English)" value={newName} onChange={(e) => setNewName(e.target.value)} sx={{ flex: "1 1 200px" }} />
          <TextField size="small" label="Nama (Bahasa Melayu)" value={newNameMs} onChange={(e) => setNewNameMs(e.target.value)} sx={{ flex: "1 1 200px" }} />
          <Button variant="outlined" disabled={busy || !newName.trim()}
            onClick={() => void run(async (tok) => {
              await addToolboxType(tok, newName.trim(), newNameMs.trim(), (types.at(-1)?.sortOrder ?? 0) + 1);
              setNewName(""); setNewNameMs("");
            }, "Added")}>
            + Add toolbox type
          </Button>
        </Stack>
      </Widget>
      {types.length < 2 && <Typography variant="body2" color="text.secondary">Add at least two toolbox types.</Typography>}
    </Stack>
  );
}

function ShareView({ token }: { token: () => Promise<string> }) {
  const { toast } = usePortal();
  const [access, setAccess] = useState<ResponseAccess | null>(null);
  const [busy, setBusy] = useState(false);
  const url = toolboxFormUrl();

  const check = useCallback(async () => setAccess(await readResponseAccess(await token())), [token]);
  useEffect(() => { void check(); }, [check]);

  return (
    <Stack spacing={2.5} sx={{ maxWidth: 760 }}>
      <Widget title="Public link and QR poster">
        <Stack spacing={1.5}>
          <Typography sx={{ wordBreak: "break-all", fontFamily: "monospace" }}>{url}</Typography>
          <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
            <Button variant="outlined" onClick={() => { void navigator.clipboard.writeText(url).then(() => toast("Link copied")); }}>Copy public link</Button>
            <Button variant="contained" onClick={() => { printToolboxPoster().catch((e) => toast(e instanceof Error ? e.message : "Couldn't open the poster")); }}>Print QR poster (A4)</Button>
          </Stack>
        </Stack>
      </Widget>
      <Widget title="Check set-up">
        <Stack spacing={1.25}>
          <Typography color="text.secondary">
            If submitting fails with “field … is not provisioned”, this adds whatever the submissions list is missing. Nothing is deleted.
          </Typography>
          <Box>
            <Button variant="outlined" disabled={busy}
              onClick={() => {
                setBusy(true);
                void (async () => {
                  try {
                    await ensureToolboxResponseList(await token());
                    toast("Submissions list checked — every column is in place");
                  } catch (e) {
                    toast(e instanceof Error ? e.message : "Couldn't check the list");
                  } finally {
                    setBusy(false);
                  }
                })();
              }}>
              Check and repair
            </Button>
          </Box>
        </Stack>
      </Widget>
      <Widget title="Who can read submissions">
        {!access ? <CircularProgress size={20} /> : !access.exists ? (
          <Callout tone="warning">
            The “Toolbox Form” responses list isn’t there yet. Build and publish the Toolbox Form in the form builder first.
          </Callout>
        ) : access.restricted ? (
          <Callout tone="info">Only OSHES site owners can read the Toolbox Form’s submissions. Workers can submit but never read them back.</Callout>
        ) : (
          <Stack spacing={1.5}>
            <Callout tone="warning">
              Submissions currently follow the site’s normal permissions, so site members can read them. Restrict them to OSHES site owners.
            </Callout>
            <Box>
              <Button variant="contained" color="warning" disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void (async () => {
                    try {
                      await restrictResponsesToOwners(await token());
                      toast("Submissions are now readable by site owners only");
                      await check();
                    } catch (e) {
                      toast(e instanceof Error ? e.message : "Couldn't change the permissions");
                    } finally {
                      setBusy(false);
                    }
                  })();
                }}>
                Restrict to site owners
              </Button>
            </Box>
          </Stack>
        )}
      </Widget>
    </Stack>
  );
}

/**
 * Shown while the Toolbox Form doesn't exist yet: one press creates and
 * publishes it, exactly as the app expects it.
 */
function SetupBanner({ token, onDone }: { token: () => Promise<string>; onDone: () => void }) {
  const { toast, userEmail } = usePortal();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await setupToolboxForm(await token(), userEmail || "OSHES admin");
      toast(result.status === "exists" ? "The Toolbox Form already exists — its columns are checked" : "Toolbox Form created and published");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Set-up didn't finish.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Callout tone="warning" title="The Toolbox Form isn't set up yet" sx={{ mb: 2 }}>
      <Stack spacing={1.25}>
        <span>
          One press creates the form in the forms list, publishes it (public, no approval steps) and makes the list
          its submissions go into. You can still edit it in the form builder later; keep the question names.
        </span>
        {error && <span role="alert">Set-up stopped: {error}. Press again to retry — finished steps are skipped.</span>}
        <Box>
          <Button variant="contained" disabled={busy} onClick={() => void run()} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : undefined}>
            {busy ? "Setting up…" : "Set up Toolbox Form"}
          </Button>
        </Box>
      </Stack>
    </Callout>
  );
}

/** Manage › Toolbox Form: the submissions log, the toolbox types, and sharing. */
export default function ToolboxScreen() {
  const { spClient } = usePortal();
  const [view, setView] = useState<View>("log");
  const token = useCallback(() => spClient.acquireToken(), [spClient]);
  const [formExists, setFormExists] = useState<boolean | null>(null);
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const t = await token();
        const exists = await masterRowExists(t);
        if (alive) setFormExists(exists);
        // Adds any column a newer version of the form writes (e.g. PassportIC,
        // SessionAt, ConductedBy), so submissions don't fail after an update.
        if (exists) await ensureToolboxResponseList(t).catch(() => undefined);
      } catch {
        if (alive) setFormExists(null);
      }
    })();
    return () => { alive = false; };
  }, [token, generation]);

  return (
    <ManageLayout active="toolbox">
      <Box sx={{ maxWidth: 1200 }}>
        <PageHeader title="Toolbox Form" subtitle="who took which toolbox, and when" />
        {formExists === false && <SetupBanner token={token} onDone={() => setGeneration((g) => g + 1)} />}
        <Tabs value={view} onChange={(_, v: View) => setView(v)} sx={{ mb: 2 }}>
          <Tab value="log" label="Submissions" />
          <Tab value="types" label="Toolbox & session" />
          <Tab value="share" label="Link, poster & access" />
        </Tabs>
        {view === "log" && <LogView key={generation} token={token} />}
        {view === "types" && <TypesView token={token} />}
        {view === "share" && <ShareView key={generation} token={token} />}
      </Box>
    </ManageLayout>
  );
}
