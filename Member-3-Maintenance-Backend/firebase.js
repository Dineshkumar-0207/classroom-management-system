/**
 * firebase.js  (Member 3 - Maintenance Backend)
 *
 * Initialises Firebase ONCE for the whole project. Everyone (frontend,
 * booking backend) should import `auth`, `db` and `storage` from here
 * instead of calling initializeApp() again.
 *
 * Setup: Firebase console -> Project settings -> Your apps -> Web app,
 * then paste the config values below.
 *
 * Uses the browser ES-module build from the CDN (no bundler needed). Pages
 * must load scripts with  <script type="module">  and be served over http(s)
 * (e.g. VS Code "Live Server"), not opened as file://.
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js";

export const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID",
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);

// Re-export constants so other members can do a single import.
export * from "./constants.js";
