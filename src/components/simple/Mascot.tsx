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

export default function Mascot({
  mood,
  size = 120,
  className,
}: {
  mood: MascotMood;
  size?: number;
  className?: string;
}) {
  return (
    <img
      src={STICKERS[mood]}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={className}
      draggable={false}
      style={{ objectFit: "contain" }}
    />
  );
}
