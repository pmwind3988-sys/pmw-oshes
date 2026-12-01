import { useState } from "react";
import { Button, Menu, MenuItem } from "@mui/material";
import type { SxProps, Theme } from "@mui/material";
import { usePortal } from "../../contexts/PortalContext";
import type { ExportFormat, PortalExportResult } from "../../utils/portalExport";

/**
 * The portal's export button, in one place.
 *
 * Three screens offer this and all three want the same four things: a token, so
 * the file can carry its pictures rather than links into a site the reader may
 * have no account on; a button that says it is working, because a hundred records
 * with signatures is a few seconds of downloads; a count afterwards; and whatever
 * the export could not carry, said out loud instead of left for the reader to
 * notice. Written per screen, that is the same four things drifting three ways.
 *
 * `run` receives the token — blank when one could not be had, which the exports
 * treat as "links, and say so" rather than as a failure.
 */
export default function ExportCsvButton({
  label,
  busyLabel,
  done,
  run,
  formats,
  sx,
}: {
  label: string;
  busyLabel?: string;
  /** The line to show when it worked. Warnings are appended to it. */
  done: (rowCount: number) => string;
  run: (token: string, format: ExportFormat) => Promise<PortalExportResult> | PortalExportResult;
  /** When given more than one, the button opens a menu to pick the file type. */
  formats?: ExportFormat[];
  sx?: SxProps<Theme>;
}) {
  const { spClient, toast } = usePortal();
  const [busy, setBusy] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const choices: ExportFormat[] = formats && formats.length > 0 ? formats : ["csv"];

  const handleClick = async (format: ExportFormat) => {
    setMenuAnchor(null);
    if (busy) return;
    setBusy(true);
    try {
      // A token this export cannot get is not a reason to refuse the file: the
      // rows are all here, and only the pictures need one.
      const token = await spClient.acquireToken().catch(() => "");
      const result = await run(token, format);
      toast([done(result.rowCount), ...result.warnings].join(" "));
    } catch (error) {
      toast(`Export failed: ${error instanceof Error ? error.message : "unknown error"}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        variant="outlined"
        onClick={(event) => (choices.length > 1 ? setMenuAnchor(event.currentTarget) : void handleClick(choices[0]))}
        disabled={busy}
        aria-haspopup={choices.length > 1 ? "menu" : undefined}
        sx={{ minHeight: 40, ...sx }}
      >
        {busy ? busyLabel ?? "Preparing file..." : label}
      </Button>
      {choices.length > 1 && (
        <Menu anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={() => setMenuAnchor(null)}>
          {choices.map((format) => (
            <MenuItem key={format} onClick={() => void handleClick(format)}>
              {format === "xlsx" ? "Excel (.xlsx)" : "CSV (.csv)"}
            </MenuItem>
          ))}
        </Menu>
      )}
    </>
  );
}
