import { useEffect, useMemo, useState } from "react";
import { Button, Stack, TextField, Typography } from "@mui/material";
import { PageHeader, Widget, WidgetEmpty } from "../Widget";
import { usePortal } from "../../contexts/PortalContext";
import { ensureListSchema, SP_FIELD_KIND } from "../../utils/formBuilderSP";
import { getManagedCompanyQuestion } from "../../utils/companySelection";
import { COMPANY } from "../../config/company";
import { OSHES_APP } from "../../config/oshes";
import { radius } from "../../theme/surfaces";
import {
  entriesFromItems,
  factoryKey,
  FACTORY_ADDRESS_COLUMN,
  FACTORY_ADDRESS_LIST,
  restrictFactoryAddressList,
  type FactoryAddressEntry,
} from "../../utils/factoryAddresses";

const controlSx = { minHeight: 40, borderRadius: radius.xs, fontWeight: 800, textTransform: "none" } as const;

/** The Company choices offered on every form, so admins see the names the PDFs will look up. */
function companyChoices(surveyJsonByForm: Record<string, unknown>): string[] {
  const names = new Set<string>();
  for (const json of Object.values(surveyJsonByForm)) {
    const question = json ? getManagedCompanyQuestion(json) : null;
    const choices = Array.isArray(question?.choices) ? question.choices : [];
    for (const choice of choices) {
      const text = typeof choice === "string"
        ? choice
        : choice && typeof choice === "object"
          ? String((choice as Record<string, unknown>).text ?? (choice as Record<string, unknown>).value ?? "")
          : "";
      if (text.trim()) names.add(text.trim());
    }
  }
  return [...names];
}

const escapeOData = (value: string) => value.replace(/'/g, "''");

/**
 * Factory addresses: the address printed on a PDF's letterhead, per factory.
 * A submission picks its factory with the form's Company choice; the PDF then
 * prints that factory's address. Factories with no address keep the default.
 */
export default function FactoryAddressesSection() {
  const { access, spClient, surveyJsonByForm, toast } = usePortal();
  const [saved, setSaved] = useState<FactoryAddressEntry[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<string[]>([]);
  const [newName, setNewName] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let cancelled = false;
    // The list exists only once someone has saved an address; until then, nothing is saved.
    spClient
      .queryList(FACTORY_ADDRESS_LIST, { select: ["Title", FACTORY_ADDRESS_COLUMN], top: 500 })
      .then((items) => {
        if (!cancelled) setSaved(entriesFromItems(items));
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [spClient]);

  // Every name worth showing: saved ones, the Company choices on the forms, and any just added.
  const rows = useMemo(() => {
    const byKey = new Map<string, string>();
    for (const entry of saved) byKey.set(factoryKey(entry.name), entry.name);
    for (const name of [...companyChoices(surveyJsonByForm), ...extra]) {
      if (!byKey.has(factoryKey(name))) byKey.set(factoryKey(name), name);
    }
    return [...byKey.entries()].map(([key, name]) => ({
      key,
      name,
      savedAddress: saved.find((entry) => factoryKey(entry.name) === key)?.address ?? "",
    }));
  }, [saved, surveyJsonByForm, extra]);

  const save = async (name: string, address: string) => {
    const key = factoryKey(name);
    setBusy(key);
    try {
      const token = await spClient.acquireToken();
      // Created the first time anyone saves an address.
      await ensureListSchema(token, {
        title: FACTORY_ADDRESS_LIST,
        description: "Letterhead address per factory, matched to a form's Company answer",
        columns: [{ n: FACTORY_ADDRESS_COLUMN, k: SP_FIELD_KIND.note, ml: true }],
      });
      // Admins edit, everyone else only reads. Never save into a list anyone could edit.
      try {
        await restrictFactoryAddressList(token, OSHES_APP.adminGroup);
      } catch {
        toast("Could not limit the address list to admins, so nothing was saved. Ask a site owner to check the OSHES admin group.");
        return;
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

  const addFactory = () => {
    const name = newName.trim().replace(/\s+/g, " ");
    if (!name) return;
    if (!rows.some((row) => row.key === factoryKey(name))) setExtra((prev) => [...prev, name]);
    setNewName("");
  };

  if (!access.isAdmin) {
    return (
      <Widget bare>
        <WidgetEmpty>Only OSHES admins can manage factory addresses.</WidgetEmpty>
      </Widget>
    );
  }

  return (
    <>
      <PageHeader
        title="Factory addresses"
        subtitle="The address printed at the top of a PDF, per factory. A form's Company answer picks the factory; factories with no address here use the default address."
      />

      <Stack spacing={2.5} sx={{ maxWidth: 560 }}>
        <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: "text.secondary" }}>
          Default address: {COMPANY.addressLines.join(" ")}
        </Typography>

        {loaded && rows.length === 0 && (
          <Widget bare>
            <WidgetEmpty>No factories yet. Add one below, using the same name as the form's Company choice.</WidgetEmpty>
          </Widget>
        )}

        {rows.map((row) => {
          const value = drafts[row.key] ?? row.savedAddress;
          const changed = value.trim() !== row.savedAddress.trim();
          return (
            <Stack key={row.key} spacing={1}>
              <TextField
                label={row.name}
                value={value}
                onChange={(event) => setDrafts((prev) => ({ ...prev, [row.key]: event.target.value }))}
                placeholder="Leave blank to use the default address"
                multiline
                minRows={3}
                fullWidth
                disabled={!loaded}
                helperText={row.savedAddress ? "Each line prints as its own line." : "Not set — uses the default address."}
              />
              <Stack direction="row" spacing={1}>
                <Button
                  variant="contained"
                  disabled={!changed || busy === row.key}
                  onClick={() => void save(row.name, value)}
                  sx={controlSx}
                >
                  {busy === row.key ? "Saving…" : "Save"}
                </Button>
                {row.savedAddress && (
                  <Button
                    variant="outlined"
                    disabled={busy === row.key}
                    onClick={() => void save(row.name, "")}
                    sx={{ ...controlSx, fontWeight: 700 }}
                  >
                    Use default
                  </Button>
                )}
              </Stack>
            </Stack>
          );
        })}

        <Stack direction="row" spacing={1} sx={{ alignItems: "flex-start" }}>
          <TextField
            label="Add a factory"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") addFactory();
            }}
            helperText="Type it exactly as the form's Company choice reads."
            fullWidth
          />
          <Button variant="outlined" onClick={addFactory} disabled={!newName.trim()} sx={{ ...controlSx, fontWeight: 700 }}>
            Add
          </Button>
        </Stack>
      </Stack>
    </>
  );
}
