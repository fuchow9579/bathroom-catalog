/* Bathroom Library — Firebase Auth (Google Sign-In) & Firestore real-time cloud sync.
 * Uses Google Cloud Starter Tier free database: bathroom-library-db (asia-southeast1).
 *
 * Security model:
 *   - Every signed-in user gets their own private workspace doc: users/{uid}/workspace/proposal
 *   - Only the verified admin email (fuchow9579@gmail.com) unlocks Admin Mode automatically.
 *   - Official catalogue images/drawings remain hosted on GitHub Pages (zero storage cost).
 */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import {
  getFirestore,
  doc,
  setDoc,
  onSnapshot,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyBTll79U-DHUD9KeyZSq9A47H7FebDJqOE',
  appId: '1:366558366693:web:dab60856bced0ac8233d0c',
  authDomain: 'nifty-phantasmata-n4flp.firebaseapp.com',
  messagingSenderId: '366558366693',
  projectId: 'nifty-phantasmata-n4flp',
  projectNumber: '366558366693',
  storageBucket: 'nifty-phantasmata-n4flp.firebasestorage.app',
  version: '2',
  firestoreDatabaseId: 'bathroom-library-db',
};

const ADMIN_EMAIL = 'fuchow9579@gmail.com';

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app, FIREBASE_CONFIG.firestoreDatabaseId);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

let currentUser = null;
let unsubWorkspace = null;
let authListeners = [];
let workspaceListeners = [];
let lastWorkspaceExists = null;

function handleFirestoreError(error, operationType, path) {
  const u = auth.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u ? u.uid : null,
      email: u ? u.email : null,
      emailVerified: u ? u.emailVerified : null,
      isAnonymous: u ? u.isAnonymous : null,
      tenantId: u ? u.tenantId : null,
      providerInfo: u && u.providerData ? u.providerData.map(p => ({ providerId: p.providerId, email: p.email })) : [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

function isAdminUser(user) {
  return !!(user && user.email === ADMIN_EMAIL && user.emailVerified === true);
}

async function ensureUserProfile(user) {
  const path = `users/${user.uid}`;
  try {
    await setDoc(doc(db, 'users', user.uid), {
      uid: user.uid,
      displayName: (user.displayName || '').slice(0, 120),
      photoURL: (user.photoURL || '').slice(0, 1024),
      updatedAt: serverTimestamp(),
    }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, 'write', path);
  }
}

function sanitizeMeta(meta) {
  const m = meta || {};
  return {
    contact: String(m.contact || '').slice(0, 120),
    tel: String(m.tel || '').slice(0, 60),
    origin: String(m.origin || '').slice(0, 120),
    supplier: String(m.supplier || '').slice(0, 200),
    address: String(m.address || '').slice(0, 400),
    fax: String(m.fax || '').slice(0, 60),
  };
}

function sanitizeStringMap(obj, maxKeys = 200) {
  const out = {};
  const entries = Object.entries(obj || {}).slice(0, maxKeys);
  for (const [k, v] of entries) {
    if (typeof k === 'string' && v !== undefined && v !== null) {
      out[k] = String(v);
    }
  }
  return out;
}

async function saveWorkspace(data) {
  const u = auth.currentUser;
  if (!u) return false;
  const path = `users/${u.uid}/workspace/proposal`;
  const payload = {
    ownerId: u.uid,
    proposalIds: Array.isArray(data.proposalIds) ? data.proposalIds.slice(0, 200).map(String) : [],
    detailSpecs: sanitizeStringMap(data.detailSpecs, 200),
    finishOverrides: sanitizeStringMap(data.finishOverrides, 200),
    meta: sanitizeMeta(data.meta),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users', u.uid, 'workspace', 'proposal'), payload);
    return true;
  } catch (err) {
    handleFirestoreError(err, 'write', path);
    return false;
  }
}

onAuthStateChanged(auth, (user) => {
  if (unsubWorkspace) {
    unsubWorkspace();
    unsubWorkspace = null;
  }
  currentUser = user;
  lastWorkspaceExists = null;

  authListeners.forEach(fn => {
    try { fn(user, isAdminUser(user)); } catch (e) { console.error(e); }
  });

  if (!user) return;

  ensureUserProfile(user);

  const wsPath = `users/${user.uid}/workspace/proposal`;
  unsubWorkspace = onSnapshot(
    doc(db, 'users', user.uid, 'workspace', 'proposal'),
    (snap) => {
      const exists = snap.exists();
      const firstLoad = lastWorkspaceExists === null;
      lastWorkspaceExists = exists;
      const wsData = exists ? snap.data() : null;
      workspaceListeners.forEach(fn => {
        try { fn(wsData, { exists, firstLoad, fromCache: snap.metadata.fromCache }); } catch (e) { console.error(e); }
      });
    },
    (err) => {
      handleFirestoreError(err, 'get', wsPath);
    }
  );
});

window.BL_CLOUD = {
  getUser: () => currentUser,
  isAdmin: () => isAdminUser(currentUser),
  async signIn() {
    try {
      const res = await signInWithPopup(auth, provider);
      return res.user;
    } catch (err) {
      if (err && (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request')) {
        return null;
      }
      throw err;
    }
  },
  async signOut() {
    await fbSignOut(auth);
  },
  saveWorkspace,
  onAuthChange(fn) {
    authListeners.push(fn);
    if (currentUser !== null || authListeners.length === 1) {
      try { fn(currentUser, isAdminUser(currentUser)); } catch {}
    }
  },
  onWorkspaceChange(fn) {
    workspaceListeners.push(fn);
  },
};

window.dispatchEvent(new CustomEvent('bl-cloud-ready'));
