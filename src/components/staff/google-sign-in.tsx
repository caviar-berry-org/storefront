"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FirebaseOptions } from "firebase/app";
import { staffCopy } from "@/i18n/staff-uk";
import catalog from "./catalog/catalog.module.css";
import { consumeRedirect, googleSignIn, type SignInMode } from "./google-auth";
import styles from "./staff.module.css";

const copy = staffCopy.signIn;

export function GoogleSignIn({
  config,
  redirectOrigin,
}: {
  config?: FirebaseOptions;
  redirectOrigin?: string;
}) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<keyof typeof copy>();

  const signIn = useCallback(
    async (mode: SignInMode) => {
      if (pending.current) return;
      const canRedirect = redirectOrigin === window.location.origin;
      if (!config || (mode !== "popup" && !canRedirect)) {
        setMessage("unavailable");
        return;
      }
      pending.current = true;
      setBusy(true);
      setMessage(undefined);
      const result = await googleSignIn(config, mode);
      if (result === "accepted") {
        window.location.replace("/admin");
        return;
      }
      setMessage(
        result === "blocked" && canRedirect ? "blockedWithRedirect" : result,
      );
      pending.current = false;
      setBusy(false);
    },
    [config, redirectOrigin],
  );

  useEffect(() => {
    if (redirectOrigin !== window.location.origin) return;
    let active = true;
    queueMicrotask(() => {
      if (active && consumeRedirect()) void signIn("return");
    });
    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted && pending.current) {
        consumeRedirect();
        pending.current = false;
        setBusy(false);
        setMessage("closed");
      }
    }
    window.addEventListener("pageshow", onPageShow);
    return () => {
      active = false;
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [redirectOrigin, signIn]);

  return (
    <div className={styles.authAction}>
      <button
        type="button"
        onClick={() => void signIn("popup")}
        disabled={busy}
        aria-busy={busy}
        className={styles.action}
      >
        {busy ? (
          <span className={styles.spinner} aria-hidden="true" />
        ) : (
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M21.8 12.2c0-.7-.1-1.4-.2-2.1H12v4h5.5a4.7 4.7 0 0 1-2 3.1l3.2 2.5a9.7 9.7 0 0 0 3.1-7.5Z" />
            <path d="M12 22c2.7 0 5-.9 6.7-2.3l-3.2-2.5c-.9.6-2.1 1-3.5 1-2.6 0-4.9-1.8-5.7-4.2l-3.3 2.6A10 10 0 0 0 12 22ZM6.3 14a6 6 0 0 1 0-4L3 7.4a10 10 0 0 0 0 9.2ZM12 5.8c1.5 0 2.8.5 3.8 1.5l2.9-2.9A9.6 9.6 0 0 0 12 2a10 10 0 0 0-9 5.4L6.3 10c.8-2.4 3.1-4.2 5.7-4.2Z" />
          </svg>
        )}
        {copy.action}
      </button>
      <p role="alert" className={message ? styles.authError : styles.srOnly}>
        {message && copy[message]}
      </p>
      {message === "blockedWithRedirect" && (
        <button
          type="button"
          className={catalog.button}
          disabled={busy}
          onClick={() => void signIn("redirect")}
        >
          {copy.redirect}
        </button>
      )}
    </div>
  );
}
