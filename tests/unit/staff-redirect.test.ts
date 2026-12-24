import assert from "node:assert/strict";
import test from "node:test";
import { serverModule } from "../helpers/server-module.ts";

const origin = "https://staff.example.org";
const host = new URL(origin).host;
const settings = {
  redirectOrigin: origin,
  web: { authDomain: "demo.firebaseapp.com", apiKey: "demo-key" },
};
const helpers = serverModule<
  typeof import("../../src/app/%5F_/auth/[helper]/route")
>("src/app/%5F_/auth/[helper]/route.ts", {
  "@/lib/server/staff-session": { staffSettings: () => settings },
});

function request(file: string, target = host) {
  return new Request(origin + "/__/auth/" + file, {
    headers: {
      host: target,
      cookie: "private=local",
      authorization: "private",
    },
  });
}

test("only the configured site can serve the selected Firebase helpers", async (t) => {
  t.mock.method(globalThis, "fetch", () =>
    assert.fail("unexpected proxy request"),
  );
  for (const req of [
    request("other.js"),
    request("handler", "other.example.org"),
    request("handler?apiKey=other"),
    request("handler?redirectUrl=https://other.example.org"),
  ]) {
    assert.equal((await helpers.GET(req)).status, 404);
  }
});

test("the auth proxy isolates cookies and does not follow upstream redirects", async (t) => {
  const upstream = t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response("helper", {
        headers: { "content-type": "text/html", "set-cookie": "unsafe=1" },
      }),
  );
  for (const file of [
    "handler",
    "iframe",
    "iframe.js",
    "handler.js",
    "experiments.js",
  ]) {
    const path = file + "?apiKey=demo-key&v=1";
    const response = await helpers.GET(request(path));
    const [url, options] = upstream.mock.calls.at(-1)!.arguments as unknown as [
      URL,
      RequestInit,
    ];
    assert.equal(String(url), "https://demo.firebaseapp.com/__/auth/" + path);
    assert.equal(options.redirect, "error");
    const headers = new Headers(options.headers);
    assert.equal(headers.has("cookie"), false);
    assert.equal(headers.has("authorization"), false);
    assert.equal(response.headers.has("set-cookie"), false);
    assert.match(response.headers.get("cache-control")!, /no-store/);
    assert.equal(await response.text(), "helper");
  }
});

test("a redirect must return a Google credential and receive server approval once", async (t) => {
  const { FirebaseError } = await import("firebase/app");
  let blocked = true;
  let credential = false;
  let status = 403;
  const signOut = t.mock.fn();
  const post = t.mock.method(
    globalThis,
    "fetch",
    async (path: string, options: RequestInit) => {
      assert.equal(path, "/api/auth/session");
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(String(options.body)), {
        idToken: "test-id-token",
      });
      return new Response(null, { status });
    },
  );
  const { googleSignIn } = serverModule<
    typeof import("../../src/components/staff/google-auth")
  >("src/components/staff/google-auth.ts", {
    "firebase/app": {
      FirebaseError,
      getApps: () => [{ name: "staff-sign-in" }, { name: "staff-redirect" }],
    },
    "firebase/auth": {
      initializeAuth: (app: unknown) => app,
      GoogleAuthProvider: class {
        setCustomParameters() {}
      },
      signInWithPopup: async () => {
        throw new FirebaseError(
          blocked ? "auth/popup-blocked" : "auth/popup-closed-by-user",
          "",
        );
      },
      getRedirectResult: async () =>
        credential
          ? { user: { getIdToken: async () => "test-id-token" } }
          : null,
      signOut: async () => signOut(),
    },
  });
  assert.equal(await googleSignIn(settings.web, "popup"), "blocked");
  blocked = false;
  assert.equal(await googleSignIn(settings.web, "popup"), "closed");
  assert.equal(await googleSignIn(settings.web, "return"), "unavailable");
  assert.equal(post.mock.callCount(), 0);
  credential = true;
  assert.equal(await googleSignIn(settings.web, "return"), "denied");
  status = 503;
  assert.equal(await googleSignIn(settings.web, "return"), "unavailable");
  status = 204;
  assert.equal(await googleSignIn(settings.web, "return"), "accepted");
  assert.equal(post.mock.callCount(), 3);
  assert.equal(signOut.mock.callCount(), 6);
});
