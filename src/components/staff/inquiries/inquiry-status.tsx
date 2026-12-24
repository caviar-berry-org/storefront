"use client";
import local from "./inquiries.module.css";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { updateInquiry } from "@/app/(staff)/admin/inquiries/actions";
import {
  statusesForInquiry,
  giftReceiptMinor,
  type InquiryRecord,
} from "@/domain/staff-inquiries";
import { inquiriesCopy as c } from "@/i18n/inquiries-staff-uk";
import { AdminLink } from "../admin-link";
import { StaffFieldError, StaffSpinner } from "../staff-feedback";
import { StaffSelect } from "../staff-select";
import s from "../catalog/catalog.module.css";

type Saved = Pick<
  InquiryRecord,
  "status" | "revision" | "completedGiftTotalMinor"
>;

function editableAmount(record: Saved) {
  const minor = record.completedGiftTotalMinor;
  return minor ? String(minor / 100).replace(".", ",") : "";
}

export function InquiryStatusEditor({
  record,
  inventoryHref,
}: {
  record: InquiryRecord;
  inventoryHref: string | null;
}) {
  const [current, setCurrent] = useState<Saved>(record),
    [draft, setDraft] = useState(record.status),
    [amount, setAmount] = useState(editableAmount(record)),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false),
    [pending, start] = useTransition();
  const opened = useRef(false);
  const router = useRouter();
  const completed = draft === "completed";
  const total = completed ? giftReceiptMinor(amount) : null;
  const changed =
    draft !== current.status ||
    (completed && total !== current.completedGiftTotalMinor);
  const canReset =
    draft !== current.status ||
    (completed && amount !== editableAmount(current));

  function clearFeedback() {
    setError("");
    setSaved(false);
  }

  function reset(record: Saved, showSuccess = false) {
    setDraft(record.status);
    setAmount(editableAmount(record));
    setError("");
    setSaved(showSuccess);
  }

  useEffect(() => {
    if (opened.current || record.status !== "new") return;
    opened.current = true;
    start(async () => {
      try {
        const r = await updateInquiry(record.id, "open", record.revision);
        if ("error" in r) setError(c.viewedFailed);
        else {
          setCurrent(r);
          reset(r);
          router.refresh();
        }
      } catch {
        setError(c.viewedFailed);
      }
    });
  }, [record.id, record.status, record.revision, router]);
  return (
    <form
      className={`${s.group} ${local.statusForm}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (pending || !changed) return;
        if (completed && total === null) {
          setError(c.amount);
          e.currentTarget
            .querySelector<HTMLInputElement>("#gift-total")
            ?.focus();
          return;
        }
        clearFeedback();
        start(async () => {
          try {
            const r = await updateInquiry(
              record.id,
              draft,
              current.revision,
              completed ? amount : undefined,
            );
            if ("error" in r) {
              if (r.error === "invalid") setError(c.invalidStatus);
              else if (r.error === "amount" || r.error === "conflict")
                setError(c[r.error]);
              else setError(c.saveFailed);
            } else {
              setCurrent(r);
              reset(r, true);
              window.dispatchEvent(new Event("inquiries-updated"));
              router.refresh();
            }
          } catch {
            setError(c.saveFailed);
          }
        });
      }}
    >
      <fieldset disabled={pending} aria-busy={pending} className={s.field}>
        <StaffSelect
          label={c.status}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value as typeof draft);
            clearFeedback();
          }}
        >
          {statusesForInquiry(record.category, record.canComplete)
            .filter((st) => st !== "new" || current.status === "new")
            .map((st) => (
              <option value={st} key={st}>
                {c.statuses[st]}
              </option>
            ))}
        </StaffSelect>
        {completed && (
          <div className={local.receipt}>
            <label htmlFor="gift-total">{c.total}</label>
            <input
              id="gift-total"
              inputMode="decimal"
              autoComplete="off"
              aria-required="true"
              aria-invalid={error === c.amount}
              aria-describedby="gift-total-hint gift-total-error"
              placeholder={c.totalPlaceholder}
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                clearFeedback();
              }}
            />
            <StaffFieldError
              id="gift-total-error"
              message={error === c.amount ? error : undefined}
            />
            <span id="gift-total-hint">{c.totalHint}</span>
          </div>
        )}
        {!completed && current.status === "completed" && (
          <p className={s.muted}>{c.removeReceipt}</p>
        )}
        {error && error !== c.amount && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <div className={local.controls}>
          <button
            type="submit"
            className={s.primary}
            disabled={pending || !changed}
          >
            {pending && changed ? (
              <>
                <StaffSpinner />
                {c.saving}
              </>
            ) : (
              c.save
            )}
          </button>
          <button
            type="button"
            className={s.button}
            disabled={!canReset}
            onClick={() => reset(current)}
          >
            {c.cancel}
          </button>
        </div>
      </fieldset>
      {saved && !pending && (
        <div className={local.confirmation} role="status">
          <p className={s.status}>
            {completed ? c.receiptSaved : c.statusSaved}
          </p>
          {completed && (
            <>
              <p>
                <strong>{c.attention}</strong>{" "}
                {inventoryHref ? c.stockReminder : c.managerReminder}
              </p>
              {inventoryHref && (
                <AdminLink
                  className={local.jump}
                  href={inventoryHref}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {c.stockLink}
                </AdminLink>
              )}
            </>
          )}
        </div>
      )}
    </form>
  );
}
