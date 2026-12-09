import { Alert, Snackbar } from "@mui/material";
import { usePortal } from "../contexts/PortalContext";
import PortalShell from "../components/portal/PortalShell";
import RecordPage from "../components/portal/RecordPage";
import HomeScreen from "./portal/HomeScreen";
import ManageScreen from "./portal/ManageScreen";
import RecordsScreen from "./portal/RecordsScreen";
import AuditScreen from "./portal/AuditScreen";
import SmokingLogScreen from "./portal/SmokingLogScreen";
import ToolboxScreen from "./portal/ToolboxScreen";
import SettingsScreen from "./portal/SettingsScreen";
import LazyRoute from "../components/LazyRoute";

/** Loaded on first open: only admins and auditors ever reach it. */
const loadGuardhouseRecords = () => import("./portal/GuardhouseRecordsScreen");

function ScreenBody() {
  const { screen, focusForm, focusStatus, focusSubsScope, focusFiled, searchSeedAt } = usePortal();
  switch (screen) {
    case "record":
      return <RecordPage />;
    case "audit":
      return <AuditScreen />;
    case "smoking":
      return <SmokingLogScreen />;
    case "toolbox":
      return <ToolboxScreen />;
    case "guardhouse":
      return <LazyRoute load={loadGuardhouseRecords} />;
    case "settings":
      return <SettingsScreen />;
    case "manage":
      return <ManageScreen />;
    // Submissions. Keyed on the scope it was opened with, so arriving from a
    // pressed statistic, the shell's search box or a Home card remounts it with
    // those filters seeded. Without the key React reuses the mounted instance
    // and keeps the filter state from wherever you were last.
    case "subs":
      return <RecordsScreen key={`${focusSubsScope}-${focusForm}-${focusStatus}-${focusFiled}-${searchSeedAt}`} />;
    case "home":
    default:
      return <HomeScreen />;
  }
}

/**
 * The portal: sidebar, the current screen (a record opens as one of them), and a
 * single toast slot shared by every action.
 */
export default function PortalPage({ toastMessage, onCloseToast }: { toastMessage: string; onCloseToast: () => void }) {
  return (
    <>
      <PortalShell>
        <ScreenBody />
      </PortalShell>
      <Snackbar
        open={Boolean(toastMessage)}
        autoHideDuration={3400}
        onClose={onCloseToast}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        sx={{ maxWidth: 560 }}
      >
        <Alert severity="info" onClose={onCloseToast} sx={{ width: "100%" }}>
          {toastMessage}
        </Alert>
      </Snackbar>
    </>
  );
}
