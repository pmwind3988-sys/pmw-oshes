import hello from "../../assets/stickers/hello.svg";
import loading from "../../assets/stickers/loading.svg";
import success from "../../assets/stickers/success.svg";
import error from "../../assets/stickers/error.svg";
import expired from "../../assets/stickers/expired.svg";
import locked from "../../assets/stickers/locked.svg";
import switchArt from "../../assets/stickers/switch.svg";
import notfound from "../../assets/stickers/notfound.svg";
import closed from "../../assets/stickers/closed.svg";
import empty from "../../assets/stickers/empty.svg";
import deleteArt from "../../assets/stickers/delete.svg";
import ExpiredAnimation from "./ExpiredAnimation";
import LockedAnimation from "./LockedAnimation";

export type MascotMood =
  | "hello"
  | "loading"
  | "success"
  | "error"
  | "expired"
  | "locked"
  | "switch"
  | "notfound"
  | "closed"
  | "empty"
  | "delete";

/*
 * Corporate Memphis stickers from unDraw (https://undraw.co, free for
 * commercial use, no credit needed), recoloured to the OSHES blue #1F5FD0.
 * To swap one, replace its file in src/assets/stickers and keep the colour.
 */
const STICKERS: Record<MascotMood, string> = {
  hello,
  loading,
  success,
  error,
  expired,
  locked,
  switch: switchArt,
  notfound,
  closed,
  empty,
  delete: deleteArt,
};

/** Every sticker on the site shows at this one large size. */
export const STICKER_SIZE = 220;

export default function Mascot({ mood, className }: { mood: MascotMood; className?: string }) {
  // Moving stickers: an expired link is a dead end, and the ringing
  // clock says "time ran out" before a word is read.
  if (mood === "expired") return <ExpiredAnimation size={STICKER_SIZE} className={className} />;
  // Construction workers tip their hard hats on the sign-in and no-access screens.
  if (mood === "locked") return <LockedAnimation size={STICKER_SIZE} className={className} />;
  return (
    <img
      src={STICKERS[mood]}
      alt=""
      aria-hidden="true"
      width={STICKER_SIZE}
      height={STICKER_SIZE}
      className={className}
      draggable={false}
      // The site-wide image hairline (index.css) would draw a box round the art.
      style={{ objectFit: "contain", height: STICKER_SIZE, outline: "none", border: 0 }}
    />
  );
}
