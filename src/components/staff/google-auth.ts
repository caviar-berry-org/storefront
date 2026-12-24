import {
  FirebaseError,
  getApps,
  initializeApp,
  type FirebaseOptions,
} from "firebase/app";
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  inMemoryPersistence,
  initializeAuth,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from "firebase/auth";

const redirectKey = "staff-google-redirect";
export type SignInMode = "popup" | "redirect" | "return";

export function consumeRedirect() {
  try {
    if (!sessionStorage.getItem(redirectKey)) return false;
    sessionStorage.removeItem(redirectKey);
    return true;
  } catch {
    return false;
  }
}

function scriptFailed(error: unknown) {
  return (
    error instanceof FirebaseError &&
    error.code === "auth/internal-error" &&
    error.customData instanceof Event &&
    error.customData.target instanceof HTMLScriptElement
  );
}

function signInError(
  error: unknown,
): "loadFailed" | "unavailable" | "blocked" | "closed" | "network" | "storage" {
  if (scriptFailed(error)) return "loadFailed";
  if (!(error instanceof FirebaseError)) return "unavailable";
  switch (error.code) {
    case "auth/popup-blocked":
      return "blocked";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "closed";
    case "auth/network-request-failed":
      return "network";
    case "auth/web-storage-unsupported":
      return "storage";
    default:
      return "unavailable";
  }
}

async function authenticate(config: FirebaseOptions, mode: SignInMode) {
  const popup = mode === "popup";
  const name = popup ? "staff-sign-in" : "staff-redirect";
  const app =
    getApps().find((item) => item.name === name) ??
    initializeApp(
      popup ? config : { ...config, authDomain: window.location.host },
      name,
    );
  const auth = initializeAuth(app, {
    persistence: inMemoryPersistence,
    popupRedirectResolver: browserPopupRedirectResolver,
  });
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  if (mode === "redirect") {
    try {
      sessionStorage.setItem(redirectKey, "1");
    } catch {
      return "storage";
    }
    try {
      window.history.replaceState(window.history.state, "", "/sign-in");
      return await signInWithRedirect(auth, provider);
    } catch (error) {
      consumeRedirect();
      throw error;
    }
  }

  try {
    const result =
      mode === "return"
        ? await getRedirectResult(auth)
        : await signInWithPopup(auth, provider).catch((error: unknown) => {
            if (!scriptFailed(error) || !navigator.userActivation?.isActive)
              throw error;
            return signInWithPopup(auth, provider);
          });
    if (!result) return "unavailable";
    const response = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: await result.user.getIdToken() }),
      cache: "no-store",
    });
    if (response.status === 204) return "accepted";
    return response.status === 403 ? "denied" : "unavailable";
  } finally {
    await signOut(auth).catch(() => undefined);
  }
}

export async function googleSignIn(config: FirebaseOptions, mode: SignInMode) {
  try {
    return await authenticate(config, mode);
  } catch (error) {
    return signInError(error);
  }
}
