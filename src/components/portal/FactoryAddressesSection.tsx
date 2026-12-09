import { useEffect, useMemo, useState } from "react";
import { Box, Button, MenuItem, Stack, TextField, Typography } from "@mui/material";
import { PageHeader, Widget, WidgetEmpty } from "../Widget";
import { usePortal } from "../../contexts/PortalContext";
import { ensureColumns, ensureListSchema, SP_FIELD_KIND } from "../../utils/formBuilderSP";
import { COMPANY } from "../../config/company";
import { OSHES_APP } from "../../config/oshes";
import { radius } from "../../theme/surfaces";
import { isPermitToWorkForm } from "../../native/rememberedAnswers";
import {
  choiceQuestions,
  entriesFromItems,
  factoryKey,
  FACTORY_ADDRESS_COLUMN,
  FACTORY_ADDRESS_LIST,
  FACTORY_FIELD_COLUMN,
  MASTER_FORM_LIST,
  restrictFactoryAddressList,
  type FactoryAddressEntry,
} from "../../utils/factoryAddresses";

const controlSx = { minHeight: 40, borderRadius: radius.xs, fontWeight: 800, textTransform: "none" } as const;
const escapeOData = (value: string) => value.replace(/'/g, "''");

/**
 * Factory addresses: the address printed at the top of a form's PDF follows
 * the location picked on it. The admin picks the form, then which of its
 * questions is the location (on the Permit To Work: Location → F1, F2, F3…),
 * then gives each location its address.
 */
export default function FactoryAddressesSection() {
  const { access, catalogue, spClient, surveyJsonByForm, toast } = usePortal();

  // Forms that have at least one question with fixed choices; the PTW first.
  const forms = useMemo(() => {
    const usable = catalogue.filter((entry) => choiceQuestions(surveyJsonByForm[entry.listTitle]).length > 0);
    return [...usable].sort((a, b) =>
      Number(isPermitToWorkForm(b.name, b.listTitle)) - Number(isPermitToWorkForm(a.name, a.listTitle)));
  }, [catalogue, surveyJsonByForm]);
  const [picked, setPicked] = useState("");
  const form = forms.find((entry) => entry.listTitle === picked) ?? forms[0];
  const questions = useMemo(() => choiceQuestions(form ? surveyJsonByForm[form.listTitle] : null), [form, surveyJsonByForm]);

  const [savedFields, setSavedFields] = useState<Record<string, string>>({});
  const [fieldDraft, setFieldDraft] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState<FactoryAddressEntry[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let cancelled = false;
    // Each read on its own: a list or column that nobody has saved to yet does
    // not exist, and that simply means nothing is set.
    const fields = spClient
      .queryList(MASTER_FORM_LIST, { select: ["Title", FACTORY_FIELD_COLUMN] })
      .then((items) => {
        if (cancelled) return;
        const next: Record<string, string> = {};
        for (const item of items) {
          const title = String(item.Title || "");
          const field = item[FACTORY_FIELD_COLUMN];
          if (title && typeof field === "string" && field.trim()) next[title] = field.trim();
        }
        setSavedFields(next);
      })
      .catch(() => undefined);
    const addresses = spClient
      .queryList(FACTORY_ADDRESS_LIST, { select: ["Title", FACTORY_ADDRESS_COLUMN], top: 500 })
      .then((items) => {
        if (!cancelled) setSaved(entriesFromItems(items));
      })
      .catch(() => undefined);
    void Promise.all([fields, addresses]).finally(() => {
      if (!cancelled) setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [spClient]);

  const savedField = form ? savedFields[form.listTitle] ?? "" : "";
  // Until one is saved, suggest the question that reads like a location.
  const suggested = questions.find((q) => /location|lokasi|factory|kilang|site/i.test(`${q.name} ${q.title}`))?.name ?? "";
  const fieldValue = form ? fieldDraft[form.listTitle] ?? (savedField || suggested) : "";
  const question = questions.find((q) => q.name === fieldValue);
  const fieldChanged = fieldValue !== savedField;

  const addressOf = (name: string) => saved.find((entry) => factoryKey(entry.name) === factoryKey(name))?.address ?? "";
  // Saved addresses for names this question does not offer, so they can still be cleared.
  const others = saved.filter((entry) => !question?.choices.some((choice) => factoryKey(choice) === factoryKey(entry.name)));

  const saveField = async (field: string) => {
    if (!form) return;
    setBusy("field");
    try {
      const token = await spClient.acquireToken();
      // Created the first time anyone saves it; the builder never writes it.
      await ensureColumns(token, MASTER_FORM_LIST, [{ n: FACTORY_FIELD_COLUMN, k: SP_FIELD_KIND.text }]);
      await spClient.upsertListItem(
        MASTER_FORM_LIST,
        `Title eq '${escapeOData(form.listTitle)}'`,
        { Title: form.listTitle, [FACTORY_FIELD_COLUMN]: field },
      );
      setSavedFields((prev) => ({ ...prev, [form.listTitle]: field }));
      setFieldDraft((prev) => {
        const next = { ...prev };
        delete next[form.listTitle];
        return next;
      });
      const title = questions.find((q) => q.name === field)?.title ?? field;
      toast(field
        ? `${form.name}: the PDF address now follows the "${title}" answer.`
        : `${form.name}: no location question; the PDF uses the default address.`);
    } catch {
      toast("Could not save. Check you are an OSHES admin and try again.");
    } finally {
      setBusy("");
    }
  };

  const saveAddress = async (name: string, address: string) => {
    const key = factoryKey(name);
    setBusy(key);
    try {
      const token = await spClient.acquireToken();
      // Created the first time anyone saves an address.
      await ensureListSchema(token, {
        title: FACTORY_ADDRESS_LIST,
        description: "Letterhead address per location (F1, F2…), printed on the form PDFs",
        columns: [{ n: FACTORY_ADDRESS_COLUMN, k: SP_FIELD_KIND.note, ml: true }],
      });
      // Admins edit, everyone else only reads. Changing a list's permissions
      // needs Full Control, which the app's sign-in does not carry, so this is
      // best effort: the page itself is admin-only either way, and a site owner
      // can lock the list in SharePoint once by hand.
      try {
        await restrictFactoryAddressList(token, OSHES_APP.adminGroup);
      } catch (error) {
        console.warn("Factory Addresses list left with the site's permissions:", error);
      }
      const filter = `Title eq '${escapeOData(name)}'`;
      if (address.trim()) {
        await spClient.upsertListItem(FACTORY_ADDRESS_LIST, filter, { Title: name, [FACTORY_ADDRESS_COLUMN]: address.trim() });
        setSaved((prev) => [...prev.filter((entry) => factoryKey(entry.name) !== key), { name, address: address.trim() }]);
        toast(`Address saved for ${name}. New PDFs will print it.`);
      } else {
        await spClient.deleteListItemsWhere(FACTORY_ADDRESS_LIST, filter);
        setSaved((prev) => prev.filter((entry) => factoryKey(entry.name) !== key));
        toast(`${name} now uses the default address.`);
      }
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    } catch {
      toast("Could not save. Check you are an OSHES admin and try again.");
    } finally {
      setBusy("");
    }
  };

  if (!access.isAdmin) {
    return (
      <Widget bare>
        <WidgetEmpty>Only OSHES admins can manage factory addresses.</WidgetEmpty>
      </Widget>
    );
  }

  const addressCard = (name: string, caption: string) => {
    const key = factoryKey(name);
    const savedAddress = addressOf(name);
    const value = drafts[key] ?? savedAddress;
    const changed = value.trim() !== savedAddress.trim();
    return (
      <Box
        key={key}
        sx={{ border: "1.5px solid", borderColor: "divider", borderRadius: radius.sm, p: 2, bgcolor: "background.paper" }}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "baseline", mb: 1.5, flexWrap: "wrap" }}>
          <Typography component="h3" sx={{ fontSize: 18, fontWeight: 800 }}>{name}</Typography>
          <Typography sx={{ fontSize: 13, fontWeight: 600, color: "text.secondary" }}>{caption}</Typography>
        </Stack>
        <TextField
          label={`Address printed for ${name}`}
          value={value}
          onChange={(event) => setDrafts((prev) => ({ ...prev, [key]: event.target.value }))}
          placeholder="Leave blank to use the default address"
          multiline
          minRows={3}
          fullWidth
          disabled={!loaded}
          helperText={savedAddress ? "Each line prints as its own line." : "Not set: PDFs for this location use the default address."}
        />
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
          <Button
            variant="contained"
            disabled={!changed || busy === key}
            onClick={() => void saveAddress(name, value)}
            sx={controlSx}
          >
            {busy === key ? "Saving…" : "Save"}
          </Button>
          {savedAddress && (
            <Button
              variant="outlined"
              disabled={busy === key}
              onClick={() => void saveAddress(name, "")}
              sx={{ ...controlSx, fontWeight: 700 }}
            >
              Use default
            </Button>
          )}
        </Stack>
      </Box>
    );
  };

  return (
    <>
      <PageHeader
        title="Factory addresses"
        subtitle="The address at the top of a form's PDF follows the location picked on the form. Choose the form and its location question, then give each location its address."
      />

      {!form ? (
        <Widget bare>
          <WidgetEmpty>No forms with a list of choices (such as Location) yet.</WidgetEmpty>
        </Widget>
      ) : (
        <Stack spacing={2.5} sx={{ maxWidth: 600 }}>
          <TextField select label="Form" value={form.listTitle} onChange={(event) => setPicked(event.target.value)} fullWidth>
            {forms.map((entry) => (
              <MenuItem key={entry.listTitle} value={entry.listTitle}>
                {entry.name}
              </MenuItem>
            ))}
          </TextField>

          <Stack spacing={1}>
            <TextField
              select
              label="Location question"
              value={fieldValue}
              onChange={(event) => setFieldDraft((prev) => ({ ...prev, [form.listTitle]: event.target.value }))}
              fullWidth
              disabled={!loaded}
              helperText={
                fieldChanged
                  ? "Not saved yet: PDFs still use the default address for this form until you save."
                  : savedField
                    ? "The answer to this question picks the address printed on the PDF."
                    : "No location question: PDFs for this form use the default address."
              }
            >
              <MenuItem value="">
                <em>None (always the default address)</em>
              </MenuItem>
              {questions.map((q) => (
                <MenuItem key={q.name} value={q.name}>
                  {q.title} ({q.choices.slice(0, 4).join(", ")}{q.choices.length > 4 ? "…" : ""})
                </MenuItem>
              ))}
            </TextField>
            {fieldChanged && (
              <Box>
                <Button variant="contained" disabled={busy === "field"} onClick={() => void saveField(fieldValue)} sx={controlSx}>
                  {busy === "field" ? "Saving…" : "Save location question"}
                </Button>
              </Box>
            )}
          </Stack>

          <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: "text.secondary" }}>
            Default address: {COMPANY.addressLines.join(" ")}
          </Typography>

          {question && question.choices.map((choice) => addressCard(choice, `${form.name} · ${question.title}`))}

          {loaded && others.length > 0 && (
            <Stack spacing={1.5}>
              <Typography component="h3" sx={{ fontSize: 14, fontWeight: 800, color: "text.secondary", pt: 1 }}>
                Other saved addresses (not a choice on this question)
              </Typography>
              {others.map((entry) => addressCard(entry.name, "Used by any form whose location answer is this name"))}
            </Stack>
          )}
        </Stack>
      )}
    </>
  );
}
