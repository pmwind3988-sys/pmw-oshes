import { useEffect, useMemo, useState } from "react";
import { FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from "@mui/material";
import { PageHeader, Widget, WidgetEmpty } from "../Widget";
import { usePortal } from "../../contexts/PortalContext";
import { ensureColumns } from "../../utils/formBuilderSP";
import { CC_SUBMITTER_COLUMN, parseCcSubmitter } from "../../../api/_utils/ccSubmitter";

const MASTER_FORM_LIST = "Master Form";

/**
 * Per form: when layer 1 signs off, CC the person who submitted on the email
 * that goes to layer 2. Layer 1 and layer 3+ emails are never copied.
 *
 * Stored on the form's own Master Form row (`CcSubmitterLayer2`), which the
 * form builder never writes, so republishing the form keeps it.
 */
export default function CcSubmitterSection() {
  const { catalogue, spClient, toast } = usePortal();
  // Layer 2 has to exist for there to be a layer-2 email.
  const forms = useMemo(
    () => catalogue.filter((entry) => entry.hasWorkflow && entry.workflow.totalLayers >= 2),
    [catalogue],
  );
  const [picked, setPicked] = useState("");
  const form = forms.find((entry) => entry.listTitle === picked) ?? forms[0];

  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Asked for on its own: the column exists only once someone has saved the
    // switch, and naming a missing column fails the whole query (all off).
    spClient
      .queryList(MASTER_FORM_LIST, { select: ["Title", CC_SUBMITTER_COLUMN] })
      .then((items) => {
        if (cancelled) return;
        const next: Record<string, boolean> = {};
        for (const item of items) {
          const title = String(item.Title || "");
          if (title) next[title] = parseCcSubmitter(item[CC_SUBMITTER_COLUMN]);
        }
        setSaved(next);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [spClient]);

  const on = form ? Boolean(saved[form.listTitle]) : false;

  const toggle = async (value: boolean) => {
    if (!form) return;
    setBusy(true);
    try {
      const token = await spClient.acquireToken();
      // Created the first time anyone saves the switch; the builder never writes it.
      await ensureColumns(token, MASTER_FORM_LIST, [{ n: CC_SUBMITTER_COLUMN, k: 8 }]);
      await spClient.upsertListItem(
        MASTER_FORM_LIST,
        `Title eq '${form.listTitle.replace(/'/g, "''")}'`,
        { Title: form.listTitle, [CC_SUBMITTER_COLUMN]: value },
      );
      setSaved((prev) => ({ ...prev, [form.listTitle]: value }));
      toast(value
        ? `${form.name}: the submitter will be CC'd on the layer 2 email.`
        : `${form.name}: the submitter will no longer be CC'd.`);
    } catch {
      toast("Could not save. Check you are an OSHES admin and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="CC submitter"
        subtitle="When layer 1 signs off, also send the layer 2 email to the person who submitted the form, so they can see it has moved on. Layer 1 and layer 3 emails are not copied."
      />

      {!form ? (
        <Widget bare>
          <WidgetEmpty>No forms with two or more approval layers yet.</WidgetEmpty>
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

          <FormControlLabel
            control={
              <Switch
                checked={on}
                disabled={busy || !loaded}
                onChange={(event) => void toggle(event.target.checked)}
              />
            }
            label={<Typography sx={{ fontWeight: 700 }}>CC the submitter on the layer 2 email</Typography>}
          />

          <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: "text.secondary" }}>
            Uses the email the submitter signed in with. People who used a public link without signing in are not copied.
          </Typography>
        </Stack>
      )}
    </>
  );
}
