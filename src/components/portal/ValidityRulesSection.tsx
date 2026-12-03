import { useMemo, useState } from "react";
import { Button, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { PageHeader, Widget, WidgetEmpty } from "../Widget";
import { usePortal } from "../../contexts/PortalContext";
import { ensureColumns } from "../../utils/formBuilderSP";
import { radius } from "../../theme/surfaces";
import {
  parseValidityRule,
  serializeValidityRule,
  VALIDITY_RULE_COLUMN,
  type ValidityRule,
} from "../../../api/_utils/permitValidity";
import type { SurveyJson } from "../../types";

const MASTER_FORM_LIST = "Master Form";
const controlSx = { minHeight: 40, borderRadius: radius.xs, fontWeight: 800, textTransform: "none" } as const;

interface Question {
  name: string;
  title: string;
}

/** Every answerable question in a form, panels included, in the order the form asks them. */
export function formQuestions(json: SurveyJson | null | undefined): Question[] {
  const out: Question[] = [];
  const walk = (elements: unknown) => {
    if (!Array.isArray(elements)) return;
    for (const element of elements) {
      if (!element || typeof element !== "object") continue;
      const record = element as Record<string, unknown>;
      if (Array.isArray(record.elements)) walk(record.elements);
      if (Array.isArray(record.templateElements)) continue;
      const type = String(record.type ?? "");
      const name = typeof record.name === "string" ? record.name : "";
      if (!name || type === "panel" || type === "html" || type === "image") continue;
      const title = typeof record.title === "string" && record.title.trim() ? record.title.trim() : name;
      out.push({ name, title });
    }
  };
  for (const page of (json as { pages?: { elements?: unknown }[] } | null)?.pages ?? []) walk(page.elements);
  return out;
}

/**
 * Permit validity: when a submission to a form stops being valid. Start
 * question + its "No of Days" question + buffer days. A submission still
 * waiting on a layer after that is Expired: nobody can sign it, its review
 * links stop working, and the portal shows it as Expired.
 *
 * Stored on the form's own Master Form row (`ValidityRule`), which the form
 * builder never writes, so republishing the form keeps it.
 */
export default function ValidityRulesSection() {
  const { catalogue, surveyJsonByForm, spClient, toast, updateCatalogue } = usePortal();
  const forms = useMemo(() => catalogue.filter((entry) => entry.hasWorkflow), [catalogue]);
  const [picked, setPicked] = useState("");
  const form = forms.find((entry) => entry.listTitle === picked) ?? forms[0];
  const questions = useMemo(() => formQuestions(form ? surveyJsonByForm[form.listTitle] : null), [form, surveyJsonByForm]);

  const saved = form?.validityRule ?? null;
  const [draft, setDraft] = useState<Record<string, ValidityRule>>({});
  const current: ValidityRule = (form && draft[form.listTitle]) ?? saved ?? { startField: "", daysField: "", bufferDays: 0 };
  const [busy, setBusy] = useState(false);

  const update = (patch: Partial<ValidityRule>) => {
    if (!form) return;
    setDraft((prev) => ({ ...prev, [form.listTitle]: { ...current, ...patch } }));
  };

  const save = async (rule: ValidityRule | null) => {
    if (!form) return;
    setBusy(true);
    try {
      const token = await spClient.acquireToken();
      // Created the first time anyone saves a rule; the builder never writes it.
      await ensureColumns(token, MASTER_FORM_LIST, [{ n: VALIDITY_RULE_COLUMN, k: 3, ml: true }]);
      await spClient.upsertListItem(
        MASTER_FORM_LIST,
        `Title eq '${form.listTitle.replace(/'/g, "''")}'`,
        { Title: form.listTitle, [VALIDITY_RULE_COLUMN]: serializeValidityRule(rule) },
      );
      setDraft((prev) => {
        const next = { ...prev };
        delete next[form.listTitle];
        return next;
      });
      // Applied in place, so every record re-reads its expiry at once and the
      // admin stays on this page. A full refresh reloads the portal onto Home.
      updateCatalogue(form.listTitle, { validityRule: rule ? parseValidityRule(rule) : null });
      toast(rule ? `Validity saved for ${form.name}.` : `Validity removed from ${form.name}.`);
    } catch {
      toast("Could not save the validity rule. Check you are an OSHES admin and try again.");
    } finally {
      setBusy(false);
    }
  };

  const titleOf = (name: string | undefined) => questions.find((q) => q.name === name)?.title ?? name ?? "";
  const bufferDays = current.bufferDays ?? 0;

  return (
    <>
      <PageHeader
        title="Permit validity"
        subtitle="When a submission stops being valid. If a layer is still unsigned after that, the submission is marked Expired and can no longer be signed."
      />

      {!form ? (
        <Widget bare>
          <WidgetEmpty>No forms with an approval step yet.</WidgetEmpty>
        </Widget>
      ) : (
        <Stack spacing={2} sx={{ maxWidth: 520 }}>
          <TextField select label="Form" value={form.listTitle} onChange={(event) => setPicked(event.target.value)} fullWidth>
            {forms.map((entry) => (
              <MenuItem key={entry.listTitle} value={entry.listTitle}>
                {entry.name}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            label="Valid from (date question)"
            value={current.startField}
            onChange={(event) => update({ startField: event.target.value })}
            fullWidth
            helperText="For a permit, Estimated Date Time of Arrival."
          >
            <MenuItem value="">
              <em>No expiry</em>
            </MenuItem>
            {questions.map((q) => (
              <MenuItem key={q.name} value={q.name}>
                {q.title}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            label="For how many days (number question)"
            value={current.daysField ?? ""}
            onChange={(event) => update({ daysField: event.target.value })}
            fullWidth
            disabled={!current.startField}
            helperText="For a permit, No of Days. Leave blank to count from the start date only."
          >
            <MenuItem value="">
              <em>None</em>
            </MenuItem>
            {questions.map((q) => (
              <MenuItem key={q.name} value={q.name}>
                {q.title}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            type="number"
            label="Buffer days"
            value={bufferDays}
            onChange={(event) => update({ bufferDays: Math.max(0, Math.trunc(Number(event.target.value) || 0)) })}
            slotProps={{ htmlInput: { min: 0, step: 1 } }}
            disabled={!current.startField}
            helperText="Extra days allowed after the permit ends before it expires."
          />

          {current.startField && (
            <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: "text.secondary" }}>
              Expires at: {titleOf(current.startField)}
              {current.daysField ? ` + ${titleOf(current.daysField)} days` : ""}
              {bufferDays ? ` + ${bufferDays} buffer day${bufferDays === 1 ? "" : "s"}` : ""}.
            </Typography>
          )}

          <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", rowGap: 1 }}>
            <Button
              variant="contained"
              disabled={busy || !current.startField}
              onClick={() => void save(current)}
              sx={controlSx}
            >
              {busy ? "Saving…" : "Save"}
            </Button>
            {saved && (
              <Button variant="outlined" disabled={busy} onClick={() => void save(null)} sx={{ ...controlSx, fontWeight: 700 }}>
                Remove expiry
              </Button>
            )}
          </Stack>
        </Stack>
      )}
    </>
  );
}
