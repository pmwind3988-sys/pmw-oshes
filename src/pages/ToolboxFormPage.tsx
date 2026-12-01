import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Box, Button, ButtonBase, Checkbox, CircularProgress, Dialog, FormControlLabel, Stack, TextField, Typography,
} from "@mui/material";
import logo from "../assets/logo-128.png";
import toolboxSticker from "../assets/stickers/toolbox.svg";
import doneSticker from "../assets/stickers/toolbox-done.svg";
import errorSticker from "../assets/stickers/error.svg";
import {
  TOOLBOX_FACTORIES, TOOLBOX_FIELDS, TOOLBOX_TEXT, formatToolboxDateTime, readLang, readWorker, saveLang, saveWorker,
  type RememberedWorker, type ToolboxLang, type ToolboxText,
} from "../utils/toolbox/config";
import { PDPA_NOTICE_VERSION, getPdpaRetentionUntil } from "../utils/pdpa";

const API_KEY = import.meta.env.VITE_API_SECRET_KEY || "";
const NAVY = "#2b2870";
const CYAN = "#00658e";
const INK = "#0c0e14";
const MUTED = "#4c5566";
const FONT = "'Barlow', 'Plus Jakarta Sans', system-ui, sans-serif";
const DISPLAY = "'Barlow Condensed', 'Barlow', system-ui, sans-serif";
const BRAND_WASH = "linear-gradient(135deg,#201d56 0%,#2b2870 55%,#00658e 100%)";

interface ToolboxSetup {
  listTitle: string;
  formVersion: string;
  publishKey: string;
  toolboxType: { name: string; nameMs: string; sessionAt?: string; conductedBy?: string } | null;
}

type LoadState = { kind: "loading" } | { kind: "ready"; setup: ToolboxSetup } | { kind: "missing" } | { kind: "failed" };

interface Receipt {
  fullName: string;
  factory: string;
  toolbox: string;
  at: Date;
}

const apiHeaders = {
  "Content-Type": "application/json",
  "X-Requested-With": "XMLHttpRequest",
  ...(API_KEY ? { "X-Api-Key": API_KEY } : {}),
};

async function loadSetup(): Promise<LoadState> {
  try {
    const res = await fetch("/api/public-forms?toolbox=1", { headers: apiHeaders });
    if (res.status === 404) return { kind: "missing" };
    if (!res.ok) return { kind: "failed" };
    const data = (await res.json()) as ToolboxSetup;
    if (!data.listTitle || !data.toolboxType) return { kind: "missing" };
    return { kind: "ready", setup: data };
  } catch {
    return { kind: "failed" };
  }
}

/** Page frame: the phone-width column every state sits in. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ minHeight: "100dvh", bgcolor: "#f7f9fb", color: "#212633", fontFamily: FONT, display: "flex", justifyContent: "center" }}>
      <Box sx={{ width: "100%", maxWidth: 480, display: "flex", flexDirection: "column" }}>{children}</Box>
    </Box>
  );
}

const labelSx = { fontSize: 12, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", color: "#343b4b", fontFamily: FONT } as const;

function Required() {
  return <Box component="span" sx={{ color: "#c0362c" }}> *</Box>;
}

function LanguagePicker({ onPick }: { onPick: (lang: ToolboxLang) => void }) {
  const option = (lang: ToolboxLang, title: string, sub: string, primary: boolean) => (
    <ButtonBase
      onClick={() => onPick(lang)}
      lang={lang}
      sx={{
        width: "100%", minHeight: 64, px: 2.5, borderRadius: "6px", justifyContent: "space-between",
        bgcolor: primary ? NAVY : "#fff", color: primary ? "#fff" : NAVY, border: `1px solid ${NAVY}`, fontFamily: FONT,
        "&:focus-visible": { outline: `3px solid ${CYAN}`, outlineOffset: 2 },
      }}
    >
      <Box sx={{ textAlign: "left", lineHeight: 1.2 }}>
        <Box sx={{ fontSize: 18, fontWeight: 700 }}>{title}</Box>
        <Box sx={{ fontSize: 13, opacity: 0.8 }}>{sub}</Box>
      </Box>
      <Box component="span" aria-hidden="true" sx={{ fontSize: 22 }}>›</Box>
    </ButtonBase>
  );
  return (
    <Frame>
      <Stack spacing={2} sx={{ alignItems: "center", textAlign: "center", px: 2.5, py: 5, flex: 1 }}>
        <Box component="img" src={logo} alt="PMW" sx={{ height: 56 }} />
        <Typography sx={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: CYAN, fontFamily: FONT }}>PMW OSHES</Typography>
        <Typography component="h1" sx={{ m: 0, fontFamily: DISPLAY, fontWeight: 700, fontSize: 40, lineHeight: 1.08, color: NAVY }}>
          Borang Toolbox
          <Box component="span" sx={{ display: "block", color: MUTED, fontSize: 28 }}>Toolbox Form</Box>
        </Typography>
        <Box component="img" src={toolboxSticker} alt="" sx={{ width: 240, maxWidth: "80%" }} />
        <Typography sx={{ fontWeight: 600, color: INK, fontFamily: FONT }}>Pilih bahasa · Choose language</Typography>
        <Stack spacing={1.5} sx={{ width: "100%" }}>
          {option("ms", "Bahasa Melayu", "Teruskan dalam Bahasa Melayu", true)}
          {option("en", "English", "Continue in English", false)}
        </Stack>
        <Box sx={{ flex: 1 }} />
        <Typography sx={{ fontSize: 12, color: MUTED, fontFamily: FONT }}>
          Pilihan anda diingati pada peranti ini · Your choice is remembered on this device
        </Typography>
      </Stack>
    </Frame>
  );
}

const SIGNATURE_INK = "#101828";

function SignatureDialog({ text, onCancel, onSave }: { text: ToolboxText; onCancel: () => void; onSave: (dataUrl: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const [hasInk, setHasInk] = useState(false);

  const fit = useCallback((canvas: HTMLCanvasElement | null) => {
    canvasRef.current = canvas;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = SIGNATURE_INK;
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const clear = () => {
    const c = canvasRef.current;
    c?.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    setHasInk(false);
  };

  const btn = { height: 46, borderRadius: "4px", fontFamily: FONT, fontWeight: 600, textTransform: "none", fontSize: 14, whiteSpace: "nowrap", px: 1 } as const;

  return (
    <Dialog
      open
      onClose={onCancel}
      fullWidth
      maxWidth="sm"
      aria-labelledby="toolbox-sign-title"
      sx={{ "& .MuiDialog-container": { alignItems: { xs: "flex-end", sm: "center" } } }}
      slotProps={{
        transition: { onEntered: () => fit(canvasRef.current) },
        paper: { sx: { m: { xs: 0, sm: 2 }, width: "100%", borderRadius: { xs: "10px 10px 0 0", sm: "10px" }, p: 2.5 } },
      }}
    >
      <Stack spacing={1.5}>
        <Typography id="toolbox-sign-title" component="h2" sx={{ fontFamily: DISPLAY, fontSize: 26, fontWeight: 700, color: INK }}>{text.signHere}</Typography>
        <Box sx={{ position: "relative", height: 220, border: "1px dashed #9099a7", borderRadius: "6px", bgcolor: "#f7f9fb" }}>
          <Box
            component="canvas"
            ref={fit}
            aria-label={text.signHere}
            sx={{ width: "100%", height: "100%", display: "block", touchAction: "none", cursor: "crosshair" }}
            onPointerDown={(e: React.PointerEvent<HTMLCanvasElement>) => {
              const ctx = e.currentTarget.getContext("2d");
              if (!ctx) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drawing.current = true;
              const { x, y } = point(e);
              ctx.beginPath();
              ctx.moveTo(x, y);
              ctx.lineTo(x, y);
              ctx.stroke();
              setHasInk(true);
            }}
            onPointerMove={(e: React.PointerEvent<HTMLCanvasElement>) => {
              if (!drawing.current) return;
              const ctx = e.currentTarget.getContext("2d");
              if (!ctx) return;
              const { x, y } = point(e);
              ctx.lineTo(x, y);
              ctx.stroke();
            }}
            onPointerUp={() => { drawing.current = false; }}
            onPointerCancel={() => { drawing.current = false; }}
          />
          <Box aria-hidden="true" sx={{ position: "absolute", left: 16, right: 16, bottom: 30, borderTop: "1px solid #d8dde4", pointerEvents: "none" }} />
          <Typography sx={{ position: "absolute", left: 16, bottom: 6, fontSize: 12, color: "#6b7484", pointerEvents: "none", fontFamily: FONT }}>{text.signHint}</Typography>
        </Box>
        <Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 1 }}>
          <Button variant="outlined" color="inherit" disabled={!hasInk} onClick={clear} sx={btn}>{text.clear}</Button>
          <Button variant="outlined" color="inherit" onClick={onCancel} sx={btn}>{text.cancel}</Button>
          <Button
            variant="contained"
            disabled={!hasInk}
            onClick={() => { const c = canvasRef.current; if (c) onSave(c.toDataURL("image/png")); }}
            sx={{ ...btn, fontWeight: 700, bgcolor: NAVY, "&:hover": { bgcolor: "#201d56" } }}
          >
            {text.saveClose}
          </Button>
        </Box>
      </Stack>
    </Dialog>
  );
}

function Done({ text, receipt }: { text: ToolboxText; receipt: Receipt }) {
  const cell = (label: string, value: string, mono = false) => (
    <Box>
      <Typography sx={{ fontSize: 12, color: MUTED, fontFamily: FONT }}>{label}</Typography>
      <Typography sx={{ fontWeight: 600, fontSize: mono ? 13 : 14, fontFamily: mono ? "'JetBrains Mono', monospace" : FONT }}>{value}</Typography>
    </Box>
  );
  return (
    <Frame>
      <Stack spacing={2.5} sx={{ alignItems: "center", textAlign: "center", px: 2.5, py: 5 }}>
        <Typography sx={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: NAVY, fontFamily: FONT }}>PMW OSHES · Toolbox</Typography>
        <Box component="img" src={doneSticker} alt="" sx={{ width: 280, maxWidth: "85%" }} />
        <Box role="status" sx={{ display: "inline-flex", gap: 0.75, alignItems: "center", bgcolor: "#e2f4ec", color: "#1f8a5b", borderRadius: 999, px: 1.5, py: 0.5, fontSize: 13, fontWeight: 600 }}>
          ✓ {text.doneBadge}
        </Box>
        <Typography component="h1" sx={{ m: 0, fontFamily: DISPLAY, fontWeight: 700, fontSize: 36, lineHeight: 1.08, color: INK }}>{text.doneTitle}</Typography>
        <Box sx={{ width: "100%", bgcolor: "#fff", border: "1px solid #e5e9ee", borderRadius: "6px", p: 2, textAlign: "left", display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "12px 16px" }}>
          {cell(text.name, receipt.fullName)}
          {cell(text.factory, receipt.factory)}
          {cell(text.toolbox, receipt.toolbox)}
          {cell(text.time, formatToolboxDateTime(receipt.at), true)}
        </Box>
        <Typography sx={{ fontSize: 13.5, color: MUTED, fontFamily: FONT }}>{text.savedNote}</Typography>
        <Typography sx={{ fontSize: 13.5, color: MUTED, fontFamily: FONT }}>{text.closeNow}</Typography>
      </Stack>
    </Frame>
  );
}

function Notice({ title, body, onRetry, retryLabel }: { title: string; body: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <Frame>
      <Stack spacing={2} sx={{ alignItems: "center", textAlign: "center", px: 3, py: 8 }}>
        <Box component="img" src={errorSticker} alt="" sx={{ width: 200 }} />
        <Typography component="h1" sx={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 30, color: INK }}>{title}</Typography>
        <Typography sx={{ color: MUTED, fontFamily: FONT }}>{body}</Typography>
        {onRetry && <Button variant="contained" onClick={onRetry} sx={{ bgcolor: NAVY, textTransform: "none", fontWeight: 700 }}>{retryLabel}</Button>}
      </Stack>
    </Frame>
  );
}

/**
 * The public Toolbox Form: no sign-in, submission only. Language is chosen
 * first; name and passport / IC are remembered on this device after a submit.
 * The toolbox type, session date/time and conductor are OSHES's, shown locked.
 */
export default function ToolboxFormPage() {
  const [lang, setLang] = useState<ToolboxLang | null>(() => readLang());
  const [load, setLoad] = useState<LoadState>({ kind: "loading" });
  const remembered = useRef<RememberedWorker | null>(readWorker());
  const [fromMemory, setFromMemory] = useState(Boolean(remembered.current));
  const [fullName, setFullName] = useState(remembered.current?.fullName ?? "");
  const [passportIc, setPassportIc] = useState(remembered.current?.passportIc ?? "");
  const [factory, setFactory] = useState("");
  const [signature, setSignature] = useState("");
  const [consent, setConsent] = useState(false);
  const [signing, setSigning] = useState(false);
  const [phase, setPhase] = useState<"idle" | "sending" | "failed">("idle");
  const [failDetail, setFailDetail] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [receipt, setReceipt] = useState<Receipt | null>(null);

  const reload = useCallback(() => {
    setLoad({ kind: "loading" });
    void loadSetup().then(setLoad);
  }, []);
  useEffect(reload, [reload]);

  useEffect(() => {
    if (lang) document.documentElement.lang = lang;
    document.title = lang === "en" ? "Toolbox Form · PMW OSHES" : "Borang Toolbox · PMW OSHES";
  }, [lang]);

  if (!lang) return <LanguagePicker onPick={(l) => { saveLang(l); setLang(l); }} />;
  const text = TOOLBOX_TEXT[lang];

  if (receipt) return <Done text={text} receipt={receipt} />;
  if (load.kind === "loading") {
    return (
      <Frame>
        <Stack spacing={2} sx={{ alignItems: "center", py: 12 }} role="status">
          <CircularProgress sx={{ color: CYAN }} />
          <Typography sx={{ color: MUTED, fontFamily: FONT }}>{text.loading}</Typography>
        </Stack>
      </Frame>
    );
  }
  if (load.kind === "missing") return <Notice title={text.notReadyTitle} body={text.notReadyBody} />;
  if (load.kind === "failed") return <Notice title={text.failedTitle} body={text.loadFailed} onRetry={reload} retryLabel={text.tryAgain} />;

  const { setup } = load;
  const typeName = setup.toolboxType ? (lang === "ms" ? setup.toolboxType.nameMs : setup.toolboxType.name) : "";
  const sessionAt = setup.toolboxType?.sessionAt ? formatToolboxDateTime(setup.toolboxType.sessionAt) : "";
  const conductedBy = setup.toolboxType?.conductedBy ?? "";

  const check = (): string[] => {
    const out: string[] = [];
    if (!fullName.trim()) out.push(text.needName);
    if (!passportIc.trim()) out.push(text.needPassportIc);
    if (!factory) out.push(text.needFactory);
    if (!signature) out.push(text.needSign);
    if (!consent) out.push(text.needConsent);
    return out;
  };

  const submit = async () => {
    const found = check();
    setProblems(found);
    if (found.length > 0) return;
    setPhase("sending");
    const consentedAt = new Date().toISOString();
    try {
      const res = await fetch("/api/submit-form", {
        method: "POST",
        headers: apiHeaders,
        body: JSON.stringify({
          listTitle: setup.listTitle,
          formVersion: setup.formVersion || undefined,
          publishKey: setup.publishKey || undefined,
          body: {
            [TOOLBOX_FIELDS.fullName]: fullName.trim(),
            [TOOLBOX_FIELDS.passportIc]: passportIc.trim(),
            [TOOLBOX_FIELDS.factory]: factory,
            [TOOLBOX_FIELDS.toolboxType]: setup.toolboxType?.name ?? "",
            [TOOLBOX_FIELDS.signature]: signature,
            SubmittedBy: "GUEST",
          },
          pdpaConsent: true,
          pdpaNoticeVersion: PDPA_NOTICE_VERSION,
          pdpaConsentedAt: consentedAt,
          retentionUntil: getPdpaRetentionUntil(new Date(consentedAt)),
        }),
      });
      const reply = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(reply.error || `HTTP ${res.status}`);
      const worker = { fullName: fullName.trim(), passportIc: passportIc.trim() };
      saveWorker(worker);
      setReceipt({ fullName: worker.fullName, factory, toolbox: typeName, at: new Date() });
      setPhase("idle");
    } catch (e) {
      setFailDetail(e instanceof Error ? e.message : "");
      setPhase("failed");
    }
  };

  const fieldSx = { "& .MuiOutlinedInput-root": { bgcolor: "#fff", borderRadius: "4px", minHeight: 46, fontFamily: FONT } } as const;
  const lockedSx = { ...fieldSx, "& .MuiOutlinedInput-root": { ...fieldSx["& .MuiOutlinedInput-root"], bgcolor: "#eff2f5" } } as const;
  const locked = (id: string, label: string, value: string) => (
    <Stack spacing={0.75} sx={{ minWidth: 0 }}>
      <Typography component="label" htmlFor={id} sx={labelSx}>{label}</Typography>
      <TextField id={id} value={value || text.notSet} disabled fullWidth sx={lockedSx}
        slotProps={{ input: { endAdornment: <Box component="span" aria-hidden="true" sx={{ color: "#6b7484" }}>🔒︎</Box> } }} />
    </Stack>
  );

  return (
    <Frame>
      <Box sx={{ background: BRAND_WASH, color: "#fff", pt: 3, px: 2.5 }}>
        <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
          <Typography sx={{ fontSize: 12, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: "#c2e6f4", fontFamily: FONT }}>PMW OSHES</Typography>
          <ButtonBase
            onClick={() => { saveLang(null); setLang(null); }}
            sx={{ minHeight: 36, px: 1.25, border: "1px solid rgba(255,255,255,.4)", borderRadius: "4px", fontSize: 13, fontWeight: 600, fontFamily: FONT }}
          >
            {text.switchLang}
          </ButtonBase>
        </Stack>
        <Typography component="h1" sx={{ m: 0, mt: 0.5, fontFamily: DISPLAY, fontWeight: 700, fontSize: 40, lineHeight: 1.08 }}>{text.title}</Typography>
        <Typography sx={{ fontSize: 14, color: "#e4e3f2", fontFamily: FONT }}>{text.intro}</Typography>
        <Box sx={{ mx: -2.5, mt: 2, bgcolor: "#fff", px: 4, pt: 2, display: "flex", justifyContent: "center" }}>
          <Box component="img" src={toolboxSticker} alt="" sx={{ width: "100%", maxWidth: 300, display: "block" }} />
        </Box>
      </Box>

      <Stack component="form" noValidate spacing={2.25} sx={{ p: 2.5 }} onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {fromMemory && (
          <Box sx={{ bgcolor: "#e3f2f9", color: "#00374d", borderRadius: "6px", p: 1.5, fontSize: 13.5, fontFamily: FONT }}>
            {text.remembered}{" "}
            <Box
              component="button"
              type="button"
              onClick={() => { saveWorker(null); setFullName(""); setPassportIc(""); setFromMemory(false); }}
              sx={{ background: "none", border: 0, p: 0, font: "inherit", color: CYAN, textDecoration: "underline", cursor: "pointer" }}
            >
              {text.forget}
            </Box>
          </Box>
        )}

        <Stack spacing={1.5}>
          {locked("tb-type", text.toolboxType, typeName)}
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 1.5 }}>
            {locked("tb-session", text.sessionAt, sessionAt)}
            {locked("tb-conductor", text.conductedBy, conductedBy)}
          </Box>
          <Typography sx={{ fontSize: 12, color: MUTED, fontFamily: FONT }}>{text.lockedHint}</Typography>
        </Stack>

        <Stack spacing={0.75}>
          <Typography component="label" htmlFor="tb-name" sx={labelSx}>{text.fullName}<Required /></Typography>
          <TextField id="tb-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required autoComplete="name" fullWidth sx={fieldSx}
            error={problems.includes(text.needName)} slotProps={{ htmlInput: { maxLength: 200 } }} />
        </Stack>

        <Stack spacing={0.75}>
          <Typography component="label" htmlFor="tb-pass" sx={labelSx}>{text.passportIc}<Required /></Typography>
          <TextField id="tb-pass" value={passportIc} onChange={(e) => setPassportIc(e.target.value)} required fullWidth sx={fieldSx}
            error={problems.includes(text.needPassportIc)} slotProps={{ htmlInput: { maxLength: 50 } }} />
        </Stack>

        <Box component="fieldset" sx={{ border: 0, m: 0, p: 0 }}>
          <Typography component="legend" sx={{ ...labelSx, mb: 1, p: 0 }}>{text.factory}<Required /></Typography>
          <Box sx={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 1 }}>
            {TOOLBOX_FACTORIES.map((f) => {
              const on = factory === f;
              return (
                <ButtonBase
                  key={f}
                  onClick={() => setFactory(f)}
                  aria-pressed={on}
                  sx={{
                    height: 46, borderRadius: "4px", fontFamily: FONT, fontWeight: on ? 700 : 600, fontSize: 15,
                    border: `1px solid ${on ? NAVY : problems.includes(text.needFactory) ? "#c0362c" : "#b9c0cb"}`,
                    bgcolor: on ? NAVY : "#fff", color: on ? "#fff" : "#343b4b",
                    "&:focus-visible": { outline: `3px solid ${CYAN}`, outlineOffset: 2 },
                  }}
                >
                  {f}
                </ButtonBase>
              );
            })}
          </Box>
        </Box>

        <Stack spacing={0.75}>
          <Typography id="tb-sign-label" sx={labelSx}>{text.signature}<Required /></Typography>
          <ButtonBase
            onClick={() => setSigning(true)}
            aria-labelledby="tb-sign-label"
            sx={{
              width: "100%", minHeight: 130, borderRadius: "6px", flexDirection: "column", gap: 0.75, p: 1.5,
              border: signature ? "1px solid #b9c0cb" : `2px dashed ${problems.includes(text.needSign) ? "#c0362c" : "#4fb2da"}`,
              bgcolor: signature ? "#fff" : "#e3f2f9", fontFamily: FONT,
              "&:focus-visible": { outline: `3px solid ${CYAN}`, outlineOffset: 2 },
            }}
          >
            {signature ? (
              <>
                <Box component="img" src={signature} alt="" sx={{ maxWidth: "100%", height: 90, objectFit: "contain" }} />
                <Typography sx={{ fontSize: 13, color: "#1f8a5b", fontWeight: 600, fontFamily: FONT }}>✓ {text.signedTapAgain}</Typography>
              </>
            ) : (
              <Typography sx={{ fontSize: 16, fontWeight: 700, color: CYAN, fontFamily: FONT }}>✎ {text.tapToSign}</Typography>
            )}
          </ButtonBase>
        </Stack>

        <FormControlLabel
          control={<Checkbox checked={consent} onChange={(e) => setConsent(e.target.checked)} />}
          label={<Typography sx={{ fontSize: 13.5, fontFamily: FONT }}>{text.consent} <a href="/privacy" target="_blank" rel="noopener noreferrer">{text.privacy}</a></Typography>}
          sx={{ alignItems: "flex-start", m: 0, "& .MuiCheckbox-root": { pt: 0.25 } }}
        />
        <Typography sx={{ fontSize: 12, color: MUTED, fontFamily: FONT }}>{text.memoryNote}</Typography>

        {problems.length > 0 && (
          <Box role="alert" sx={{ bgcolor: "#fbe6e4", color: "#c0362c", borderRadius: "4px", px: 1.5, py: 1.25, fontSize: 14, fontWeight: 600, fontFamily: FONT }}>
            {problems.map((p) => <div key={p}>{p}</div>)}
          </Box>
        )}

        <Button type="submit" variant="contained" disabled={phase === "sending"}
          sx={{ height: 48, borderRadius: "4px", bgcolor: NAVY, fontFamily: FONT, fontWeight: 700, fontSize: 16, textTransform: "none", "&:hover": { bgcolor: "#201d56" } }}>
          {text.submit}
        </Button>
      </Stack>

      {signing && (
        <SignatureDialog
          text={text}
          onCancel={() => setSigning(false)}
          onSave={(url) => { setSignature(url); setSigning(false); setProblems((p) => p.filter((x) => x !== text.needSign)); }}
        />
      )}

      <Dialog open={phase === "sending"} aria-labelledby="tb-sending" slotProps={{ paper: { sx: { borderRadius: "10px", p: 3.5, width: 300, textAlign: "center" } } }}>
        <Stack spacing={1.5} sx={{ alignItems: "center" }} role="status" aria-busy="true">
          <CircularProgress sx={{ color: "#007db0" }} />
          <Typography id="tb-sending" sx={{ fontFamily: DISPLAY, fontSize: 24, fontWeight: 700, color: INK }}>{text.submitting}</Typography>
          <Typography sx={{ fontSize: 14, color: MUTED, fontFamily: FONT }}>{text.keepOpen}</Typography>
        </Stack>
      </Dialog>

      <Dialog open={phase === "failed"} onClose={() => setPhase("idle")} aria-labelledby="tb-failed" slotProps={{ paper: { sx: { borderRadius: "10px", p: 3, width: 320, textAlign: "center" } } }}>
        <Stack spacing={1.25} sx={{ alignItems: "center" }} role="alertdialog">
          <Box component="img" src={errorSticker} alt="" sx={{ width: 150 }} />
          <Typography id="tb-failed" component="h2" sx={{ fontFamily: DISPLAY, fontSize: 26, fontWeight: 700, color: INK }}>{text.failedTitle}</Typography>
          <Typography sx={{ fontSize: 14, color: MUTED, fontFamily: FONT }}>{text.failedBody}</Typography>
          {failDetail && <Typography sx={{ fontSize: 12, color: "#6b7484", fontFamily: FONT }}>{failDetail}</Typography>}
          <Button fullWidth variant="contained" onClick={() => void submit()} sx={{ height: 46, bgcolor: NAVY, fontWeight: 700, textTransform: "none" }}>{text.tryAgain}</Button>
          <Button fullWidth variant="outlined" color="inherit" onClick={() => setPhase("idle")} sx={{ height: 46, textTransform: "none", fontWeight: 600 }}>{text.backToForm}</Button>
        </Stack>
      </Dialog>
    </Frame>
  );
}
