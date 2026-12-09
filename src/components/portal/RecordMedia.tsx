import { useEffect, useState } from "react";
import { Box, Link, Typography } from "@mui/material";
import { FileText, ImageIcon } from "../ui/Icons";
import { usePortal } from "../../contexts/PortalContext";
import { radius } from "../../theme/surfaces";
import { TINTS } from "../../theme/simple";
import { absoluteAttachmentUrl } from "../../utils/fileAttachments";
import { imageSourceToDataUrl } from "../../utils/sharepointImageData";
import { collectImageSources, parseMaybeJson } from "../../utils/pdfImageSources";

/** Pictures get a thumbnail; anything else gets the file icon. */
export const PICTURE_FILE = /\.(png|jpe?g|gif|webp|heic|bmp)(\?|$)/i;

/** One page-wide cache, so a picture shown twice (answer + files list) is fetched once. */
const pictureCache = new Map<string, string>();

/**
 * A SharePoint picture, fetched with the reader's own sign-in (a bare <img>
 * cannot send it), shown as a data URL. Empty while loading or if unreachable.
 */
function usePicture(source: string): { src: string; failed: boolean } {
  const { spClient } = usePortal();
  const [state, setState] = useState({ source: "", src: "", failed: false });
  useEffect(() => {
    let alive = true;
    if (!source) return;
    void (async () => {
      try {
        if (!source.startsWith("data:") && !spClient) throw new Error("not signed in");
        const token = source.startsWith("data:") || !spClient ? "" : await spClient.acquireToken();
        const src = await imageSourceToDataUrl(token, source, pictureCache);
        if (alive) setState({ source, src, failed: !src });
      } catch {
        if (alive) setState({ source, src: "", failed: true });
      }
    })();
    return () => {
      alive = false;
    };
  }, [source, spClient]);
  return state.source === source ? state : { src: "", failed: false };
}

/** Opening a data URL in a new tab is blocked by browsers, so hand it over as a blob. */
function openPicture(src: string, fallbackUrl: string) {
  if (!src.startsWith("data:")) {
    window.open(fallbackUrl, "_blank", "noopener,noreferrer");
    return;
  }
  void fetch(src)
    .then((response) => response.blob())
    .then((blob) => window.open(URL.createObjectURL(blob), "_blank", "noopener,noreferrer"))
    .catch(() => window.open(fallbackUrl, "_blank", "noopener,noreferrer"));
}

const TILE_SX = {
  flex: "none",
  borderRadius: radius.xs,
  border: 1,
  borderColor: "divider",
  overflow: "hidden",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  bgcolor: TINTS.grey,
  color: "text.primary",
} as const;

/** A clickable thumbnail of one attached file. Pictures show themselves; other files show an icon. */
export function FileThumb({ url, name, size = 48 }: { url: string; name: string; size?: number }) {
  const picture = PICTURE_FILE.test(url) || PICTURE_FILE.test(name);
  const { src, failed } = usePicture(picture ? url : "");
  const href = absoluteAttachmentUrl(url);
  return (
    <Box
      component="a"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={`Open ${name}`}
      aria-label={`Open ${name}`}
      onClick={(event: React.MouseEvent) => {
        if (!src) return;
        event.preventDefault();
        openPicture(src, href);
      }}
      sx={{ ...TILE_SX, width: size, height: size, cursor: "pointer", "&:hover": { borderColor: "primary.main" } }}
    >
      {src ? (
        <Box component="img" src={src} alt={name} sx={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      ) : picture && !failed ? (
        <ImageIcon size={16} />
      ) : (
        <FileText size={16} />
      )}
    </Box>
  );
}

function fileName(url: string): string {
  const tail = url.split(/[?#]/)[0].split("/").pop() || url;
  try {
    return decodeURIComponent(tail);
  } catch {
    return tail;
  }
}

/** Every URL a file answer holds: one URL, a JSON array of them, or file objects. */
function fileUrls(value: unknown): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.flatMap(fileUrls);
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    const parsed = parseMaybeJson(trimmed);
    if (parsed !== null && typeof parsed !== "string") return fileUrls(parsed);
    return trimmed.split(/\s*[\n;]\s*/).filter((part) => /^(https?:|\/|data:)/i.test(part));
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["content", "url", "Url", "serverRelativeUrl", "ServerRelativeUrl"]) {
      if (typeof record[key] === "string") return [record[key] as string];
    }
  }
  return [];
}

/** A file question's answer: a row of clickable thumbnails. Null when there is nothing to show. */
export function FileAnswer({ value }: { value: unknown }) {
  const urls = fileUrls(value);
  if (urls.length === 0) return null;
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 0.75 }}>
      {urls.map((url, index) => (
        <FileThumb key={`${index}-${url}`} url={url} name={fileName(url)} size={88} />
      ))}
    </Box>
  );
}

/** A signature answer: the ink itself, clickable to open full size. Null when nothing was signed. */
export function SignatureAnswer({ value }: { value: unknown }) {
  const source = collectImageSources(value)[0] ?? "";
  const { src, failed } = usePicture(source);
  if (!source) return null;
  if (failed) {
    return (
      <Link href={absoluteAttachmentUrl(source)} target="_blank" rel="noopener noreferrer" underline="hover" sx={{ fontSize: 14, fontWeight: 700 }}>
        Open signature
      </Link>
    );
  }
  if (!src) return <Typography sx={{ fontSize: 13, color: "text.secondary", mt: 0.5 }}>Loading signature…</Typography>;
  return (
    <Box
      component="button"
      type="button"
      onClick={() => openPicture(src, absoluteAttachmentUrl(source))}
      aria-label="Open signature"
      sx={{ mt: 0.5, p: 0.5, border: 1, borderColor: "divider", borderRadius: radius.xs, bgcolor: "#fff", cursor: "pointer", display: "block", "&:hover": { borderColor: "primary.main" } }}
    >
      <Box component="img" src={src} alt="Signature" sx={{ height: 72, maxWidth: 240, objectFit: "contain", display: "block" }} />
    </Box>
  );
}
