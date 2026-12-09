/**
 * GuardhouseRecordsScreen.tsx — Manage › Rekod Pengawal.
 *
 * OSHES admins and auditors page through the guardhouse records in Dataverse
 * (contractor vehicles or visitors, by gate and arrival date) and download them
 * as Excel or CSV. The server pages the records, so only one page is ever in the
 * browser; while a page or a download is loading every control is locked and a
 * newer page request cancels the older one, so a late answer never replaces it.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  Box, Button, CircularProgress, NativeSelect, Skeleton, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from "@mui/material";
import ManageLayout from "../../components/portal/ManageLayout";
import { Callout, PageHeader, Widget } from "../../components/Widget";
import { Download } from "../../components/ui/Icons";
import { malaysiaDateStamp } from "../../utils/malaysiaTime";
import { pageSpan, pageWindow } from "../../utils/paginate";
import { buildXlsxTable, downloadBlob } from "../../utils/xlsxTable";
import { exportFileName, guardhouseCsv } from "../../utils/guardhouse/export";
import {
  COUNT_CAP, fetchAllForExport, fetchRecords,
  type GateFilter, type GuardKind, type PageSize, type RecordsFilters, type RecordsPage,
} from "../../utils/guardhouse/recordsApi";

const DAY_MS = 24 * 60 * 60 * 1000;
/** 92 days inclusive: the end may be at most 91 days after the start. */
const MAX_SPAN_DAYS = 91;
const SKELETON_ROWS = 6;
/** Bar widths, so the skeleton reads as dates, codes and names rather than one block. */
const SKELETON_WIDTHS = [110, 110, 28, 80, 120, 120, 90, 100];
const PAGE_SIZES: PageSize[] = [25, 50, 100];

const GATES: { value: GateFilter; label: string }[] = [
  { value: "all", label: "Semua pintu" },
  { value: "f1f2", label: "F1 / F2" },
  { value: "f3", label: "F3" },
  { value: "f4", label: "F4" },
  { value: "corporate", label: "Corporate" },
];

const MONTHS = ["Jan", "Feb", "Mac", "Apr", "Mei", "Jun", "Jul", "Ogo", "Sep", "Okt", "Nov", "Dis"];

const fmt = (n: number) => n.toLocaleString("en-US");
const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const shiftDay = (day: string, days: number) => dayOf(dayMs(day) + days * DAY_MS);
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(dayMs(v));

/** "4 Dis 2026", or "4 Dis" when the year is said elsewhere. */
function malayDate(day: string, withYear = true): string {
  const [y, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ""}`;
}

function rangeLabel(from: string, to: string): string {
  if (from === to) return malayDate(from);
  return `${malayDate(from, from.slice(0, 4) !== to.slice(0, 4))} – ${malayDate(to)}`;
}

/** The count as shown: Dataverse stops counting at 5,000. */
const totalLabel = (total: number) => (total >= COUNT_CAP ? `${fmt(COUNT_CAP)}+` : fmt(total));

/**
 * Keeps `from` ≤ `to` and the range within 92 days, moving the other end to
 * fit the one the person just changed.
 */
export function clampRange(filters: RecordsFilters, changed: "from" | "to"): RecordsFilters {
  let from = dayMs(filters.from);
  let to = dayMs(filters.to);
  if (changed === "from") {
    if (to < from) to = from;
    if (to - from > MAX_SPAN_DAYS * DAY_MS) to = from + MAX_SPAN_DAYS * DAY_MS;
  } else {
    if (from > to) from = to;
    if (to - from > MAX_SPAN_DAYS * DAY_MS) from = to - MAX_SPAN_DAYS * DAY_MS;
  }
  return { ...filters, from: dayOf(from), to: dayOf(to) };
}

export interface RecordsState {
  filters: RecordsFilters;
  page: number;
  pageSize: PageSize;
  status: "loading" | "ready" | "error";
  /** The page on screen; null until one loads, and after a failed load. */
  data: RecordsPage | null;
  error: string;
  /** Last column headers seen per table, so the skeleton keeps the table's shape. */
  columns: Partial<Record<GuardKind, string[]>>;
  exporting: { format: "xlsx" | "csv"; loaded: number; total: number } | null;
  exportError: string;
  /** The last download stopped at 5,000 rows. */
  capped: boolean;
}

export type RecordsController = ReturnType<typeof createRecordsController>;

const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/**
 * The screen's state and every action on it, outside React so the paging and
 * cancelling rules can be tested without a DOM.
 */
export function createRecordsController(initial: RecordsFilters) {
  let state: RecordsState = {
    filters: initial,
    page: 1,
    pageSize: 50,
    status: "loading",
    data: null,
    error: "",
    columns: {},
    exporting: null,
    exportError: "",
    capped: false,
  };
  const listeners = new Set<() => void>();
  let inflight: AbortController | null = null;
  let exportCtrl: AbortController | null = null;

  const set = (patch: Partial<RecordsState>) => {
    state = { ...state, ...patch };
    listeners.forEach((l) => l());
  };

  function load() {
    inflight?.abort();
    const ctrl = new AbortController();
    inflight = ctrl;
    const { filters, page, pageSize } = state;
    set({ status: "loading", error: "", capped: false, exportError: "" });
    fetchRecords({ ...filters, page, pageSize }, ctrl.signal).then(
      (data) => {
        if (ctrl.signal.aborted) return;
        inflight = null;
        set({ status: "ready", data, columns: { ...state.columns, [filters.kind]: data.columns } });
      },
      (e: unknown) => {
        if (ctrl.signal.aborted) return;
        inflight = null;
        set({ status: "error", data: null, error: messageOf(e, "Rekod tidak dapat dimuatkan.") });
      },
    );
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    start: load,
    /** Cancels the page request and any download in flight (the screen is closing). */
    dispose() {
      inflight?.abort();
      inflight = null;
      exportCtrl?.abort();
      exportCtrl = null;
    },
    /** A filter changed: back to page 1. A cleared or invalid date is ignored. */
    setFilters(patch: Partial<RecordsFilters>) {
      const changed = "from" in patch ? "from" : "to" in patch ? "to" : null;
      if (changed && !isDay(patch[changed] ?? "")) return;
      const next = { ...state.filters, ...patch };
      set({ filters: changed ? clampRange(next, changed) : next, page: 1 });
      load();
    },
    goToPage(page: number) {
      set({ page });
      load();
    },
    setPageSize(pageSize: PageSize) {
      set({ pageSize, page: 1 });
      load();
    },
    retry: load,
    /** Every matching record as a file. A second press while one is being made does nothing. */
    async download(format: "xlsx" | "csv") {
      if (state.exporting || state.status === "loading") return;
      const { filters } = state;
      set({ exporting: { format, loaded: 0, total: Math.min(state.data?.total ?? 0, COUNT_CAP) }, exportError: "", capped: false });
      const ctrl = new AbortController();
      exportCtrl = ctrl;
      try {
        const result = await fetchAllForExport(
          { ...filters, includeSignatures: format === "xlsx" },
          (loaded, total) => { if (!ctrl.signal.aborted) set({ exporting: { format, loaded, total } }); },
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        const name = exportFileName(filters.kind, filters.gate, filters.from, filters.to, format);
        const blob = format === "xlsx"
          ? await buildXlsxTable(result.columns, result.rows, filters.kind === "contractor" ? "Kenderaan" : "Pelawat")
          : new Blob([guardhouseCsv(result.columns, result.rows)], { type: "text/csv;charset=utf-8" });
        if (ctrl.signal.aborted) return;
        downloadBlob(blob, name);
        exportCtrl = null;
        set({ exporting: null, capped: result.capped });
      } catch (e) {
        if (ctrl.signal.aborted) return;
        exportCtrl = null;
        set({ exporting: null, exportError: messageOf(e, "Fail tidak dapat disediakan.") });
      }
    },
  };
}

type Actions = Pick<RecordsController, "setFilters" | "goToPage" | "setPageSize" | "retry" | "download">;

const labelSx = { fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "text.secondary" } as const;

/** Grey bars in the table's shape; the shimmer stops for people who ask for less motion. */
const skeletonSx = {
  "@media (prefers-reduced-motion: reduce)": { animation: "none", "&::after": { animation: "none", display: "none" } },
} as const;

function DownloadButton({ format, label, state, busy, onClick }: {
  format: "xlsx" | "csv";
  label: string;
  state: RecordsState;
  busy: boolean;
  onClick: () => void;
}) {
  const mine = state.exporting?.format === format ? state.exporting : null;
  const empty = !state.data || state.data.total === 0;
  return (
    <Button
      variant={format === "xlsx" ? "contained" : "outlined"}
      disabled={busy || empty}
      onClick={onClick}
      startIcon={mine ? <CircularProgress size={16} color="inherit" aria-hidden="true" /> : <Download size={18} aria-hidden="true" />}
      sx={{ minHeight: 44, fontWeight: 700, textTransform: "none" }}
    >
      {mine ? `Menyediakan fail… ${fmt(mine.loaded)} / ${fmt(mine.total)}` : label}
    </Button>
  );
}

function RecordsPager({ state, busy, actions }: { state: RecordsState; busy: boolean; actions: Actions }) {
  const total = state.data?.total ?? 0;
  const span = pageSpan(Math.min(total, COUNT_CAP), state.page, state.pageSize);
  const navSx = { minWidth: 40, width: 40, height: 40, p: 0 } as const;
  const go = (n: number) => () => actions.goToPage(n);
  return (
    <Box component="nav" aria-label="Halaman" sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 1.5 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", fontSize: 14, color: "text.secondary" }}>
        <Typography component="label" htmlFor="guard-page-size" sx={{ fontSize: 14 }}>Baris sehalaman</Typography>
        <NativeSelect
          value={state.pageSize}
          disabled={busy}
          onChange={(e) => actions.setPageSize(Number(e.target.value) as PageSize)}
          inputProps={{ id: "guard-page-size" }}
          variant="outlined"
          sx={{ fontSize: 14, minHeight: 36 }}
        >
          {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
        </NativeSelect>
        {state.data && (
          <Typography component="span" sx={{ fontSize: 14 }}>
            {fmt(span.from)}–{fmt(span.to)} daripada {totalLabel(total)}
          </Typography>
        )}
      </Stack>
      <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
        <Button variant="outlined" aria-label="Halaman pertama" disabled={busy || span.page <= 1} onClick={go(1)} sx={navSx}>«</Button>
        <Button variant="outlined" aria-label="Sebelum" disabled={busy || span.page <= 1} onClick={go(span.page - 1)} sx={navSx}>‹</Button>
        {pageWindow(span.page, span.last).map((item, i) =>
          item === "gap" ? (
            <Typography key={`gap-${i}`} component="span" aria-hidden="true" sx={{ px: 0.75, color: "text.secondary" }}>…</Typography>
          ) : (
            <Button
              key={item}
              variant={item === span.page ? "contained" : "outlined"}
              aria-label={`Halaman ${item}`}
              aria-current={item === span.page ? "page" : undefined}
              disabled={busy}
              onClick={go(item)}
              sx={{ ...navSx, fontWeight: item === span.page ? 800 : 600 }}
            >
              {item}
            </Button>
          ),
        )}
        <Button variant="outlined" aria-label="Seterusnya" disabled={busy || span.page >= span.last} onClick={go(span.page + 1)} sx={navSx}>›</Button>
        <Button variant="outlined" aria-label="Halaman terakhir" disabled={busy || span.page >= span.last} onClick={go(span.last)} sx={navSx}>»</Button>
      </Stack>
    </Box>
  );
}

/** Filters, table, pager and downloads for one state. Pure, so each state renders the same way in a test. */
export function RecordsView({ state, actions }: { state: RecordsState; actions: Actions }) {
  const { filters, data } = state;
  const loading = state.status === "loading";
  const busy = loading || state.exporting !== null;
  const columns = state.columns[filters.kind] ?? [];
  const cellCount = Math.max(columns.length, 1);
  const gateLabel = GATES.find((g) => g.value === filters.gate)?.label ?? "";

  return (
    <Stack spacing={2.5}>
      <Widget>
        <Stack direction="row" sx={{ flexWrap: "wrap", alignItems: "flex-end", gap: 2 }}>
          <Stack spacing={0.75}>
            <Typography component="span" sx={labelSx}>Jadual</Typography>
            <ToggleButtonGroup
              exclusive
              aria-label="Jadual"
              value={filters.kind}
              onChange={(_, kind: GuardKind | null) => { if (kind && kind !== filters.kind) actions.setFilters({ kind }); }}
              sx={{ "& .MuiToggleButton-root": { minHeight: 44, px: 2, textTransform: "none", fontWeight: 700, fontSize: 15 } }}
            >
              <ToggleButton value="contractor" disabled={busy}>Kenderaan / Kontraktor</ToggleButton>
              <ToggleButton value="visitor" disabled={busy}>Pelawat</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          <TextField
            select
            id="guard-gate"
            label="Pintu"
            size="small"
            value={filters.gate}
            disabled={busy}
            onChange={(e) => actions.setFilters({ gate: e.target.value as GateFilter })}
            slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
            sx={{ minWidth: 160, "& .MuiInputBase-root": { minHeight: 44 } }}
          >
            {GATES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
          </TextField>
          <TextField
            id="guard-from"
            type="date"
            label="Dari"
            size="small"
            value={filters.from}
            disabled={busy}
            onChange={(e) => actions.setFilters({ from: e.target.value })}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: shiftDay(filters.to, -MAX_SPAN_DAYS), max: filters.to } }}
            sx={{ "& .MuiInputBase-root": { minHeight: 44 } }}
          />
          <TextField
            id="guard-to"
            type="date"
            label="Hingga"
            size="small"
            value={filters.to}
            disabled={busy}
            onChange={(e) => actions.setFilters({ to: e.target.value })}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: filters.from, max: shiftDay(filters.from, MAX_SPAN_DAYS) } }}
            sx={{ "& .MuiInputBase-root": { minHeight: 44 } }}
          />
          <Box sx={{ flex: 1 }} />
          <DownloadButton format="xlsx" label="Muat turun Excel" state={state} busy={busy} onClick={() => void actions.download("xlsx")} />
          <DownloadButton format="csv" label="Muat turun CSV" state={state} busy={busy} onClick={() => void actions.download("csv")} />
        </Stack>
      </Widget>

      {state.capped && <Callout tone="info">Hanya 5,000 rekod pertama dimuat turun.</Callout>}
      {state.exportError && <Callout tone="warning">Muat turun gagal: {state.exportError}</Callout>}

      {data && !loading && (
        <Typography sx={{ fontSize: 14, color: "text.secondary" }}>
          {totalLabel(data.total)} rekod · {rangeLabel(filters.from, filters.to)} · {filters.gate === "all" ? "semua pintu" : gateLabel}
        </Typography>
      )}

      <Widget bare>
        <Box aria-busy={loading} sx={{ overflowX: "auto" }}>
          <Box
            component="table"
            sx={{
              width: "100%",
              minWidth: 980,
              borderCollapse: "collapse",
              fontSize: 14,
              "& th, & td": { textAlign: "left", px: 1.5, py: 1.5, borderTop: "1px solid", borderColor: "divider", verticalAlign: "top" },
              "& th": { fontSize: 12, textTransform: "uppercase", letterSpacing: "0.04em", color: "text.secondary", bgcolor: "action.hover", borderTop: 0, whiteSpace: "nowrap" },
            }}
          >
            {columns.length > 0 && (
              <thead>
                <tr>{columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
              </thead>
            )}
            <tbody>
              {loading ? (
                Array.from({ length: SKELETON_ROWS }, (_, r) => (
                  <tr key={r}>
                    {Array.from({ length: columns.length || 8 }, (_, c) => (
                      <td key={c}><Skeleton animation="wave" variant="rounded" height={12} width={SKELETON_WIDTHS[c % SKELETON_WIDTHS.length]} sx={skeletonSx} /></td>
                    ))}
                  </tr>
                ))
              ) : state.status === "error" ? (
                <tr>
                  <td colSpan={cellCount}>
                    <Stack direction="row" spacing={2} sx={{ alignItems: "center", flexWrap: "wrap", py: 1 }}>
                      <Typography role="alert" sx={{ fontWeight: 600 }}>{state.error}</Typography>
                      <Button variant="outlined" onClick={() => actions.retry()} sx={{ minHeight: 44, textTransform: "none", fontWeight: 700 }}>
                        Cuba lagi
                      </Button>
                    </Stack>
                  </td>
                </tr>
              ) : !data || data.rows.length === 0 ? (
                <tr><td colSpan={cellCount}>Tiada rekod untuk tapisan ini.</td></tr>
              ) : (
                data.rows.map((row, i) => (
                  <tr key={i}>
                    {data.columns.map((c) => <td key={c}>{row[c] || "—"}</td>)}
                  </tr>
                ))
              )}
            </tbody>
          </Box>
        </Box>
      </Widget>

      <RecordsPager state={state} busy={busy} actions={actions} />
      <Typography sx={{ fontSize: 13, color: "text.secondary" }}>
        Julat maksimum 92 hari. Masa dalam waktu Malaysia. Semasa memuat, semua butang dikunci.
      </Typography>
    </Stack>
  );
}

/** Manage › Rekod Pengawal: today's records at every gate to start with. */
export default function GuardhouseRecordsScreen() {
  const [controller] = useState(() => {
    const today = malaysiaDateStamp();
    return createRecordsController({ kind: "contractor", gate: "all", from: today, to: today });
  });
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);

  useEffect(() => {
    controller.start();
    return () => controller.dispose();
  }, [controller]);

  return (
    <ManageLayout active="guardhouse">
      <Box sx={{ maxWidth: 1400 }}>
        <PageHeader title="Rekod Pengawal" subtitle="Rekod masuk keluar dari Dataverse. Muat turun untuk laporan." />
        <RecordsView state={state} actions={controller} />
      </Box>
    </ManageLayout>
  );
}
