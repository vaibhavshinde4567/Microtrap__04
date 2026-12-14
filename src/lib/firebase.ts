import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";
import firebaseConfig from "../../firebase-applet-config.json";

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

// In-memory custom MicroTrap session state (never persisted in localStorage)
let inMemorySessionToken: string | null = null;
let hasCookieSession = false;

export function setClientSessionToken(token: string | null, cookieActive = Boolean(token)) {
  inMemorySessionToken = token;
  hasCookieSession = cookieActive;
}

export function setHasCookieSession(active: boolean) {
  hasCookieSession = active;
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export const logOut = async () => {
  setClientSessionToken(null, false);
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
  } catch {
    // ignore network errors during cookie cleanup
  }
  if (auth.currentUser) {
    await signOut(auth);
  }
};

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (typeof init.body === "string" && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (inMemorySessionToken) {
    headers.set("Authorization", `Bearer ${inMemorySessionToken}`);
    return fetch(input, { ...init, headers, credentials: "include" });
  }

  await auth.authStateReady();
  const firebaseUser = auth.currentUser;
  if (firebaseUser) {
    const token = await firebaseUser.getIdToken();
    headers.set("Authorization", `Bearer ${token}`);
    return fetch(input, { ...init, headers, credentials: "include" });
  }

  if (hasCookieSession) {
    return fetch(input, { ...init, headers, credentials: "include" });
  }

  throw new Error("User must be signed in.");
}
