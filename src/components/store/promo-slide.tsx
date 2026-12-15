import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Photo } from "@/components/ui/photo";
import { Overhead } from "./promo/overhead";
import type { Position } from "@/content/promo-profiles";
import { ProfileImage } from "./promo-profile-image";
import s from "@/styles/storefront/promo-gallery.module.css";

export type GalleryData = {
  photos: { key: string; src?: string; alt: string }[];
  ids: string[];
  profile: Position[];
  top: Position[];
};

type Mode = "display" | "thumb" | "zoom";
export function Slide({
  data,
  index,
  mode,
}: {
  data: GalleryData;
  index: number;
  mode: Mode;
}) {
  const { key, alt, src } = data.photos[index]!;
  if (src)
    return (
      <Photo
        src={src}
        alt={alt}
        className={s.scene}
        loading="eager"
        sizes={mode === "thumb" ? "100px" : "(max-width: 760px) 100vw, 50vw"}
      />
    );
  if (key === "profile")
    return (
      <ProfileImage
        detail
        ids={data.ids}
        positions={data.profile}
        alt={alt}
        mode={mode}
      />
    );
  if (key === "top")
    return (
      <Overhead positions={data.top} ids={data.ids} alt={alt} mode={mode} />
    );
  return (
    <img
      className={s.scene}
      draggable={false}
      src={`/assets/img/promo-sets/${key}-${mode === "thumb" ? 206 : 1450}.webp`}
      alt={alt}
      decoding="async"
    />
  );
}

export function Thumbnail({
  data,
  index,
}: {
  data: GalleryData;
  index: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    const images = Array.from(ref.current!.querySelectorAll("img"));
    void Promise.all(images.map((img) => img.decode())).catch(() =>
      setBroken(true),
    );
  }, []);
  return (
    <span ref={ref} className={s.mini} onErrorCapture={() => setBroken(true)}>
      {broken ? index + 1 : <Slide data={data} mode="thumb" index={index} />}
    </span>
  );
}

export function Frame({
  data,
  index,
  mode,
  onReady,
  onError,
  onExit,
  leaving,
  hidden,
}: {
  data: GalleryData;
  index: number;
  mode: Exclude<Mode, "thumb">;
  onReady: () => void;
  onError: () => void;
  onExit: () => void;
  leaving: boolean;
  hidden: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const ready = useEffectEvent(onReady),
    fail = useEffectEvent(onError),
    exit = useEffectEvent(onExit);
  useEffect(() => {
    const frame = ref.current!;
    let cancelled = false;
    const settled = leaving
      ? Promise.allSettled(
          (frame.getAnimations?.() ?? []).map((a) => a.finished),
        )
      : Promise.all(
          Array.from(frame.querySelectorAll("img"), (image) => image.decode()),
        );
    settled.then(
      () => {
        if (cancelled) return;
        if (leaving) exit();
        else ready();
      },
      () => {
        if (!cancelled) fail();
      },
    );
    return () => {
      cancelled = true;
    };
  }, [leaving]);
  return (
    <span
      className={s.frame}
      ref={ref}
      data-frame={index}
      aria-hidden={hidden}
      onErrorCapture={onError}
    >
      <Slide data={data} index={index} mode={mode} />
    </span>
  );
}
