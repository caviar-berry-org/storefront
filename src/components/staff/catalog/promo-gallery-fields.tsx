"use client";

import { useId, useRef, useState } from "react";
import { promoServingPhotos } from "@/content/promo-profiles";
import { promoGalleryLimit, type PromoSetData } from "@/domain/promo-sets";
import { promoStaffCopy as copy } from "@/i18n/promo-staff-uk";
import { StaffSelect } from "../staff-select";
import { StaffFieldError } from "../staff-feedback";
import { CatalogGroup } from "./catalog-group";
import { CatalogImageField } from "./catalog-image-field";
import { PromoCopyFields, type FieldError } from "./promo-copy-fields";
import styles from "./catalog.module.css";

type FieldPhoto = {
  id: number;
  kind: string;
  photo?: PromoSetData["gallery"][number];
};

export function PromoGalleryFields({
  initial,
  error,
}: {
  initial?: PromoSetData["gallery"];
  error: FieldError;
}) {
  const fieldId = useId();
  const next = useRef(initial?.length ?? 0);
  const [photos, setPhotos] = useState<FieldPhoto[]>(() =>
    (initial ?? []).map((photo, id) => ({
      id,
      kind: photo.src ? "own" : photo.key,
      photo,
    })),
  );
  return (
    <CatalogGroup
      title={copy.photos}
      help={copy.photoHelp}
      collapsible
      initiallyOpen
    >
      <StaffSelect
        name="profileId"
        label={copy.profile}
        defaultValue={initial?.[0]?.key === "profile" ? "auto" : ""}
        onChange={(e) => {
          if (e.currentTarget.value === "auto" && !photos.length) {
            setPhotos(
              ["profile", "top"].map((kind) => ({ id: next.current++, kind })),
            );
          }
        }}
        data-staff-text=""
        aria-invalid={Boolean(error("profileId"))}
        aria-describedby={fieldId + "-profile"}
      >
        <option value="">{copy.own}</option>
        <option value="auto">{copy.auto}</option>
      </StaffSelect>
      <StaffFieldError id={fieldId + "-profile"} message={error("profileId")} />
      <input
        name="photoCount"
        data-staff-text=""
        type="hidden"
        value={photos.length}
      />
      <StaffFieldError id={fieldId + "-count"} message={error("photoCount")} />
      {photos.map(({ id, kind, photo }, index) => {
        const name = `gallery.${index}`;
        return (
          <fieldset className={styles.group} key={id}>
            <legend>
              {copy.photoType} {index + 1}
            </legend>
            <StaffSelect
              name={name + ".kind"}
              label={copy.photoType}
              value={kind}
              data-staff-text=""
              aria-invalid={Boolean(error(name + ".kind"))}
              aria-describedby={fieldId + "-" + id}
              onChange={(event) => {
                const value = event.currentTarget.value;
                setPhotos((rows) =>
                  rows.map((row) =>
                    row.id === id ? { ...row, kind: value } : row,
                  ),
                );
              }}
            >
              <option value="own">{copy.own}</option>
              <option value="profile">{copy.profileShot}</option>
              <option value="top">{copy.overhead}</option>
              {promoServingPhotos.map((key, index) => (
                <option key={key} value={key}>
                  Фото подачі {index + 1}
                </option>
              ))}
            </StaffSelect>
            <StaffFieldError
              id={fieldId + "-" + id}
              message={error(name + ".kind")}
            />
            {kind === "own" && (
              <CatalogImageField
                name={name + ".src"}
                kind="promo-sets"
                label={copy.photo}
                initial={photo?.src}
                onImageChange={(src) =>
                  setPhotos((rows) =>
                    rows.map((row) =>
                      row.id === id
                        ? {
                            ...row,
                            photo: {
                              key: "own",
                              alt: row.photo?.alt ?? { ua: "", en: "" },
                              src,
                            },
                          }
                        : row,
                    ),
                  )
                }
                error={error(name + ".src")}
              />
            )}
            <PromoCopyFields
              name={name + ".alt"}
              label={copy.alt}
              value={photo?.alt}
              limit={180}
              required
              error={error}
            />
            <div className={styles.rowActions}>
              <button
                type="button"
                className={styles.button}
                onClick={() =>
                  setPhotos((rows) => rows.filter((row) => row.id !== id))
                }
              >
                {copy.removePhoto}
              </button>
              <button
                type="button"
                className={styles.button}
                aria-label={`Перемістити кадр ${index + 1} вище`}
                disabled={index === 0}
                onClick={() =>
                  setPhotos((rows) => {
                    const order = [...rows];
                    [order[index - 1], order[index]] = [
                      order[index]!,
                      order[index - 1]!,
                    ];
                    return order;
                  })
                }
              >
                ↑
              </button>
            </div>
          </fieldset>
        );
      })}
      <div className={styles.controls}>
        <button
          className={styles.button}
          type="button"
          disabled={photos.length >= promoGalleryLimit}
          onClick={() => {
            const id = next.current++;
            setPhotos((rows) => [...rows, { id, kind: "own" }]);
          }}
        >
          {copy.addPhoto}
        </button>
      </div>
    </CatalogGroup>
  );
}
