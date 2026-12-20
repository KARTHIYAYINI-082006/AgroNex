import { initializeApp, getApps } from "firebase/app";
import { GoogleAuthProvider, getAuth, signInWithPopup, signOut } from "firebase/auth";

const env = import.meta.env;
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: env.VITE_FIREBASE_APP_ID as string | undefined,
};

/** Opens the Google popup and returns the Firebase ID token plus the Google profile. */
export async function googleSignIn(): Promise<{ idToken: string; name: string; email: string }> {
  const app = getApps()[0] ?? initializeApp(config);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const { user } = await signInWithPopup(auth, provider);
  const idToken = await user.getIdToken();
  // TerraIQ issues its own session; the Firebase session is only needed for this one exchange.
  await signOut(auth);
  return { idToken, name: user.displayName ?? "", email: user.email ?? "" };
}
