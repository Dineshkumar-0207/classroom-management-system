/**
 * auth.js  (Member 3 - Maintenance Backend)
 *
 * Firebase Authentication + role handling.
 *  - Passwords are handled by Firebase Auth only; they are NEVER written to Firestore.
 *  - Everyone registers as "student". Only an admin can promote a user
 *    (setUserRole). Firestore rules enforce this, so it cannot be bypassed
 *    from the browser console.
 */
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  sendPasswordResetEmail,
  updateProfile,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { auth, db } from "./firebase.js";
import { CATEGORIES, COLLECTIONS, ROLES } from "./constants.js";
import { MaintenanceError } from "./validators.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Turn Firebase error codes into messages a student can understand. */
function friendlyAuthError(err) {
  const map = {
    "auth/email-already-in-use": "An account with this email already exists.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/weak-password": "Password is too weak (use at least 8 characters).",
    "auth/invalid-credential": "Incorrect email or password.",
    "auth/user-not-found": "Incorrect email or password.",
    "auth/wrong-password": "Incorrect email or password.",
    "auth/too-many-requests": "Too many attempts. Please wait a moment and try again.",
    "auth/network-request-failed": "Network error. Check your connection.",
  };
  return new MaintenanceError(err.code || "AUTH_ERROR", map[err.code] || err.message || "Authentication failed.");
}

// ---------------------------------------------------------------------------
// Profile helpers
// ---------------------------------------------------------------------------
/** Load users/{uid}. Returns {uid, ...data} or null. */
export async function getUserProfile(uid) {
  const snap = await getDoc(doc(db, COLLECTIONS.USERS, uid));
  return snap.exists() ? { uid, ...snap.data() } : null;
}

/** If the Auth account exists but the profile doc is missing, create it (as student). */
async function ensureProfile(user, extra = {}) {
  let profile = await getUserProfile(user.uid);
  if (!profile) {
    const data = {
      name: extra.name || user.displayName || (user.email || "").split("@")[0],
      email: user.email,
      role: ROLES.STUDENT,
      department: extra.department || "",
      phone: extra.phone || "",
      active: true,
      createdAt: serverTimestamp(),
    };
    if (extra.requestedRole) data.requestedRole = extra.requestedRole;
    await setDoc(doc(db, COLLECTIONS.USERS, user.uid), data);
    profile = await getUserProfile(user.uid);
  }
  return profile;
}

// ---------------------------------------------------------------------------
// Register / login / logout
// ---------------------------------------------------------------------------
/**
 * @param {{name:string,email:string,password:string,department?:string,phone?:string,requestedRole?:string}} data
 * `requestedRole` is only a request shown to the admin - the account is
 * always created as "student".
 */
export async function registerUser({ name, email, password, department = "", phone = "", requestedRole = "" }) {
  const errors = {};
  if (!name || name.trim().length < 2) errors.name = "Enter your full name.";
  if (!EMAIL_RE.test(email || "")) errors.email = "Enter a valid email address.";
  if (!password || password.length < 8) errors.password = "Password must be at least 8 characters.";
  if (requestedRole && !Object.values(ROLES).includes(requestedRole)) errors.requestedRole = "Unknown role.";
  if (Object.keys(errors).length) throw new MaintenanceError("INVALID_INPUT", "Please fix the highlighted fields.", errors);

  try {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await updateProfile(cred.user, { displayName: name.trim() });
    return await ensureProfile(cred.user, { name: name.trim(), department, phone, requestedRole });
  } catch (err) {
    throw err instanceof MaintenanceError ? err : friendlyAuthError(err);
  }
}

export async function loginUser(email, password) {
  if (!EMAIL_RE.test(email || "") || !password) {
    throw new MaintenanceError("INVALID_INPUT", "Enter your email and password.");
  }
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const profile = await ensureProfile(cred.user);
    if (profile.active === false) {
      await signOut(auth);
      throw new MaintenanceError("ACCOUNT_DISABLED", "This account has been deactivated. Contact an administrator.");
    }
    return profile;
  } catch (err) {
    throw err instanceof MaintenanceError ? err : friendlyAuthError(err);
  }
}

export const logoutUser = () => signOut(auth);

export async function resetPassword(email) {
  if (!EMAIL_RE.test(email || "")) throw new MaintenanceError("INVALID_INPUT", "Enter a valid email address.");
  try {
    await sendPasswordResetEmail(auth, email.trim());
  } catch (err) {
    throw friendlyAuthError(err);
  }
}

// ---------------------------------------------------------------------------
// Current user + role guards
// ---------------------------------------------------------------------------
/** Resolves with the signed-in user's profile (or null) once Firebase has restored the session. */
export function getCurrentUser() {
  return new Promise((resolve, reject) => {
    const unsubscribe = onAuthStateChanged(
      auth,
      async (user) => {
        unsubscribe();
        if (!user) return resolve(null);
        try {
          resolve(await ensureProfile(user));
        } catch (e) {
          reject(e);
        }
      },
      reject
    );
  });
}

/** Subscribe to login/logout. callback(profile|null). Returns an unsubscribe function. */
export function onAuthChange(callback) {
  return onAuthStateChanged(auth, async (user) => {
    if (!user) return callback(null);
    try {
      callback(await ensureProfile(user));
    } catch {
      callback(null);
    }
  });
}

/** Throws unless someone is logged in. Returns the profile. */
export async function requireAuth() {
  const profile = await getCurrentUser();
  if (!profile) throw new MaintenanceError("UNAUTHENTICATED", "Please log in to continue.");
  if (profile.active === false) throw new MaintenanceError("ACCOUNT_DISABLED", "This account has been deactivated.");
  return profile;
}

/** Throws unless the logged-in user has one of `roles`. Returns the profile. */
export async function requireRole(roles) {
  const profile = await requireAuth();
  if (!roles.includes(profile.role)) {
    throw new MaintenanceError("FORBIDDEN", "You do not have permission to do this.");
  }
  return profile;
}

export const hasRole = (profile, ...roles) => Boolean(profile && roles.includes(profile.role));

// ---------------------------------------------------------------------------
// Admin: user management
// ---------------------------------------------------------------------------
export async function setUserRole(uid, role) {
  await requireRole([ROLES.ADMIN]);
  if (!Object.values(ROLES).includes(role)) throw new MaintenanceError("INVALID_INPUT", "Unknown role.");
  await updateDoc(doc(db, COLLECTIONS.USERS, uid), { role, updatedAt: serverTimestamp() });
}

/** Which categories a maintenance staff member handles (used for assignment suggestions). */
export async function setStaffSpecializations(uid, categoryIds) {
  await requireRole([ROLES.ADMIN]);
  const bad = (categoryIds || []).filter((c) => !Object.prototype.hasOwnProperty.call(CATEGORIES, c));
  if (bad.length) throw new MaintenanceError("INVALID_INPUT", `Unknown categories: ${bad.join(", ")}`);
  await updateDoc(doc(db, COLLECTIONS.USERS, uid), { specializations: categoryIds || [], updatedAt: serverTimestamp() });
}

export async function listUsersByRole(role) {
  await requireRole([ROLES.ADMIN]);
  const snap = await getDocs(query(collection(db, COLLECTIONS.USERS), where("role", "==", role)));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}
