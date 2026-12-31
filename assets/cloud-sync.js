/* Bathroom Library — Firebase Auth (Google Sign-In) & Firestore real-time cloud sync.
 * Uses Google Cloud Starter Tier free database: bathroom-library-db (asia-southeast1).
 *
 * Security model:
 *   - Every signed-in user gets their own private workspace doc: users/{uid}/workspace/proposal
 *   - Owner Admin (fuchow9579@gmail.com, verified) has full control:
 *       - Manage dynamic Editor Admins in Firestore collection: admins/{emailLower}
 *       - Review / Approve / Reject submissions in: pendingChanges/{changeId}
 *       - Push approved changes to GitHub Pages using their own browser-stored GitHub Token
 *   - Editor Admins (added by Owner in `admins`) can add/delete products, edit specs,
 *     and replace photos/drawings, submitting them to `pendingChanges` for Owner approval.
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
  deleteDoc,
  collection,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  addDoc,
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

const OWNER_EMAIL = 'fuchow9579@gmail.com';

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app, FIREBASE_CONFIG.firestoreDatabaseId);
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

let currentUser = null;
let currentIsOwner = false;
let currentIsEditor = false;
let unsubWorkspace = null;
let unsubAdminDoc = null;
let unsubAdminsList = null;
let unsubPending = null;
let authListeners = [];
let workspaceListeners = [];
let adminsListListeners = [];
let pendingListeners = [];
let lastWorkspaceExists = null;
let latestAdminsList = [];
let latestPendingList = [];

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

function normEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isOwnerUser(user) {
  return !!(user && normEmail(user.email) === OWNER_EMAIL && user.emailVerified === true);
}

function hasAdminRole() {
  return currentIsOwner || currentIsEditor;
}

function emitAuth() {
  const adminFlag = hasAdminRole();
  authListeners.forEach(fn => {
    try { fn(currentUser, adminFlag, currentIsOwner); } catch (e) { console.error(e); }
  });
}

function cleanupRoleListeners() {
  if (unsubAdminDoc) { unsubAdminDoc(); unsubAdminDoc = null; }
  if (unsubAdminsList) { unsubAdminsList(); unsubAdminsList = null; }
  if (unsubPending) { unsubPending(); unsubPending = null; }
  latestAdminsList = [];
  latestPendingList = [];
}

function startPendingListener(user) {
  if (unsubPending) { unsubPending(); unsubPending = null; }
  if (!user || !hasAdminRole()) {
    latestPendingList = [];
    pendingListeners.forEach(fn => { try { fn([]); } catch {} });
    return;
  }
  const colRef = collection(db, 'pendingChanges');
  const q = currentIsOwner
    ? query(colRef, where('status', '==', 'pending'))
    : query(colRef, where('submittedByEmail', '==', normEmail(user.email)));

  unsubPending = onSnapshot(
    q,
    (snap) => {
      const items = [];
      snap.forEach(d => items.push({ id: d.id, ...d.data() }));
      items.sort((a, b) => {
        const ta = a.submittedAt && a.submittedAt.toMillis ? a.submittedAt.toMillis() : 0;
        const tb = b.submittedAt && b.submittedAt.toMillis ? b.submittedAt.toMillis() : 0;
        return tb - ta;
      });
      latestPendingList = items;
      pendingListeners.forEach(fn => { try { fn(items); } catch (e) { console.error(e); } });
    },
    (err) => {
      handleFirestoreError(err, 'list', 'pendingChanges');
    }
  );
}

function startAdminsListListener() {
  if (unsubAdminsList) { unsubAdminsList(); unsubAdminsList = null; }
  if (!currentIsOwner) {
    latestAdminsList = [];
    adminsListListeners.forEach(fn => { try { fn([]); } catch {} });
    return;
  }
  unsubAdminsList = onSnapshot(
    collection(db, 'admins'),
    (snap) => {
      const list = [];
      snap.forEach(d => list.push({ id: d.id, ...d.data() }));
      list.sort((a, b) => String(a.email || '').localeCompare(String(b.email || '')));
      latestAdminsList = list;
      adminsListListeners.forEach(fn => { try { fn(list); } catch (e) { console.error(e); } });
    },
    (err) => {
      handleFirestoreError(err, 'list', 'admins');
    }
  );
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

async function addAdmin(email, note = '') {
  if (!currentIsOwner) throw new Error('Only the Owner Admin can add admins.');
  const e = normEmail(email);
  if (!e || !e.includes('@') || e.length > 160) {
    throw new Error('Please enter a valid Google email address.');
  }
  if (e === OWNER_EMAIL) {
    throw new Error('This email is already the Owner Admin.');
  }
  const path = `admins/${e}`;
  try {
    await setDoc(doc(db, 'admins', e), {
      email: e,
      addedBy: OWNER_EMAIL,
      note: String(note || '').trim().slice(0, 120),
      addedAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    handleFirestoreError(err, 'write', path);
    throw err;
  }
}

async function removeAdmin(email) {
  if (!currentIsOwner) throw new Error('Only the Owner Admin can remove admins.');
  const e = normEmail(email);
  const path = `admins/${e}`;
  try {
    await deleteDoc(doc(db, 'admins', e));
    return true;
  } catch (err) {
    handleFirestoreError(err, 'delete', path);
    throw err;
  }
}

async function submitPendingChange({ type, productId, productCode, productName = '', brand = '', summary = '', payload = {} }) {
  const u = auth.currentUser;
  if (!u || !hasAdminRole()) throw new Error('Admin access required to submit changes.');
  const docData = {
    type: String(type),
    productId: String(productId || '').slice(0, 120),
    productCode: String(productCode || '').slice(0, 120),
    productName: String(productName || '').slice(0, 240),
    brand: String(brand || '').slice(0, 120),
    summary: String(summary || '').slice(0, 300),
    status: 'pending',
    submittedByEmail: normEmail(u.email),
    submittedByName: String(u.displayName || u.email || '').slice(0, 120),
    submittedAt: serverTimestamp(),
    payload,
  };
  try {
    const ref = await addDoc(collection(db, 'pendingChanges'), docData);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, 'write', 'pendingChanges');
    throw err;
  }
}

async function deletePendingChange(changeId) {
  try {
    await deleteDoc(doc(db, 'pendingChanges', changeId));
    return true;
  } catch (err) {
    handleFirestoreError(err, 'delete', `pendingChanges/${changeId}`);
    throw err;
  }
}

async function markPendingStatus(changeId, status) {
  if (!currentIsOwner) throw new Error('Only the Owner Admin can approve or reject changes.');
  try {
    await setDoc(doc(db, 'pendingChanges', changeId), {
      status,
      reviewedAt: serverTimestamp(),
      reviewedBy: OWNER_EMAIL,
    }, { merge: true });
    return true;
  } catch (err) {
    handleFirestoreError(err, 'write', `pendingChanges/${changeId}`);
    throw err;
  }
}

onAuthStateChanged(auth, (user) => {
  if (unsubWorkspace) { unsubWorkspace(); unsubWorkspace = null; }
  cleanupRoleListeners();

  currentUser = user;
  currentIsOwner = isOwnerUser(user);
  currentIsEditor = false;
  lastWorkspaceExists = null;

  emitAuth();

  if (!user) return;

  ensureUserProfile(user);

  // Workspace sync for every signed-in user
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

  if (currentIsOwner) {
    startAdminsListListener();
    startPendingListener(user);
  } else if (user.emailVerified && user.email) {
    const emailLower = normEmail(user.email);
    unsubAdminDoc = onSnapshot(
      doc(db, 'admins', emailLower),
      (snap) => {
        const nextEditor = snap.exists();
        if (nextEditor !== currentIsEditor) {
          currentIsEditor = nextEditor;
          emitAuth();
          startPendingListener(user);
        }
      },
      () => {
        if (currentIsEditor) {
          currentIsEditor = false;
          emitAuth();
          startPendingListener(user);
        }
      }
    );
  }
});

window.BL_CLOUD = {
  getUser: () => currentUser,
  isOwner: () => currentIsOwner,
  isAdmin: () => hasAdminRole(),
  getAdminsList: () => latestAdminsList,
  getPendingChanges: () => latestPendingList,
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
  addAdmin,
  removeAdmin,
  submitPendingChange,
  deletePendingChange,
  approvePendingChange: (id) => markPendingStatus(id, 'approved'),
  rejectPendingChange: (id) => markPendingStatus(id, 'rejected'),
  onAuthChange(fn) {
    authListeners.push(fn);
    if (currentUser !== null || authListeners.length === 1) {
      try { fn(currentUser, hasAdminRole(), currentIsOwner); } catch {}
    }
  },
  onWorkspaceChange(fn) {
    workspaceListeners.push(fn);
  },
  onAdminsListChange(fn) {
    adminsListListeners.push(fn);
    if (currentIsOwner) { try { fn(latestAdminsList); } catch {} }
  },
  onPendingChanges(fn) {
    pendingListeners.push(fn);
    if (hasAdminRole()) { try { fn(latestPendingList); } catch {} }
  },
};

window.dispatchEvent(new CustomEvent('bl-cloud-ready'));
