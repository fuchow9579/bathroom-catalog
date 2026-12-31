/* Bathroom Collection — catalogue front-end (vanilla JS, hash routing, works from file:// and any static host) */
(() => {
  'use strict';
  const C = window.CATALOG;
  const P = C.products;
  const byId = Object.fromEntries(P.map(p => [p.id, p]));
  const app = document.getElementById('app');
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const catBySlug = Object.fromEntries(C.categories.map(c => [c.id, c]));
  const brandBySlug = Object.fromEntries(C.brands.map(b => [b.id, b]));
  // sessionStorage can throw in sandboxed viewers (e.g. embedded previews) — fall back to memory
  const store = (() => { try { sessionStorage.setItem('_t', '1'); sessionStorage.removeItem('_t'); return sessionStorage; } catch { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, removeItem: k => { delete m[k]; } }; } })();
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  // Facets shown below the Brand -> Series tree (collapsible accordions)
  const FACETS = ['Installation', 'Bowl Shape', 'Flush Type', 'Trap', 'Rough-In', 'Flush Volume', 'Width', 'Material', 'Glaze', 'WASHLET Ready'];

  /* ---------- custom image overrides (IndexedDB, works offline & handles large photos) ---------- */
  const imgOverrides = {}; // key: "photo:<id>" or "drawing:<id>" -> data URL
  const DB_NAME = 'bathroom_collection_images_v1';
  const STORE_NAME = 'overrides';
  let idbPromise = null;
  function openDB() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return idbPromise;
  }
  async function loadAllOverrides() {
    const db = await openDB();
    if (!db) return;
    await new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const st = tx.objectStore(STORE_NAME);
        const cur = st.openCursor();
        cur.onsuccess = e => {
          const c = e.target.result;
          if (c) { imgOverrides[c.key] = c.value; c.continue(); }
          else resolve();
        };
        cur.onerror = () => resolve();
      } catch { resolve(); }
    });
  }
  async function saveOverride(key, dataUrl) {
    imgOverrides[key] = dataUrl;
    const db = await openDB();
    if (!db) return;
    await new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(dataUrl, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch { resolve(); }
    });
  }
  async function deleteOverride(key) {
    delete imgOverrides[key];
    const db = await openDB();
    if (!db) return;
    await new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch { resolve(); }
    });
  }
  const withImgV = (url, v) => (!url || /^data:|^https?:/i.test(url)) ? url : `${url}${url.includes('?') ? '&' : '?'}v=${encodeURIComponent(v)}`;
  const photoOf = p => imgOverrides['photo:' + p.id] || withImgV(p.image, p.imgV || C.generated || '1');
  const drawingOf = p => imgOverrides['drawing:' + p.id] || withImgV(p.drawing, p.drwV || C.generated || '1');

  function fileToDataUrl(file, maxPx = 1400, quality = 0.86) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file'));
        img.onload = () => {
          let w = img.naturalWidth, h = img.naturalHeight;
          const scale = Math.min(1, maxPx / Math.max(w, h));
          w = Math.max(1, Math.round(w * scale));
          h = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  let toastTimer;
  function toast(msg) {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-show'), 2800);
  }

  /* ---------- Proposal Builder state (persisted in localStorage) ---------- */
  const ls = (() => {
    try { localStorage.setItem('_t', '1'); localStorage.removeItem('_t'); return localStorage; }
    catch { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; }, removeItem: k => { delete m[k]; } }; }
  })();
  const loadJSON = (k, fallback) => { try { const v = ls.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; } };
  const saveJSON = (k, v) => { try { ls.setItem(k, JSON.stringify(v)); } catch {} };

  const DEFAULT_META = {
    contact: '',
    tel: '',
    origin: '',
    supplier: 'VSC Building Products Co. Ltd',
    address: '41 Lockhart Road, East Town Building, Wan Chai',
    fax: 'N/A',
  };
  const normalizeMeta = (m) => Object.assign({}, DEFAULT_META, m || {}, {
    supplier: (m && m.supplier) ? m.supplier : DEFAULT_META.supplier,
    address: (m && m.address) ? m.address : DEFAULT_META.address,
    fax: (m && m.fax !== undefined && m.fax !== '') ? m.fax : DEFAULT_META.fax,
  });

  // Per-account storage key prefix so different Google accounts on a shared computer stay isolated
  let cloudUser = null;
  const userKey = base => cloudUser ? `bl_u_${cloudUser.uid}_${base}` : `bl_${base}`;

  let proposalIds = loadJSON('bl_proposal_ids', []).filter(id => byId[id]);
  let detailSpecs = loadJSON('bl_detailed_specs', {});
  let finishOverrides = loadJSON('bl_finish_overrides', {});
  let proposalMeta = normalizeMeta(loadJSON('bl_proposal_meta', {}));

  /* ---------- Cloud Sync (Firebase Auth + Firestore Starter Tier) ---------- */
  let cloudSaveTimer = null;
  let cloudSyncState = 'idle'; // 'idle' | 'saving' | 'saved' | 'error'
  let suppressCloudWrite = false;

  function scheduleCloudSave() {
    if (suppressCloudWrite || !window.BL_CLOUD || !window.BL_CLOUD.getUser()) return;
    cloudSyncState = 'saving';
    updateCloudStatusEls();
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = setTimeout(async () => {
      try {
        const ok = await window.BL_CLOUD.saveWorkspace({
          proposalIds,
          detailSpecs,
          finishOverrides,
          meta: proposalMeta,
        });
        cloudSyncState = ok ? 'saved' : 'idle';
      } catch {
        cloudSyncState = 'error';
      }
      updateCloudStatusEls();
    }, 500);
  }

  function updateCloudStatusEls() {
    const label = !cloudUser
      ? 'Local only · Sign in with Google to sync across devices'
      : cloudSyncState === 'saving'
        ? 'Syncing to cloud…'
        : cloudSyncState === 'error'
          ? 'Sync error · Saved locally'
          : `Synced to cloud · ${cloudUser.email || ''}`;
    const dsStatus = $('#detail-spec-status');
    if (dsStatus) dsStatus.textContent = label;
    const psBanner = $('#proposal-sync-text');
    if (psBanner) psBanner.textContent = label;
    const metaStatus = $('#meta-sync-status');
    if (metaStatus) metaStatus.textContent = label;
  }

  function renderAuthSlot() {
    const slot = $('#auth-slot');
    if (!slot) return;
    if (!cloudUser) {
      slot.innerHTML = `<button type="button" class="auth-btn" id="btn-google-signin">Sign in</button>`;
      $('#btn-google-signin').onclick = handleGoogleSignIn;
    } else {
      const initial = (cloudUser.displayName || cloudUser.email || 'U').trim().charAt(0).toUpperCase();
      const avatar = cloudUser.photoURL
        ? `<img src="${esc(cloudUser.photoURL)}" alt="" referrerpolicy="no-referrer">`
        : `<span>${esc(initial)}</span>`;
      slot.innerHTML = `<div class="auth-user">
        <span class="auth-avatar" title="${esc(cloudUser.email || '')}">${avatar}</span>
        <button type="button" class="auth-signout" id="btn-google-signout" title="Sign out (${esc(cloudUser.email || '')})">Sign out</button>
      </div>`;
      $('#btn-google-signout').onclick = handleGoogleSignOut;
    }
  }

  async function handleGoogleSignIn() {
    if (!window.BL_CLOUD) {
      toast('Cloud sign-in is loading, please try again in a second.');
      return;
    }
    try {
      const u = await window.BL_CLOUD.signIn();
      if (u) toast(`Signed in as ${u.displayName || u.email}`);
    } catch (err) {
      console.error(err);
      if (err && err.code === 'auth/unauthorized-domain') {
        toast('Domain not yet authorized in Firebase Auth.');
      } else {
        toast('Sign-in failed: ' + (err.message || err));
      }
    }
  }

  async function handleGoogleSignOut() {
    if (!window.BL_CLOUD) return;
    try {
      await window.BL_CLOUD.signOut();
      toast('Signed out');
    } catch (err) {
      toast('Sign-out failed: ' + (err.message || err));
    }
  }

  const inProposal = id => proposalIds.includes(id);
  function toggleProposal(id) {
    if (inProposal(id)) {
      proposalIds = proposalIds.filter(x => x !== id);
      saveJSON(userKey('proposal_ids'), proposalIds);
      renderNav(parseHash().parts[0], parseHash().parts[1]);
      scheduleCloudSave();
      return false;
    }
    proposalIds.push(id);
    saveJSON(userKey('proposal_ids'), proposalIds);
    renderNav(parseHash().parts[0], parseHash().parts[1]);
    scheduleCloudSave();
    return true;
  }
  const getDetailSpec = id => detailSpecs[id] || '';
  function setDetailSpec(id, val) {
    if (val.trim()) detailSpecs[id] = val;
    else delete detailSpecs[id];
    saveJSON(userKey('detailed_specs'), detailSpecs);
    scheduleCloudSave();
  }
  const getFinish = p => (finishOverrides[p.id] !== undefined ? finishOverrides[p.id] : (p.attrs && p.attrs.Colour ? p.attrs.Colour : 'Please refer to the photo'));
  function setFinish(id, val) {
    finishOverrides[id] = val;
    saveJSON(userKey('finish_overrides'), finishOverrides);
    scheduleCloudSave();
  }
  function saveProposalMeta() {
    saveJSON(userKey('proposal_meta'), proposalMeta);
    scheduleCloudSave();
  }

  /* ---------- Admin Mode & master specification overrides ---------- */
  // Owner Admin (fuchow9579@gmail.com) manages admins, approves pending changes, and pushes to GitHub.
  // Editor Admins (listed in Firestore `admins`) submit changes to `pendingChanges` for Owner approval.
  let isAdmin = false;
  let isOwnerAdmin = false;
  let adminsList = [];
  let pendingChangesList = [];
  let specOverrides = loadJSON('bl_spec_overrides', {}); // { [productId]: { name, code, brand, series, attrs } }
  let addedProducts = loadJSON('bl_added_products', []); // array of full product objects
  let deletedProductIds = loadJSON('bl_deleted_ids', []); // array of deleted product IDs
  let editingSpecsId = null;

  // Apply local Admin deletions & additions to live P / byId
  if (deletedProductIds.length) {
    const delSet = new Set(deletedProductIds);
    for (let i = P.length - 1; i >= 0; i--) {
      if (delSet.has(P[i].id)) {
        delete byId[P[i].id];
        P.splice(i, 1);
      }
    }
  }
  addedProducts.forEach(ap => {
    if (!byId[ap.id] && !deletedProductIds.includes(ap.id)) {
      P.push(ap);
      byId[ap.id] = ap;
    }
  });

  // Snapshot original product data so Admin can reset an item cleanly
  const origProducts = {};
  P.forEach(p => {
    origProducts[p.id] = {
      name: p.name, code: p.code, brand: p.brand, series: p.series, seriesGroup: p.seriesGroup,
      attrs: Object.assign({}, p.attrs),
    };
  });

  function applySpecOverride(p) {
    const ov = specOverrides[p.id];
    if (!ov) return;
    if (ov.name !== undefined) p.name = ov.name;
    if (ov.code !== undefined) p.code = ov.code;
    if (ov.brand !== undefined) p.brand = ov.brand;
    if (ov.series !== undefined) {
      p.series = ov.series || null;
      p.seriesGroup = !p.series ? null : p.series.startsWith('NEOREST') ? 'NEOREST' : p.series.startsWith('WASHLET') ? 'WASHLET' : p.series;
    }
    if (ov.attrs) p.attrs = Object.assign({}, ov.attrs);
  }
  P.forEach(applySpecOverride);

  function saveSpecOverride(p, data) {
    specOverrides[p.id] = data;
    saveJSON('bl_spec_overrides', specOverrides);
    applySpecOverride(p);
    renderAdminBar();
  }
  function resetSpecOverride(p) {
    delete specOverrides[p.id];
    saveJSON('bl_spec_overrides', specOverrides);
    const o = origProducts[p.id];
    if (o) {
      p.name = o.name; p.code = o.code; p.brand = o.brand; p.series = o.series; p.seriesGroup = o.seriesGroup;
      p.attrs = Object.assign({}, o.attrs);
    }
    renderAdminBar();
  }

  function exportCatalogJS() {
    const outCatalog = Object.assign({}, C, { products: P });
    const text = '/* Generated by Bathroom Library Admin Mode */\nwindow.CATALOG = ' + JSON.stringify(outCatalog, null, 1) + ';\n';
    const blob = new Blob([text], { type: 'application/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'catalog.js';
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
    toast('Downloaded catalog.js — replace data/catalog.js on GitHub to publish');
  }

  async function clearAllLocalOverrides() {
    specOverrides = {};
    addedProducts = [];
    deletedProductIds = [];
    saveJSON('bl_spec_overrides', {});
    saveJSON('bl_added_products', []);
    saveJSON('bl_deleted_ids', []);
    const keys = Object.keys(imgOverrides);
    for (const k of keys) await deleteOverride(k);
  }

  function openGitHubTokenModal(onSaved) {
    let modal = $('#gh-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'gh-modal';
      modal.className = 'gh-modal';
      document.body.appendChild(modal);
    }
    const existing = ls.getItem('bl_github_token') || '';
    const repoCfg = Object.assign({ owner: 'fuchow9579', repo: 'bathroom-catalog', branch: 'main' }, loadJSON('bl_github_repo', {}));
    modal.innerHTML = `<div class="gh-modal__card" role="dialog" aria-modal="true" aria-labelledby="gh-modal-title">
      <h3 id="gh-modal-title">GitHub Sync Settings</h3>
      <p class="gh-modal__desc">Save a GitHub <strong>Fine-grained Personal Access Token</strong> (scoped only to <code>${esc(repoCfg.owner)}/${esc(repoCfg.repo)}</code> with <strong>Contents: Read &amp; write</strong>). It stays only in this browser.</p>
      <div class="gh-modal__grid">
        <label class="field"><span>OWNER</span><input type="text" id="gh-owner" value="${esc(repoCfg.owner)}"></label>
        <label class="field"><span>REPOSITORY</span><input type="text" id="gh-repo" value="${esc(repoCfg.repo)}"></label>
        <label class="field"><span>BRANCH</span><input type="text" id="gh-branch" value="${esc(repoCfg.branch)}"></label>
        <label class="field field--full"><span>GITHUB TOKEN (PAT)</span><input type="password" id="gh-token" value="${esc(existing)}" placeholder="github_pat_... or ghp_..." autocomplete="off"></label>
      </div>
      <div class="gh-modal__actions">
        ${existing ? `<button type="button" class="img-btn img-btn--ghost" id="gh-token-clear">Remove token</button>` : ''}
        <span style="margin-left:auto;display:flex;gap:8px">
          <button type="button" class="img-btn img-btn--ghost" id="gh-modal-cancel">Cancel</button>
          <button type="button" class="btn-primary" id="gh-modal-save" style="height:34px;padding:0 16px;font-size:13px">Save &amp; continue</button>
        </span>
      </div>
    </div>`;
    modal.hidden = false;
    $('#gh-modal-cancel').onclick = () => { modal.hidden = true; };
    $('#gh-token-clear')?.addEventListener('click', () => {
      ls.removeItem('bl_github_token');
      modal.hidden = true;
      renderAdminBar();
      toast('GitHub token removed from this browser');
    });
    $('#gh-modal-save').onclick = () => {
      const tok = $('#gh-token').value.trim();
      const nextRepo = {
        owner: $('#gh-owner').value.trim() || 'fuchow9579',
        repo: $('#gh-repo').value.trim() || 'bathroom-catalog',
        branch: $('#gh-branch').value.trim() || 'main',
      };
      if (!tok) { toast('Please paste your GitHub Token'); return; }
      ls.setItem('bl_github_token', tok);
      saveJSON('bl_github_repo', nextRepo);
      modal.hidden = true;
      renderAdminBar();
      toast('GitHub settings saved in this browser');
      if (typeof onSaved === 'function') onSaved();
    };
  }

  function openAddProductModal() {
    let modal = $('#add-prod-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'add-prod-modal';
      modal.className = 'gh-modal';
      document.body.appendChild(modal);
    }
    const { parts, q } = parseHash();
    const curCat = parts[0] === 'c' && catBySlug[parts[1]] ? catBySlug[parts[1]] : C.categories[0];
    const curTypeSlug = q.get('type');
    const curType = curCat.types.find(t => t.id === curTypeSlug)?.name || curCat.types[0]?.name || '';
    const brandNames = [...new Set(C.brands.map(b => b.name).concat(P.map(p => p.brand)))].sort();

    modal.innerHTML = `<div class="gh-modal__card gh-modal__card--wide" role="dialog" aria-modal="true" aria-labelledby="add-prod-title">
      <h3 id="add-prod-title">Add New Product</h3>
      <p class="gh-modal__desc">Creates a new product following the exact catalogue format. Push to GitHub when ready to publish.</p>
      <form id="add-prod-form" class="add-prod-form">
        <div class="spec-editor__grid">
          <label class="field">
            <span>BRAND</span>
            <input type="text" name="brand" list="brand-options" value="${esc(brandNames[0] || 'TOTO')}" required>
            <datalist id="brand-options">${brandNames.map(b => `<option value="${esc(b)}">`).join('')}</datalist>
          </label>
          <label class="field">
            <span>SERIES (OPTIONAL)</span>
            <input type="text" name="series" placeholder="e.g. NEOREST LS">
          </label>
          <label class="field">
            <span>CATEGORY</span>
            <select name="category" id="add-prod-cat">
              ${C.categories.map(c => `<option value="${esc(c.name)}" ${c.name === curCat.name ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span>TYPE</span>
            <select name="type" id="add-prod-type"></select>
          </label>
          <label class="field">
            <span>MODEL NO. *</span>
            <input type="text" name="code" placeholder="e.g. CW822RA" required>
          </label>
          <label class="field">
            <span>ORIGIN</span>
            <input type="text" name="origin" placeholder="e.g. Japan / PRC">
          </label>
          <label class="field field--full">
            <span>DESCRIPTION / NAME *</span>
            <input type="text" name="name" placeholder="e.g. Elongated Tornado Flush Wall Hung Toilet" required>
          </label>
          <label class="field">
            <span>SIZE (MM)</span>
            <input type="text" name="size" placeholder="e.g. 540 x 380 x 340mm">
          </label>
          <label class="field">
            <span>COLOUR / FINISH</span>
            <input type="text" name="colour" placeholder="e.g. White">
          </label>
          <label class="field">
            <span>PRODUCT PHOTO (OPTIONAL)</span>
            <input type="file" name="photo" accept="image/*">
          </label>
          <label class="field">
            <span>TECHNICAL DRAWING (OPTIONAL)</span>
            <input type="file" name="drawing" accept="image/*">
          </label>
        </div>
        <div class="gh-modal__actions">
          <span style="margin-left:auto;display:flex;gap:8px">
            <button type="button" class="img-btn img-btn--ghost" id="add-prod-cancel">Cancel</button>
            <button type="submit" class="btn-primary" style="height:34px;padding:0 16px;font-size:13px">Add product</button>
          </span>
        </div>
      </form>
    </div>`;
    modal.hidden = false;

    const catSel = $('#add-prod-cat');
    const typeSel = $('#add-prod-type');
    const fillTypes = (preferType) => {
      const c = C.categories.find(x => x.name === catSel.value) || C.categories[0];
      typeSel.innerHTML = c.types.map(t => `<option value="${esc(t.name)}" ${t.name === preferType ? 'selected' : ''}>${esc(t.name)}</option>`).join('');
    };
    fillTypes(curType);
    catSel.addEventListener('change', () => fillTypes(''));

    $('#add-prod-cancel').onclick = () => { modal.hidden = true; };
    $('#add-prod-form').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target;
      const brand = f.elements.brand.value.trim() || 'TOTO';
      const code = f.elements.code.value.trim();
      const name = f.elements.name.value.trim();
      if (!code || !name) return;

      let id = slug(`${brand}-${code}`);
      let n = 2;
      while (byId[id]) { id = slug(`${brand}-${code}-${n++}`); }

      const series = f.elements.series.value.trim() || null;
      const seriesGroup = !series ? null : series.startsWith('NEOREST') ? 'NEOREST' : series.startsWith('WASHLET') ? 'WASHLET' : series;
      const attrs = {};
      if (f.elements.origin.value.trim()) attrs.Origin = f.elements.origin.value.trim();
      if (f.elements.size.value.trim()) attrs.Size = f.elements.size.value.trim();
      if (f.elements.colour.value.trim()) attrs.Colour = f.elements.colour.value.trim();

      const newProd = {
        id,
        brand,
        code,
        name,
        category: f.elements.category.value,
        type: f.elements.type.value,
        series,
        seriesGroup,
        specs: Object.values(attrs),
        attrs,
        image: null,
        source: 'Admin added',
      };

      const photoFile = f.elements.photo.files && f.elements.photo.files[0];
      const drawingFile = f.elements.drawing.files && f.elements.drawing.files[0];

      if (!isOwnerAdmin) {
        const submitBtn = f.querySelector('button[type="submit"]');
        if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Submitting…'; }
        try {
          const payload = { product: newProd };
          if (photoFile) payload.photoDataUrl = await compressForCloud(photoFile, 900, 0.72);
          if (drawingFile) payload.drawingDataUrl = await compressForCloud(drawingFile, 1100, 0.74);
          const approxBytes = JSON.stringify(payload).length;
          if (approxBytes > 920000) {
            throw new Error('Attached images are too large for the approval queue (max ~900 KB combined). Try smaller images or attach one at a time.');
          }
          await window.BL_CLOUD.submitPendingChange({
            type: 'add_product',
            productId: id,
            productCode: code,
            productName: name,
            brand,
            summary: `Add ${brand} ${code} (${newProd.type})`,
            payload,
          });
          modal.hidden = true;
          toast(`Submitted "${code}" for Owner approval`);
        } catch (err) {
          alert('Submission failed:\n' + (err.message || err));
          if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Add product'; }
        }
        return;
      }

      if (photoFile) {
        const dataUrl = await fileToDataUrl(photoFile, 1400, 0.86);
        await saveOverride('photo:' + id, dataUrl);
      }
      if (drawingFile) {
        const dataUrl = await fileToDataUrl(drawingFile, 1600, 0.88);
        await saveOverride('drawing:' + id, dataUrl);
      }

      P.push(newProd);
      byId[id] = newProd;
      addedProducts.push(newProd);
      saveJSON('bl_added_products', addedProducts);
      if (!C.brands.some(b => b.name.toLowerCase() === brand.toLowerCase())) {
        C.brands.push({ id: slug(brand), name: brand, country: '', blurb: `${brand} sanitaryware collection.` });
      }

      modal.hidden = true;
      renderAdminBar();
      location.hash = `#/p/${id}`;
      toast(`Added ${code} (click Push to GitHub to publish)`);
    });
  }

  async function compressForCloud(file, maxDim = 1000, quality = 0.76) {
    let dataUrl = await fileToDataUrl(file, maxDim, quality);
    if (dataUrl.length > 420000) {
      dataUrl = await fileToDataUrl(file, Math.round(maxDim * 0.75), 0.65);
    }
    if (dataUrl.length > 820000) {
      throw new Error('Image is still too large for Firestore approval queue (>820 KB). Please use a smaller image.');
    }
    return dataUrl;
  }

  function formatChangeType(t) {
    const map = {
      add_product: { label: '+ Add', cls: 'pending-badge--add' },
      delete_product: { label: '− Delete', cls: 'pending-badge--del' },
      edit_specs: { label: 'Specs', cls: 'pending-badge--edit' },
      replace_photo: { label: 'Photo', cls: 'pending-badge--img' },
      replace_drawing: { label: 'Drawing', cls: 'pending-badge--img' },
    };
    return map[t] || { label: t, cls: '' };
  }

  async function applyApprovedChange(item) {
    const pl = item.payload || {};
    if (item.type === 'add_product' && pl.product) {
      const np = Object.assign({}, pl.product);
      if (pl.photoDataUrl) await saveOverride('photo:' + np.id, pl.photoDataUrl);
      if (pl.drawingDataUrl) await saveOverride('drawing:' + np.id, pl.drawingDataUrl);
      if (!byId[np.id]) {
        P.push(np);
        byId[np.id] = np;
      }
      if (!addedProducts.some(x => x.id === np.id)) {
        addedProducts.push(np);
        saveJSON('bl_added_products', addedProducts);
      }
      if (!C.brands.some(b => b.name.toLowerCase() === String(np.brand || '').toLowerCase())) {
        C.brands.push({ id: slug(np.brand), name: np.brand, country: '', blurb: `${np.brand} sanitaryware collection.` });
      }
    } else if (item.type === 'delete_product') {
      const pid = item.productId;
      const idx = P.findIndex(x => x.id === pid);
      if (idx >= 0) P.splice(idx, 1);
      delete byId[pid];
      const wasAdded = addedProducts.some(x => x.id === pid);
      if (wasAdded) {
        addedProducts = addedProducts.filter(x => x.id !== pid);
        saveJSON('bl_added_products', addedProducts);
      } else if (!deletedProductIds.includes(pid)) {
        deletedProductIds.push(pid);
        saveJSON('bl_deleted_ids', deletedProductIds);
      }
      if (specOverrides[pid]) { delete specOverrides[pid]; saveJSON('bl_spec_overrides', specOverrides); }
      await deleteOverride('photo:' + pid);
      await deleteOverride('drawing:' + pid);
    } else if (item.type === 'edit_specs' && pl.spec) {
      const p = byId[item.productId];
      if (p) saveSpecOverride(p, pl.spec);
    } else if (item.type === 'replace_photo' && pl.dataUrl) {
      await saveOverride('photo:' + item.productId, pl.dataUrl);
    } else if (item.type === 'replace_drawing' && pl.dataUrl) {
      await saveOverride('drawing:' + item.productId, pl.dataUrl);
    }
  }

  function openManageAdminsModal() {
    if (!isOwnerAdmin || !window.BL_CLOUD) return;
    let modal = $('#manage-admins-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'manage-admins-modal';
      modal.className = 'gh-modal';
      modal.hidden = true;
      document.body.appendChild(modal);
      modal.addEventListener('click', e => { if (e.target === modal) modal.hidden = true; });
    }
    const draw = () => {
      const rows = adminsList.length
        ? adminsList.map(a => `<div class="admin-list-row">
            <div>
              <strong>${esc(a.email)}</strong>
              ${a.note ? `<span class="muted" style="font-size:12.5px;margin-left:8px">${esc(a.note)}</span>` : ''}
            </div>
            <button type="button" class="img-btn img-btn--danger" data-rm-admin="${esc(a.email)}" style="height:28px;font-size:12px;padding:0 10px">Remove</button>
          </div>`).join('')
        : `<p class="muted" style="font-size:13px;margin:8px 0">No additional admins added yet. Add a colleague's Google email below.</p>`;
      modal.innerHTML = `<div class="gh-modal__card" style="max-width:520px">
        <h3>Manage Admins</h3>
        <p class="muted" style="font-size:13px;line-height:1.5;margin:6px 0 14px">
          Admins listed here can sign in with Google to <strong>submit</strong> Add/Delete product, spec edits, and photo/drawing updates. Changes wait in <strong>Approvals</strong> until you approve and push to GitHub.
        </p>
        <div class="admin-list">${rows}</div>
        <form id="add-admin-form" class="add-admin-form">
          <input type="email" name="email" placeholder="Colleague's Google email" required>
          <input type="text" name="note" placeholder="Name / note (optional)">
          <button type="submit" class="btn-primary" style="height:36px;padding:0 16px;font-size:13px">Add Admin</button>
        </form>
        <div class="gh-modal__actions">
          <span style="margin-left:auto">
            <button type="button" class="img-btn img-btn--ghost" id="manage-admins-close">Close</button>
          </span>
        </div>
      </div>`;
      $('#manage-admins-close').onclick = () => { modal.hidden = true; };
      modal.querySelectorAll('[data-rm-admin]').forEach(btn => btn.onclick = async () => {
        const em = btn.dataset.rmAdmin;
        if (!confirm(`Remove Admin access for ${em}?`)) return;
        try {
          await window.BL_CLOUD.removeAdmin(em);
          toast(`Removed Admin: ${em}`);
        } catch (err) {
          alert('Failed to remove admin:\n' + err.message);
        }
      });
      $('#add-admin-form').onsubmit = async e => {
        e.preventDefault();
        const em = e.target.elements.email.value.trim();
        const note = e.target.elements.note.value.trim();
        try {
          await window.BL_CLOUD.addAdmin(em, note);
          toast(`Added Admin: ${em}`);
          e.target.reset();
        } catch (err) {
          alert('Failed to add admin:\n' + err.message);
        }
      };
    };
    draw();
    modal.hidden = false;
    modal._redraw = draw;
  }

  function openApprovalsModal() {
    if (!isOwnerAdmin || !window.BL_CLOUD) return;
    let modal = $('#approvals-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'approvals-modal';
      modal.className = 'gh-modal';
      modal.hidden = true;
      document.body.appendChild(modal);
      modal.addEventListener('click', e => { if (e.target === modal) modal.hidden = true; });
    }
    const draw = () => {
      const items = pendingChangesList.filter(x => x.status === 'pending');
      const body = items.length
        ? items.map(item => {
            const badge = formatChangeType(item.type);
            const pl = item.payload || {};
            const preview = pl.dataUrl || pl.photoDataUrl || '';
            const drwPreview = pl.drawingDataUrl || '';
            return `<div class="approval-item">
              <div class="approval-item__head">
                <span class="pending-badge ${badge.cls}">${esc(badge.label)}</span>
                <strong>${esc(item.brand || '')} ${esc(item.productCode)}</strong>
                <span class="muted" style="font-size:12px">by ${esc(item.submittedByName || item.submittedByEmail)}</span>
              </div>
              <div class="approval-item__summary">${esc(item.summary || item.productName || '')}</div>
              ${preview || drwPreview ? `<div class="approval-item__previews">
                ${preview ? `<img src="${esc(preview)}" alt="Preview">` : ''}
                ${drwPreview ? `<img src="${esc(drwPreview)}" alt="Drawing preview">` : ''}
              </div>` : ''}
              <div class="approval-item__actions">
                <button type="button" class="img-btn img-btn--danger" data-reject="${esc(item.id)}" style="height:30px;font-size:12.5px">Reject</button>
                <button type="button" class="btn-primary" data-approve="${esc(item.id)}" style="height:30px;padding:0 14px;font-size:12.5px">Approve</button>
              </div>
            </div>`;
          }).join('')
        : `<p class="muted" style="font-size:13.5px;margin:14px 0">No pending submissions right now.</p>`;
      modal.innerHTML = `<div class="gh-modal__card" style="max-width:600px;max-height:86vh;overflow:auto">
        <h3>Pending Approvals (${items.length})</h3>
        <p class="muted" style="font-size:13px;margin:4px 0 14px">
          Approving applies the change to your staging list. Click <strong>Push to GitHub</strong> in the Owner bar when ready to publish live.
        </p>
        <div class="approval-list">${body}</div>
        <div class="gh-modal__actions">
          <span style="margin-left:auto">
            <button type="button" class="img-btn img-btn--ghost" id="approvals-close">Close</button>
          </span>
        </div>
      </div>`;
      $('#approvals-close').onclick = () => { modal.hidden = true; };
      modal.querySelectorAll('[data-approve]').forEach(btn => btn.onclick = async () => {
        const item = items.find(x => x.id === btn.dataset.approve);
        if (!item) return;
        btn.disabled = true; btn.textContent = 'Applying…';
        try {
          await applyApprovedChange(item);
          await window.BL_CLOUD.approvePendingChange(item.id);
          renderAdminBar();
          render();
          toast(`Approved ${item.productCode} — click Push to GitHub to publish`);
        } catch (err) {
          alert('Approve failed:\n' + err.message);
          btn.disabled = false; btn.textContent = 'Approve';
        }
      });
      modal.querySelectorAll('[data-reject]').forEach(btn => btn.onclick = async () => {
        const item = items.find(x => x.id === btn.dataset.reject);
        if (!item) return;
        if (!confirm(`Reject submission for ${item.productCode}?`)) return;
        try {
          await window.BL_CLOUD.rejectPendingChange(item.id);
          toast(`Rejected ${item.productCode}`);
        } catch (err) {
          alert('Reject failed:\n' + err.message);
        }
      });
    };
    draw();
    modal.hidden = false;
    modal._redraw = draw;
  }

  function openMySubmissionsModal() {
    if (!isAdmin || isOwnerAdmin || !window.BL_CLOUD) return;
    let modal = $('#my-subs-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'my-subs-modal';
      modal.className = 'gh-modal';
      modal.hidden = true;
      document.body.appendChild(modal);
      modal.addEventListener('click', e => { if (e.target === modal) modal.hidden = true; });
    }
    const draw = () => {
      const items = pendingChangesList;
      const body = items.length
        ? items.map(item => {
            const badge = formatChangeType(item.type);
            const stCls = item.status === 'approved' ? 'sub-st--ok' : item.status === 'rejected' ? 'sub-st--rej' : 'sub-st--wait';
            return `<div class="approval-item">
              <div class="approval-item__head">
                <span class="pending-badge ${badge.cls}">${esc(badge.label)}</span>
                <strong>${esc(item.brand || '')} ${esc(item.productCode)}</strong>
                <span class="sub-st ${stCls}">${esc(item.status)}</span>
              </div>
              <div class="approval-item__summary">${esc(item.summary || item.productName || '')}</div>
              ${item.status === 'pending' ? `<div class="approval-item__actions">
                <button type="button" class="img-btn img-btn--ghost" data-cancel-sub="${esc(item.id)}" style="height:28px;font-size:12px">Withdraw</button>
              </div>` : ''}
            </div>`;
          }).join('')
        : `<p class="muted" style="font-size:13.5px;margin:14px 0">You haven't submitted any changes yet.</p>`;
      modal.innerHTML = `<div class="gh-modal__card" style="max-width:540px;max-height:85vh;overflow:auto">
        <h3>My Submissions (${items.length})</h3>
        <div class="approval-list">${body}</div>
        <div class="gh-modal__actions">
          <span style="margin-left:auto">
            <button type="button" class="img-btn img-btn--ghost" id="my-subs-close">Close</button>
          </span>
        </div>
      </div>`;
      $('#my-subs-close').onclick = () => { modal.hidden = true; };
      modal.querySelectorAll('[data-cancel-sub]').forEach(btn => btn.onclick = async () => {
        if (!confirm('Withdraw this pending submission?')) return;
        try {
          await window.BL_CLOUD.deletePendingChange(btn.dataset.cancelSub);
          toast('Submission withdrawn');
        } catch (err) {
          alert('Failed to withdraw:\n' + err.message);
        }
      });
    };
    draw();
    modal.hidden = false;
    modal._redraw = draw;
  }

  let isSyncingGitHub = false;
  async function runGitHubPush() {
    if (isSyncingGitHub) return;
    const totalPending = Object.keys(specOverrides).length + Object.keys(imgOverrides).length + addedProducts.length + deletedProductIds.length;
    if (!totalPending) { toast('No pending changes to push'); return; }
    const token = ls.getItem('bl_github_token');
    if (!token) { openGitHubTokenModal(runGitHubPush); return; }
    const repoCfg = Object.assign({ owner: 'fuchow9579', repo: 'bathroom-catalog', branch: 'main' }, loadJSON('bl_github_repo', {}));
    if (!confirm(`Push ${totalPending} change${totalPending === 1 ? '' : 's'} to ${repoCfg.owner}/${repoCfg.repo} (${repoCfg.branch}) in ONE commit?\n\nGitHub Pages will update automatically in ~30–60 seconds.`)) return;

    isSyncingGitHub = true;
    const btn = $('#admin-push-gh');
    const lbl = $('#admin-bar-label');
    if (btn) btn.disabled = true;
    try {
      const res = await window.pushChangesToGitHub({
        token,
        owner: repoCfg.owner,
        repo: repoCfg.repo,
        branch: repoCfg.branch,
        catalog: C,
        products: P,
        imgOverrides,
        specOverrides,
        addedCount: addedProducts.length,
        deletedCount: deletedProductIds.length,
        onProgress: msg => { if (lbl) lbl.innerHTML = `<strong>Admin Mode</strong> · ${esc(msg)}`; },
      });
      await clearAllLocalOverrides();
      isSyncingGitHub = false;
      renderAdminBar();
      toast(`Pushed ${res.summary} to GitHub! Live site updates in ~30–60s.`);
    } catch (err) {
      isSyncingGitHub = false;
      renderAdminBar();
      alert('GitHub Sync failed:\n' + err.message);
      console.error(err);
    }
  }

  function renderAdminBar() {
    const footBtn = $('#btn-admin-toggle');
    if (footBtn) footBtn.textContent = isOwnerAdmin ? 'Owner Mode (Active)' : isAdmin ? 'Editor Mode (Active)' : 'Admin Sign In';
    let bar = $('#admin-bar');
    if (!isAdmin) {
      if (bar) bar.remove();
      return;
    }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'admin-bar';
      bar.className = 'admin-bar';
      document.body.appendChild(bar);
    }

    if (!isOwnerAdmin) {
      const pendingMine = pendingChangesList.filter(x => x.status === 'pending').length;
      bar.innerHTML = `<div class="admin-bar__inner">
        <span class="admin-bar__label" id="admin-bar-label"><strong>Editor Mode</strong> · ${pendingMine ? `${pendingMine} awaiting approval` : 'Changes submit for Owner approval'}</span>
        <div class="admin-bar__actions">
          <button type="button" class="admin-bar__btn" id="admin-add-product">+ Add product</button>
          <button type="button" class="admin-bar__btn admin-bar__btn--primary" id="admin-my-subs">My submissions${pendingChangesList.length ? ` (${pendingChangesList.length})` : ''}</button>
          <button type="button" class="admin-bar__btn admin-bar__btn--exit" id="admin-exit">Sign Out</button>
        </div>
      </div>`;
      $('#admin-add-product').onclick = openAddProductModal;
      $('#admin-my-subs').onclick = openMySubmissionsModal;
      $('#admin-exit').onclick = handleGoogleSignOut;
      return;
    }

    const nSpec = Object.keys(specOverrides).length;
    const nImg = Object.keys(imgOverrides).length;
    const nAdd = addedProducts.length;
    const nDel = deletedProductIds.length;
    const nTotal = nSpec + nImg + nAdd + nDel;
    const nPending = pendingChangesList.filter(x => x.status === 'pending').length;
    const hasToken = !!ls.getItem('bl_github_token');
    const parts = [];
    if (nAdd) parts.push(`+${nAdd} new`);
    if (nDel) parts.push(`-${nDel} del`);
    if (nSpec) parts.push(`${nSpec} spec`);
    if (nImg) parts.push(`${nImg} img`);
    const summary = nTotal ? `${nTotal} staged (${parts.join(' · ')})` : 'No staged changes';
    bar.innerHTML = `<div class="admin-bar__inner">
      <span class="admin-bar__label" id="admin-bar-label"><strong>Owner Mode</strong> · ${esc(summary)}</span>
      <div class="admin-bar__actions">
        <button type="button" class="admin-bar__btn ${nPending ? 'admin-bar__btn--alert' : ''}" id="admin-approvals">Approvals${nPending ? ` (${nPending})` : ''}</button>
        <button type="button" class="admin-bar__btn" id="admin-manage-admins">Admins</button>
        <button type="button" class="admin-bar__btn" id="admin-add-product">+ Add product</button>
        <button type="button" class="admin-bar__btn admin-bar__btn--primary" id="admin-push-gh" ${nTotal && !isSyncingGitHub ? '' : 'disabled'}>Push to GitHub${nTotal ? ` (${nTotal})` : ''}</button>
        <button type="button" class="admin-bar__btn" id="admin-export-zip" ${nTotal ? '' : 'disabled'}>Export ZIP</button>
        <button type="button" class="admin-bar__btn" id="admin-gh-settings">${hasToken ? 'Token ✓' : 'GitHub Token'}</button>
        <button type="button" class="admin-bar__btn admin-bar__btn--exit" id="admin-exit">Sign Out</button>
      </div>
    </div>`;
    $('#admin-approvals').onclick = openApprovalsModal;
    $('#admin-manage-admins').onclick = openManageAdminsModal;
    $('#admin-add-product').onclick = openAddProductModal;
    $('#admin-push-gh').onclick = runGitHubPush;
    $('#admin-export-zip').onclick = async () => {
      try {
        const res = await window.exportChangesZip({
          catalog: C, products: P, imgOverrides, specOverrides,
          addedCount: addedProducts.length, deletedCount: deletedProductIds.length,
        });
        toast(`Exported ${res.fileName} (${res.summary})`);
      } catch (err) {
        toast('ZIP export failed: ' + err.message);
      }
    };
    $('#admin-gh-settings').onclick = () => openGitHubTokenModal();
    $('#admin-exit').onclick = handleGoogleSignOut;
  }

  function promptAdminToggle() {
    if (isAdmin) {
      toast('Signed in as Admin');
      return;
    }
    if (cloudUser) {
      toast('Only the admin Google account can edit official specs & images.');
      return;
    }
    handleGoogleSignIn();
  }

  /* ---------- UI state (persisted across re-renders) ---------- */
  let keepScroll = false;
  let drawerOpen = false;
  const expandedBrands = new Set();     // e.g. "TOTO"
  const expandedGroups = new Set();     // e.g. "TOTO::NEOREST"
  const openFacets = new Set(['Installation', 'Bowl Shape', 'Flush Type', 'Width']); // secondary open by default
  let brandFilterText = '';

  /* ---------- routing ---------- */
  function parseHash() {
    const h = location.hash.replace(/^#/, '') || '/';
    const [path, qs] = h.split('?');
    return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(qs || '') };
  }
  function go(path, q) {
    const s = q && [...q.keys()].length ? `?${q.toString()}` : '';
    location.hash = `${path}${s}`;
  }

  function render() {
    const { parts, q } = parseHash();
    const [a, b] = parts;
    let title = 'Bathroom Collection';
    if (!a) { renderHome(); }
    else if (a === 'c' && catBySlug[b]) { renderCategory(catBySlug[b], q); title = `${catBySlug[b].name} — ${title}`; }
    else if (a === 'brand' && brandBySlug[b]) { renderBrand(brandBySlug[b], q); title = `${brandBySlug[b].name} — ${title}`; }
    else if (a === 'search') { renderSearch(q); title = `Search — ${title}`; }
    else if (a === 'proposal') { renderProposal(); title = `Specifications builder — ${title}`; }
    else if (a === 'p' && byId[b]) { renderProduct(byId[b]); title = `${byId[b].brand} ${byId[b].code} — ${title}`; }
    else { app.innerHTML = `<div class="wrap empty"><b>Page not found</b><a href="#/">Back to catalogue</a></div>`; }
    document.title = title;
    renderNav(a, b);
    if (a !== 'search') $('#search-input').value = '';
  }

  function renderNav(a, b) {
    const countBadge = proposalIds.length ? `<span class="nav-badge">${proposalIds.length}</span>` : '';
    $('#mainnav').innerHTML = C.categories.map(c =>
      `<a id="nav-${c.id}" href="#/c/${c.id}" class="${a === 'c' && b === c.id ? 'is-active' : ''}">${esc(c.name)}</a>`).join('') +
      `<a id="nav-brands" href="#/" data-scroll="brands" class="${a === 'brand' ? 'is-active' : ''}">Brands</a>` +
      `<a id="nav-proposal" href="#/proposal" class="nav-proposal ${a === 'proposal' ? 'is-active' : ''}">Specifications builder${countBadge}</a>`;
  }

  /* ---------- shared pieces ---------- */
  const keySpec = p => p.attrs.Size || [p.attrs['Flush Volume'], p.attrs['Trap'] && `${p.attrs.Trap} ${p.attrs['Rough-In'] || ''}`].filter(Boolean).join(' · ') || p.attrs['Installation'] || '';

  function card(p) {
    const src = photoOf(p);
    const seriesLabel = p.seriesGroup && p.seriesGroup !== p.series
      ? `${p.seriesGroup} · ${p.series}`
      : p.series;
    const series = seriesLabel ? ` · <em>${esc(seriesLabel)}</em>` : '';
    return `<a class="card" href="#/p/${p.id}" id="card-${p.id}">
      <div class="card__img">${src ? `<img loading="lazy" src="${esc(src)}" alt="${esc(p.brand + ' ' + p.code)}">` : ''}</div>
      <div class="card__meta">
        <span class="card__eyebrow">${esc(p.brand)}${series}</span>
        <span class="card__code">${esc(p.code)}</span>
        <span class="card__name">${esc(p.name)}</span>
        <span class="card__spec">${esc(keySpec(p))}</span>
      </div></a>`;
  }
  const grid = items => `<div class="grid">${items.map(card).join('')}</div>`;

  const typeOrder = (cat, t) => { const c = C.categories.find(x => x.name === cat); return c ? c.types.findIndex(x => x.name === t) : 99; };
  const sortItems = (items, sortMode = 'default') => items.slice().sort((x, y) => {
    if (sortMode === 'model') return x.code.localeCompare(y.code);
    if (sortMode === 'brand') return x.brand.localeCompare(y.brand) || x.code.localeCompare(y.code);
    return (x.seriesGroup || '~').localeCompare(y.seriesGroup || '~') || (x.series || '~').localeCompare(y.series || '~') || 0;
  });

  function grouped(items, outer, inner, blurbs = {}, sortMode = 'default') {
    const groups = new Map();
    items.forEach(p => { const k = outer(p); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); });
    return [...groups.entries()].map(([k, arr]) => {
      const subs = new Map();
      arr.forEach(p => { const s = inner(p); if (!subs.has(s)) subs.set(s, []); subs.get(s).push(p); });
      const multi = subs.size > 1 || inner === brandOf;
      return `<section class="group" id="group-${slug(k)}">
        <div class="group__head"><h2>${esc(k)}</h2><span class="n">${plural(arr.length, 'product')}</span>${blurbs[k] ? `<p>${esc(blurbs[k])}</p>` : ''}</div>
        ${[...subs.entries()].map(([s, list]) => `<div class="subgroup">${multi ? `<div class="subgroup__head">${esc(s)}</div>` : ''}${grid(sortItems(list, sortMode))}</div>`).join('')}
      </section>`;
    }).join('');
  }
  const brandOf = p => p.brand;

  /* ---------- home ---------- */
  function renderHome() {
    const pick = { 'toilets': 'toto-cw920hk-sw920hk', 'basins': 'toto-lw1617cwh', 'bathtubs': 'toto-pjy1814hpwe-gw' };
    app.innerHTML = `<div class="wrap">
      <section class="hero">
        <h1>Bathroom Collection</h1>
        <p>Toilets, basins and bathtubs from leading brands — organised by type, brand and series, with full specifications.</p>
        <div class="hero__stats"><span><b>${P.length}</b>Products</span><span><b>${C.brands.length}</b>${C.brands.length === 1 ? 'Brand' : 'Brands'}</span><span><b>${C.categories.length}</b>Categories</span></div>
      </section>
      <div class="cat-grid">
        ${C.categories.map(c => {
          const n = P.filter(p => p.category === c.name).length;
          const img = (byId[pick[c.id]] && photoOf(byId[pick[c.id]])) || (P.find(p => p.category === c.name) && photoOf(P.find(p => p.category === c.name)));
          return `<article class="cat-card" id="cat-${c.id}">
            <h3><a class="cat-card__link" href="#/c/${c.id}">${esc(c.name)}</a></h3><span class="count">${plural(n, 'product')}</span>
            <ul>${c.types.map(t => `<li><a href="#/c/${c.id}?type=${t.id}">${esc(t.name)}</a></li>`).join('')}</ul>
            <div class="cat-card__img"><img src="${esc(img)}" alt=""></div></article>`;
        }).join('')}
      </div>
      <div class="section-head" id="brands"><h2>Brands</h2><span class="muted" style="font-size:13px">${plural(C.brands.length, 'brand')}</span></div>
      <div class="brand-grid">
        ${C.brands.map(b => `<a class="brand-card" id="brand-${b.id}" href="#/brand/${b.id}">
            <span class="brand-card__name">${esc(b.name)}</span><p>${esc(b.blurb)}</p>
            <div class="brand-card__cats">${C.categories.map(c => {
              const cn = P.filter(p => p.brand === b.name && p.category === c.name).length;
              return cn ? `<span>${esc(c.name)} ${cn}</span>` : '';
            }).join('')}</div>
            <span class="count">${plural(P.filter(p => p.brand === b.name).length, 'product')}</span></a>`).join('')}
        <div class="brand-card is-soon">More brands coming soon</div>
      </div>
    </div>`;
    if (store.getItem('scrollBrands')) { store.removeItem('scrollBrands'); $('#brands').scrollIntoView(); }
    else window.scrollTo(0, 0);
  }

  /* ---------- filtering ---------- */
  const getSet = (q, k) => new Set((q.get('f.' + k) || '').split('|').filter(Boolean));
  function setSet(q, k, set) {
    set.size ? q.set('f.' + k, [...set].join('|')) : q.delete('f.' + k);
  }

  function applyFilters(items, q) {
    const selB = getSet(q, 'Brand');
    const selG = getSet(q, 'SeriesGroup');
    const selS = getSet(q, 'Series');
    return items.filter(p => {
      // Brand filter (OR within Brand)
      if (selB.size && !selB.has(p.brand)) return false;
      // Series hierarchy filter (OR across selected SeriesGroup + specific Series)
      if (selG.size || selS.size) {
        const matchG = p.seriesGroup && selG.has(p.seriesGroup);
        const matchS = p.series && selS.has(p.series);
        if (!matchG && !matchS) return false;
      }
      for (const [k, v] of q.entries()) {
        if (!k.startsWith('f.')) continue;
        const key = k.slice(2);
        if (key === 'Brand' || key === 'SeriesGroup' || key === 'Series') continue;
        const vals = v.split('|');
        if (!vals.includes(p.attrs[key])) return false;
      }
      return true;
    });
  }

  function brandSeriesTreeHtml(base, q, hideBrandLevel = false) {
    const selB = getSet(q, 'Brand');
    const selG = getSet(q, 'SeriesGroup');
    const selS = getSet(q, 'Series');
    // Scope counts excluding brand/series filters
    const qOther = new URLSearchParams(q);
    qOther.delete('f.Brand'); qOther.delete('f.SeriesGroup'); qOther.delete('f.Series');
    const scope = applyFilters(base, qOther);

    // Build tree: Brand -> SeriesGroup -> [sub-series]
    const tree = new Map();
    base.forEach(p => {
      if (!tree.has(p.brand)) tree.set(p.brand, new Map());
      if (p.seriesGroup) {
        const gm = tree.get(p.brand);
        if (!gm.has(p.seriesGroup)) gm.set(p.seriesGroup, new Set());
        if (p.series && p.series !== p.seriesGroup) gm.get(p.seriesGroup).add(p.series);
      }
    });

    const brands = [...tree.keys()].sort();
    // Auto-expand when single brand or when brand/series is active
    if (brands.length === 1) expandedBrands.add(brands[0]);
    selB.forEach(b => expandedBrands.add(b));
    base.forEach(p => {
      if (p.seriesGroup && (selG.has(p.seriesGroup) || (p.series && selS.has(p.series)))) {
        expandedBrands.add(p.brand);
        if (selS.has(p.series) && p.series !== p.seriesGroup) expandedGroups.add(`${p.brand}::${p.seriesGroup}`);
      }
    });

    const activeCount = selB.size + selG.size + selS.size;
    const showQuickSearch = !hideBrandLevel && brands.length >= 5;
    const heading = hideBrandLevel ? 'Series' : 'Brand & Series';

    const renderGroups = (brand, gm) => {
      const groups = [...gm.keys()].sort();
      if (!groups.length) return `<p class="tree__empty">No named series</p>`;
      return groups.map(g => {
        const subs = [...gm.get(g)].sort();
        const gKey = `${brand}::${g}`;
        const gCount = scope.filter(p => p.brand === brand && p.seriesGroup === g).length;
        const gChecked = selG.has(g);
        const anySubChecked = subs.some(s => selS.has(s));
        const isOpen = expandedGroups.has(gKey);
        if (!subs.length) {
          return `<div class="tree__row tree__row--group">
            <span class="tree__spacer"></span>
            <label><input type="checkbox" data-tree="group" data-brand="${esc(brand)}" value="${esc(g)}" ${gChecked ? 'checked' : ''}><span>${esc(g)}</span><span class="n">${gCount}</span></label>
          </div>`;
        }
        return `<div class="tree__node ${isOpen ? 'is-open' : ''}">
          <div class="tree__row tree__row--group">
            <button type="button" class="tree__toggle" data-toggle-group="${esc(gKey)}" aria-expanded="${isOpen}" aria-label="Toggle ${esc(g)} series">${isOpen ? '−' : '+'}</button>
            <label><input type="checkbox" data-tree="group" data-brand="${esc(brand)}" value="${esc(g)}" data-indet="${!gChecked && anySubChecked ? '1' : ''}" ${gChecked ? 'checked' : ''}><span>${esc(g)}</span><span class="n">${gCount}</span></label>
          </div>
          <div class="tree__children">
            ${subs.map(s => {
              const sCount = scope.filter(p => p.brand === brand && p.series === s).length;
              const sChecked = selS.has(s);
              return `<div class="tree__row tree__row--sub">
                <label><input type="checkbox" data-tree="series" data-group="${esc(g)}" value="${esc(s)}" ${sChecked ? 'checked' : ''}><span>${esc(s)}</span><span class="n">${sCount}</span></label>
              </div>`;
            }).join('')}
          </div>
        </div>`;
      }).join('');
    };

    const filteredBrands = brandFilterText
      ? brands.filter(b => b.toLowerCase().includes(brandFilterText.toLowerCase()) || [...tree.get(b).keys()].some(g => g.toLowerCase().includes(brandFilterText.toLowerCase())))
      : brands;

    const innerHtml = hideBrandLevel
      ? (brands.length ? renderGroups(brands[0], tree.get(brands[0])) : '<p class="tree__empty">No series in this view</p>')
      : filteredBrands.map(brand => {
          const gm = tree.get(brand);
          const bCount = scope.filter(p => p.brand === brand).length;
          const bChecked = selB.has(brand);
          const hasGroups = gm.size > 0;
          const isOpen = expandedBrands.has(brand);
          return `<div class="tree__brand ${isOpen ? 'is-open' : ''}">
            <div class="tree__row tree__row--brand">
              ${hasGroups ? `<button type="button" class="tree__toggle" data-toggle-brand="${esc(brand)}" aria-expanded="${isOpen}" aria-label="Toggle ${esc(brand)}">${isOpen ? '−' : '+'}</button>` : '<span class="tree__spacer"></span>'}
              <label><input type="checkbox" data-tree="brand" value="${esc(brand)}" ${bChecked ? 'checked' : ''}><strong>${esc(brand)}</strong><span class="n">${bCount}</span></label>
            </div>
            ${hasGroups ? `<div class="tree__children">${renderGroups(brand, gm)}</div>` : ''}
          </div>`;
        }).join('');

    if (hideBrandLevel && !tree.get(brands[0])?.size) return '';

    return `<details class="facet facet--tree" open>
      <summary><span>${heading}</span>${activeCount ? `<span class="facet__badge">${activeCount}</span>` : ''}</summary>
      <div class="facet__body">
        ${showQuickSearch ? `<input type="search" class="tree__search" id="tree-search" placeholder="Filter brands…" value="${esc(brandFilterText)}" aria-label="Filter brands">` : ''}
        <div class="tree">${innerHtml || '<p class="tree__empty">No match</p>'}</div>
      </div>
    </details>`;
  }

  function facetsHtml(base, q, keys, opts = {}) {
    const treeHtml = brandSeriesTreeHtml(base, q, opts.hideBrandLevel);
    const blocks = keys.map(key => {
      const values = [...new Set(base.map(p => p.attrs[key]).filter(Boolean))].sort();
      if (values.length < 2 && !q.has('f.' + key)) return '';
      const sel = getSet(q, key);
      const q2 = new URLSearchParams(q); q2.delete('f.' + key);
      const scope = applyFilters(base, q2);
      const isOpen = openFacets.has(key) || sel.size > 0;
      return `<details class="facet" data-facet="${esc(key)}" ${isOpen ? 'open' : ''}>
        <summary><span>${esc(key)}</span>${sel.size ? `<span class="facet__badge">${sel.size}</span>` : ''}</summary>
        <div class="facet__body">${values.map(v => {
          const n = scope.filter(p => p.attrs[key] === v).length;
          return `<label><input type="checkbox" data-key="${esc(key)}" value="${esc(v)}" ${sel.has(v) ? 'checked' : ''}><span>${esc(v)}</span><span class="n">${n}</span></label>`;
        }).join('')}</div>
      </details>`;
    }).join('');
    return treeHtml + blocks;
  }

  function activeChipsHtml(q) {
    const chips = [];
    for (const [k, v] of q.entries()) {
      if (!k.startsWith('f.')) continue;
      const key = k.slice(2);
      const label = key === 'SeriesGroup' ? 'Series' : key === 'Series' ? 'Sub-series' : key;
      v.split('|').filter(Boolean).forEach(val => {
        chips.push(`<button type="button" class="active-chip" data-rm-key="${esc(key)}" data-rm-val="${esc(val)}"><span class="muted">${esc(label)}:</span> ${esc(val)} <span aria-hidden="true">×</span></button>`);
      });
    }
    return chips.length ? `<div class="active-chips">${chips.join('')}<button type="button" class="active-chip active-chip--clear" id="chips-clear">Clear all</button></div>` : '';
  }

  function bindFilters(path, q) {
    // Indeterminate checkbox visual state for parent series when only sub-series are checked
    app.querySelectorAll('input[data-indet="1"]').forEach(el => { el.indeterminate = true; });

    // Toggle Brand / Series expand/collapse without reloading hash
    app.querySelectorAll('[data-toggle-brand]').forEach(btn => btn.addEventListener('click', () => {
      const b = btn.dataset.toggleBrand;
      const node = btn.closest('.tree__brand');
      if (expandedBrands.has(b)) { expandedBrands.delete(b); node.classList.remove('is-open'); btn.textContent = '+'; btn.setAttribute('aria-expanded', 'false'); }
      else { expandedBrands.add(b); node.classList.add('is-open'); btn.textContent = '−'; btn.setAttribute('aria-expanded', 'true'); }
    }));
    app.querySelectorAll('[data-toggle-group]').forEach(btn => btn.addEventListener('click', () => {
      const g = btn.dataset.toggleGroup;
      const node = btn.closest('.tree__node');
      if (expandedGroups.has(g)) { expandedGroups.delete(g); node.classList.remove('is-open'); btn.textContent = '+'; btn.setAttribute('aria-expanded', 'false'); }
      else { expandedGroups.add(g); node.classList.add('is-open'); btn.textContent = '−'; btn.setAttribute('aria-expanded', 'true'); }
    }));

    // Persist accordion open/close state
    app.querySelectorAll('details.facet[data-facet]').forEach(det => det.addEventListener('toggle', () => {
      if (det.open) openFacets.add(det.dataset.facet);
      else openFacets.delete(det.dataset.facet);
    }));

    // Brand quick-search
    const ts = $('#tree-search');
    if (ts) ts.addEventListener('input', () => {
      brandFilterText = ts.value;
      const pos = ts.selectionStart;
      keepScroll = true;
      render();
      const ts2 = $('#tree-search');
      if (ts2) { ts2.focus(); ts2.setSelectionRange(pos, pos); }
    });

    // Hierarchical tree checkboxes
    app.querySelectorAll('input[data-tree]').forEach(inp => inp.addEventListener('change', () => {
      const kind = inp.dataset.tree;
      if (kind === 'brand') {
        const sel = getSet(q, 'Brand');
        inp.checked ? sel.add(inp.value) : sel.delete(inp.value);
        setSet(q, 'Brand', sel);
      } else if (kind === 'group') {
        const selG = getSet(q, 'SeriesGroup');
        const selS = getSet(q, 'Series');
        if (inp.checked) {
          selG.add(inp.value);
          // remove individual sub-series under this group to keep filter clean
          P.forEach(p => { if (p.seriesGroup === inp.value && p.series) selS.delete(p.series); });
        } else {
          selG.delete(inp.value);
        }
        setSet(q, 'SeriesGroup', selG);
        setSet(q, 'Series', selS);
      } else if (kind === 'series') {
        const selG = getSet(q, 'SeriesGroup');
        const selS = getSet(q, 'Series');
        const parentG = inp.dataset.group;
        if (inp.checked) {
          selG.delete(parentG);
          selS.add(inp.value);
        } else {
          selS.delete(inp.value);
        }
        setSet(q, 'SeriesGroup', selG);
        setSet(q, 'Series', selS);
      }
      keepScroll = true; go(path, q);
    }));

    // Spec facet checkboxes
    app.querySelectorAll('.facet input[data-key]').forEach(inp => inp.addEventListener('change', () => {
      const key = inp.dataset.key;
      const sel = getSet(q, key);
      inp.checked ? sel.add(inp.value) : sel.delete(inp.value);
      setSet(q, key, sel);
      keepScroll = true; go(path, q);
    }));

    // Active chips remove
    app.querySelectorAll('[data-rm-key]').forEach(btn => btn.addEventListener('click', () => {
      const key = btn.dataset.rmKey;
      const sel = getSet(q, key);
      sel.delete(btn.dataset.rmVal);
      setSet(q, key, sel);
      keepScroll = true; go(path, q);
    }));

    const clearAll = () => {
      [...q.keys()].filter(k => k.startsWith('f.')).forEach(k => q.delete(k));
      keepScroll = true; go(path, q);
    };
    $('#filters-clear')?.addEventListener('click', clearAll);
    $('#chips-clear')?.addEventListener('click', clearAll);

    const fb = $('#btn-filters'), panel = $('#filters');
    if (drawerOpen && panel) { panel.style.transition = 'none'; panel.classList.add('is-open'); requestAnimationFrame(() => { panel.style.transition = ''; }); }
    fb && fb.addEventListener('click', () => { drawerOpen = panel.classList.toggle('is-open'); });
    const fclose = $('#filters-close');
    fclose && fclose.addEventListener('click', () => { drawerOpen = false; panel.classList.remove('is-open'); });

    app.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => { q.set('group', b.dataset.group); keepScroll = true; go(path, q); }));
    const sortSel = $('#sort-select');
    sortSel && sortSel.addEventListener('change', () => {
      sortSel.value === 'default' ? q.delete('sort') : q.set('sort', sortSel.value);
      keepScroll = true; go(path, q);
    });
  }

  function listingLayout({ path, q, base, facetKeys, bodyHtml, count, groupSeg, hideBrandLevel }) {
    const nActive = [...q.entries()].filter(([k]) => k.startsWith('f.')).reduce((n, [, v]) => n + v.split('|').filter(Boolean).length, 0);
    const active = nActive > 0;
    const sortMode = q.get('sort') || 'default';
    return `<div class="listing">
      <aside class="filters" id="filters">
        <div class="filters__head"><h2>Filter</h2><span>${active ? `<button class="filters__clear" id="filters-clear">Clear all</button>` : ''}<button class="filters__clear btn-close-mobile" id="filters-close" style="display:none;margin-left:16px">Done</button></span></div>
        ${facetsHtml(base, q, facetKeys, { hideBrandLevel }) || '<p class="muted" style="font-size:13px">No filters for this selection.</p>'}
      </aside>
      <div class="results">
        <div class="results__bar">
          <span class="results__count">${plural(count, 'product')}</span>
          <div class="results__tools">
            <select id="sort-select" class="sort-select" aria-label="Sort products">
              <option value="default" ${sortMode === 'default' ? 'selected' : ''}>Sort: Series</option>
              <option value="brand" ${sortMode === 'brand' ? 'selected' : ''}>Sort: Brand A–Z</option>
              <option value="model" ${sortMode === 'model' ? 'selected' : ''}>Sort: Model A–Z</option>
            </select>
            ${groupSeg || ''}
            <button class="btn-filters" id="btn-filters">Filters${nActive ? ` · ${nActive}` : ''}</button>
          </div>
        </div>
        ${activeChipsHtml(q)}
        ${count ? bodyHtml : `<div class="empty"><b>No products match</b>Try removing a filter.</div>`}
      </div>
    </div>`;
  }

  /* ---------- category ---------- */
  function renderCategory(cat, q) {
    const path = `/c/${cat.id}`;
    const all = P.filter(p => p.category === cat.name);
    const typeSlug = q.get('type');
    const type = cat.types.find(t => t.id === typeSlug);
    const base = type ? all.filter(p => p.type === type.name) : all;
    const items = applyFilters(base, q);
    const groupBy = q.get('group') === 'brand' ? 'brand' : 'type';
    const sortMode = q.get('sort') || 'default';
    const blurbs = Object.fromEntries(cat.types.map(t => [t.name, t.blurb]));
    const ordered = items.slice().sort((x, y) => typeOrder(cat.name, x.type) - typeOrder(cat.name, y.type));
    const body = groupBy === 'type'
      ? grouped(ordered, p => p.type, brandOf, blurbs, sortMode)
      : grouped(ordered.slice().sort((x, y) => x.brand.localeCompare(y.brand)), brandOf, p => p.type, {}, sortMode);
    const tq = t => { const n = new URLSearchParams(); if (t) n.set('type', t); if (q.get('group')) n.set('group', q.get('group')); const s = n.toString(); return `#${path}${s ? '?' + s : ''}`; };
    const seg = `<div class="seg" role="group" aria-label="Group by"><button data-group="type" class="${groupBy === 'type' ? 'is-active' : ''}">By type</button><button data-group="brand" class="${groupBy === 'brand' ? 'is-active' : ''}">By brand</button></div>`;
    app.innerHTML = `<div class="wrap">
      <nav class="crumbs"><a href="#/">Home</a><span aria-hidden="true">/</span><a href="#${path}">${esc(cat.name)}</a>${type ? `<span aria-hidden="true">/</span><span>${esc(type.name)}</span>` : ''}</nav>
      <div class="page-head"><div><h1>${esc(type ? `${type.name} ${cat.name === 'Toilets' && !/Seat|Toilet/.test(type.name) ? 'Toilets' : cat.name === 'Basins' ? 'Basins' : cat.name === 'Bathtubs' ? 'Bathtubs' : ''}`.trim() : cat.name)}</h1>
        <p>${esc(type ? type.blurb : `Every ${cat.name.toLowerCase().replace(/s$/, '')} in the collection, organised by type, brand and series.`)}</p></div></div>
      <div class="typetabs">
        <a href="${tq('')}" class="${!type ? 'is-active' : ''}">All <small>${all.length}</small></a>
        ${cat.types.map(t => `<a id="type-${t.id}" href="${tq(t.id)}" class="${type && type.id === t.id ? 'is-active' : ''}">${esc(t.name)} <small>${all.filter(p => p.type === t.name).length}</small></a>`).join('')}
      </div>
      ${listingLayout({ path, q, base, facetKeys: FACETS, bodyHtml: body, count: items.length, groupSeg: seg })}
    </div>`;
    bindFilters(path, q);
  }

  /* ---------- brand ---------- */
  function renderBrand(brand, q) {
    const path = `/brand/${brand.id}`;
    const base = P.filter(p => p.brand === brand.name);
    const sortMode = q.get('sort') || 'default';
    const items = applyFilters(base, q).sort((x, y) =>
      C.categories.findIndex(c => c.name === x.category) - C.categories.findIndex(c => c.name === y.category) || typeOrder(x.category, x.type) - typeOrder(y.category, y.type));
    app.innerHTML = `<div class="wrap">
      <nav class="crumbs"><a href="#/">Home</a><span aria-hidden="true">/</span><span>Brands</span><span aria-hidden="true">/</span><span>${esc(brand.name)}</span></nav>
      <div class="page-head"><div><h1>${esc(brand.name)}</h1><p>${esc(brand.blurb)}</p></div></div>
      <div class="typetabs">${C.categories.map(c => `<a href="#/c/${c.id}?f.Brand=${encodeURIComponent(brand.name)}">${esc(c.name)} <small>${base.filter(p => p.category === c.name).length}</small></a>`).join('')}</div>
      ${listingLayout({ path, q, base, facetKeys: FACETS, bodyHtml: grouped(items, p => p.category, p => p.type, {}, sortMode), count: items.length, hideBrandLevel: true })}
    </div>`;
    bindFilters(path, q);
  }

  /* ---------- search ---------- */
  function score(p, terms) {
    const hay = [p.code, p.name, p.seriesGroup, p.series, p.type, p.category, p.brand, ...(p.specs || []), ...(p.variants || []), ...Object.values(p.attrs)].join(' ').toLowerCase();
    let s = 0;
    for (const t of terms) {
      if (!hay.includes(t)) return 0;
      s += p.code.toLowerCase().includes(t) ? 5 : 1;
    }
    return s;
  }
  function renderSearch(q) {
    const term = (q.get('q') || '').trim();
    const sortMode = q.get('sort') || 'default';
    $('#search-input').value = term;
    const terms = term.toLowerCase().split(/\s+/).filter(Boolean);
    const base = terms.length ? P.map(p => [p, score(p, terms)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).map(x => x[0]) : [];
    const items = applyFilters(base, q);
    app.innerHTML = `<div class="wrap">
      <nav class="crumbs"><a href="#/">Home</a><span aria-hidden="true">/</span><span>Search</span></nav>
      <div class="page-head"><div><h1>${term ? `“${esc(term)}”` : 'Search'}</h1><p>${term ? '' : 'Type a model code, series or size in the search bar.'}</p></div></div>
      ${terms.length ? listingLayout({ path: '/search', q, base, facetKeys: FACETS, bodyHtml: grouped(items, p => p.category, p => p.type, {}, sortMode), count: items.length }) : ''}
    </div>`;
    bindFilters('/search', q);
  }

  /* ---------- product ---------- */
  function renderProduct(p) {
    const cat = C.categories.find(c => c.name === p.category);
    const type = cat.types.find(t => t.name === p.type);
    const seriesDisplay = p.seriesGroup && p.seriesGroup !== p.series ? `${p.seriesGroup} / ${p.series}` : p.series;
    const originVal = (p.attrs && p.attrs.Origin) || '';
    const extraAttrs = Object.entries(p.attrs || {}).filter(([k, v]) => k !== 'Origin' && v);
    const rows = [
      ['Brand', p.brand], ['Series', seriesDisplay], ['Model', p.code], ['Category', p.category], ['Type', p.type],
      ['Origin', originVal || '—'],
      ...extraAttrs,
    ].filter(r => r[1]);
    const shown = new Set(Object.values(p.attrs || {}).map(String));
    const notes = (p.specs || []).filter(s => ![...shown].some(v => s.includes(v)) && s !== p.name && !/^Size:/.test(s));
    const related = P.filter(x => x.type === p.type && x.category === p.category && x.id !== p.id).slice(0, 8);
    const photoSrc = photoOf(p);
    const drawingSrc = drawingOf(p);
    const hasCustomPhoto = !!imgOverrides['photo:' + p.id];
    const hasCustomDrawing = !!imgOverrides['drawing:' + p.id];
    const hasSpecEdit = !!specOverrides[p.id];
    const added = inProposal(p.id);
    const savedDetail = getDetailSpec(p.id);
    const isEditing = isAdmin && editingSpecsId === p.id;

    const attrEntriesForEdit = Object.entries(p.attrs || {}).filter(([k]) => k !== 'Origin');

    const specEditorHtml = isEditing ? `
      <form class="spec-editor" id="spec-editor-form">
        <div class="spec-editor__grid">
          <label class="field"><span>BRAND</span><input type="text" name="brand" value="${esc(p.brand)}"></label>
          <label class="field"><span>SERIES</span><input type="text" name="series" value="${esc(p.series || '')}" placeholder="e.g. NEOREST LS"></label>
          <label class="field"><span>MODEL NO.</span><input type="text" name="code" value="${esc(p.code)}"></label>
          <label class="field"><span>ORIGIN</span><input type="text" name="origin" value="${esc(originVal)}" placeholder="e.g. Japan / PRC"></label>
          <label class="field field--full"><span>DESCRIPTION / NAME</span><input type="text" name="name" value="${esc(p.name)}"></label>
        </div>
        <div class="spec-editor__attrs" id="spec-editor-attrs">
          ${attrEntriesForEdit.map(([k, v]) => `<div class="spec-editor__row">
            <input type="text" class="attr-k" value="${esc(k)}" placeholder="Field">
            <input type="text" class="attr-v" value="${esc(v)}" placeholder="Value">
            <button type="button" class="icon-btn icon-btn--del" data-del-attr title="Delete row">×</button>
          </div>`).join('')}
        </div>
        <div class="spec-editor__actions">
          <button type="button" class="img-btn" id="spec-add-row">+ Add field</button>
          <div style="margin-left:auto;display:flex;gap:8px;flex-wrap:wrap">
            ${hasSpecEdit ? `<button type="button" class="img-btn img-btn--ghost" id="spec-reset-btn">Reset original</button>` : ''}
            <button type="button" class="img-btn img-btn--ghost" id="spec-cancel-btn">Cancel</button>
            <button type="submit" class="btn-primary" style="height:34px;padding:0 16px;font-size:13px">Save specifications</button>
          </div>
        </div>
      </form>` : `<table class="spec"><tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`;

    app.innerHTML = `<div class="wrap">
      <nav class="crumbs"><a href="#/">Home</a><span aria-hidden="true">/</span><a href="#/c/${cat.id}">${esc(cat.name)}</a><span aria-hidden="true">/</span><a href="#/c/${cat.id}?type=${type.id}">${esc(type.name)}</a><span aria-hidden="true">/</span><span>${esc(p.code)}</span></nav>
      <article class="pdp">
        <div class="pdp__media">
          <div class="pdp__img" id="pdp-image">${photoSrc ? `<img src="${esc(photoSrc)}" alt="${esc(p.brand + ' ' + p.code)}"><span class="hint">Click to enlarge</span>` : '<span class="muted">No image</span>'}</div>
          ${isAdmin ? `<div class="img-actions">
            <label class="img-btn" for="upload-photo" id="btn-replace-photo">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0-4 4m4-4 4 4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/></svg>
              ${photoSrc ? 'Replace image' : 'Upload image'}
            </label>
            <input type="file" id="upload-photo" accept="image/*" hidden>
            ${hasCustomPhoto ? `<button type="button" class="img-btn img-btn--ghost" id="btn-restore-photo">Restore original</button><span class="img-status">Custom image saved</span>` : ''}
          </div>` : ''}
        </div>
        <div class="pdp__info">
          <div class="pdp__brand"><a href="#/brand/${slug(p.brand)}">${esc(p.brand)}</a>${seriesDisplay ? `<em>${esc(seriesDisplay)}</em>` : ''}</div>
          <h1>${esc(p.code)}</h1>
          <div class="pdp__name">${esc(p.name)}</div>
          <div class="pdp__actions">
            <button type="button" class="btn-primary ${added ? 'is-added' : ''}" id="btn-toggle-proposal">${added ? 'In Proposal ✓' : '+ Add to Proposal'}</button>
            ${added ? `<a href="#/proposal" class="pdp__proposal-link">Open Proposal →</a>` : ''}
          </div>
          <div class="spec-heading">
            <h2>Specifications</h2>
            ${isAdmin && !isEditing ? `<div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" class="img-btn" id="btn-edit-specs" style="height:28px;font-size:12px;padding:0 11px">Edit specifications</button><button type="button" class="img-btn img-btn--danger" id="btn-delete-product" style="height:28px;font-size:12px;padding:0 11px">Delete product</button></div>` : ''}
          </div>
          ${specEditorHtml}
          ${p.variants ? `<h2>Variants</h2><ul class="notes">${p.variants.map(v => `<li>${esc(v)}</li>`).join('')}</ul>` : ''}
          ${notes.length ? `<h2>Notes</h2><ul class="notes">${notes.map(v => `<li>${esc(v)}</li>`).join('')}</ul>` : ''}
          <p class="source">Source: ${esc(p.source)}${p.officialUrl ? ` · <a href="${esc(p.officialUrl)}" target="_blank" rel="noopener noreferrer">TOTO HK Official Page ↗</a>` : ''}</p>
        </div>
      </article>
      <section class="pdp-detailed-specs">
        <div class="section-head">
          <h2>Detailed specifications</h2>
          <span class="spec-saved" id="detail-spec-status">${cloudUser ? `Synced to cloud · ${esc(cloudUser.email || '')}` : 'Local only · Sign in with Google to save across devices'}</span>
        </div>
        <p class="detail-hint">Text entered below will appear <strong>directly in the exported PowerPoint &amp; PDF</strong> (under <strong>DETAILED SPECIFICATIONS</strong>).</p>
        <textarea id="detail-spec-input" class="detail-textarea" rows="5" placeholder="Type detailed specifications here (e.g. Full flush 4.5L / Half flush 3L, WSD approval no., special installation notes…)">${esc(savedDetail)}</textarea>
      </section>
      <section class="pdp-drawing">
        <div class="section-head">
          <h2>Technical Drawing</h2>
          ${isAdmin ? `<div class="img-actions img-actions--inline">
            <label class="img-btn" for="upload-drawing" id="btn-replace-drawing">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0-4 4m4-4 4 4M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/></svg>
              ${drawingSrc ? 'Replace drawing' : 'Add drawing'}
            </label>
            <input type="file" id="upload-drawing" accept="image/*" hidden>
            ${hasCustomDrawing ? `<button type="button" class="img-btn img-btn--ghost" id="btn-restore-drawing">Restore original</button>` : ''}
          </div>` : ''}
        </div>
        ${drawingSrc
          ? `<div class="pdp-drawing__box" id="pdp-drawing" role="button" tabindex="0" aria-label="Enlarge technical drawing"><img src="${esc(drawingSrc)}" alt="${esc(p.brand + ' ' + p.code + ' technical drawing')}"></div>`
          : `<div class="pdp-drawing__empty">No official drawing found for this model.${isAdmin ? ' Use “Add drawing” above to upload one.' : ''}</div>`}
      </section>
      ${related.length ? `<div class="section-head"><h2>More ${esc(type.name)}</h2><a href="#/c/${cat.id}?type=${type.id}">View all</a></div>${grid(related)}` : ''}
    </div>`;

    const propBtn = $('#btn-toggle-proposal');
    propBtn.addEventListener('click', () => {
      const nowAdded = toggleProposal(p.id);
      toast(nowAdded ? `Added ${p.code} to Proposal` : `Removed ${p.code} from Proposal`);
      renderProduct(p);
    });

    const dsInput = $('#detail-spec-input');
    const dsStatus = $('#detail-spec-status');
    let dsTimer;
    dsInput.addEventListener('input', () => {
      dsStatus.textContent = 'Saving…';
      clearTimeout(dsTimer);
      dsTimer = setTimeout(() => {
        setDetailSpec(p.id, dsInput.value);
        dsStatus.textContent = 'Saved';
      }, 220);
    });

    const im = $('#pdp-image');
    if (photoSrc) im.addEventListener('click', () => openLightbox(photoSrc, p.code));
    const dr = $('#pdp-drawing');
    if (drawingSrc && dr) {
      dr.addEventListener('click', () => openLightbox(drawingSrc, `${p.code} technical drawing`));
      dr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLightbox(drawingSrc, `${p.code} technical drawing`); } });
    }

    // Admin-only handlers
    if (isAdmin) {
      $('#btn-edit-specs')?.addEventListener('click', () => {
        editingSpecsId = p.id;
        renderProduct(p);
      });
      $('#btn-delete-product')?.addEventListener('click', async () => {
        if (!isOwnerAdmin) {
          if (!confirm(`Submit deletion request for "${p.brand} ${p.code}" to the Owner for approval?`)) return;
          try {
            await window.BL_CLOUD.submitPendingChange({
              type: 'delete_product',
              productId: p.id,
              productCode: p.code,
              productName: p.name,
              brand: p.brand,
              summary: `Remove ${p.brand} ${p.code} (${p.name})`,
              payload: { delete: true },
            });
            toast(`Deletion request for ${p.code} submitted for Owner approval`);
          } catch (err) {
            alert('Submission failed:\n' + (err.message || err));
          }
          return;
        }
        if (!confirm(`Remove "${p.brand} ${p.code}" from the catalogue?\n\nClick "Push to GitHub" in the Owner bar to publish the removal.`)) return;
        const idx = P.findIndex(x => x.id === p.id);
        if (idx >= 0) P.splice(idx, 1);
        delete byId[p.id];

        const wasAdded = addedProducts.some(x => x.id === p.id);
        if (wasAdded) {
          addedProducts = addedProducts.filter(x => x.id !== p.id);
          saveJSON('bl_added_products', addedProducts);
        } else if (!deletedProductIds.includes(p.id)) {
          deletedProductIds.push(p.id);
          saveJSON('bl_deleted_ids', deletedProductIds);
        }

        if (specOverrides[p.id]) {
          delete specOverrides[p.id];
          saveJSON('bl_spec_overrides', specOverrides);
        }
        await deleteOverride('photo:' + p.id);
        await deleteOverride('drawing:' + p.id);

        if (proposalIds.includes(p.id)) {
          proposalIds = proposalIds.filter(x => x !== p.id);
          saveJSON('bl_proposal_ids', proposalIds);
          scheduleCloudSave();
        }

        renderAdminBar();
        toast(`Removed ${p.code} (click Push to GitHub to publish)`);
        location.hash = `#/c/${cat.id}?type=${type.id}`;
      });
      const form = $('#spec-editor-form');
      if (form) {
        const bindDelRows = () => form.querySelectorAll('[data-del-attr]').forEach(b => {
          b.onclick = () => b.closest('.spec-editor__row').remove();
        });
        bindDelRows();
        $('#spec-add-row').addEventListener('click', () => {
          const row = document.createElement('div');
          row.className = 'spec-editor__row';
          row.innerHTML = `<input type="text" class="attr-k" placeholder="Field"><input type="text" class="attr-v" placeholder="Value"><button type="button" class="icon-btn icon-btn--del" data-del-attr title="Delete row">×</button>`;
          $('#spec-editor-attrs').appendChild(row);
          bindDelRows();
          row.querySelector('.attr-k').focus();
        });
        $('#spec-cancel-btn').addEventListener('click', () => { editingSpecsId = null; renderProduct(p); });
        $('#spec-reset-btn')?.addEventListener('click', () => {
          if (!isOwnerAdmin) { toast('Only the Owner Admin can reset specs directly.'); return; }
          resetSpecOverride(p); editingSpecsId = null; renderProduct(p); toast('Specifications reset to original');
        });
        form.addEventListener('submit', async e => {
          e.preventDefault();
          const attrs = {};
          const originTxt = form.elements.origin.value.trim();
          if (originTxt) attrs.Origin = originTxt;
          form.querySelectorAll('.spec-editor__row').forEach(r => {
            const k = r.querySelector('.attr-k').value.trim();
            const v = r.querySelector('.attr-v').value.trim();
            if (k && v) attrs[k] = v;
          });
          const specData = {
            brand: form.elements.brand.value.trim() || p.brand,
            series: form.elements.series.value.trim(),
            code: form.elements.code.value.trim() || p.code,
            name: form.elements.name.value.trim() || p.name,
            attrs,
          };
          if (!isOwnerAdmin) {
            try {
              await window.BL_CLOUD.submitPendingChange({
                type: 'edit_specs',
                productId: p.id,
                productCode: specData.code,
                productName: specData.name,
                brand: specData.brand,
                summary: `Update specifications for ${specData.code}`,
                payload: { spec: specData },
              });
              editingSpecsId = null;
              renderProduct(p);
              toast(`Spec edits for ${specData.code} submitted for Owner approval`);
            } catch (err) {
              alert('Submission failed:\n' + (err.message || err));
            }
            return;
          }
          saveSpecOverride(p, specData);
          editingSpecsId = null;
          renderProduct(p);
          toast('Specifications saved (click Push to GitHub to publish)');
        });
      }

      $('#upload-photo')?.addEventListener('change', async e => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          if (!isOwnerAdmin) {
            const dataUrl = await compressForCloud(file, 1000, 0.76);
            await window.BL_CLOUD.submitPendingChange({
              type: 'replace_photo',
              productId: p.id,
              productCode: p.code,
              productName: p.name,
              brand: p.brand,
              summary: `Replace product photo for ${p.code}`,
              payload: { dataUrl },
            });
            toast(`Photo update for ${p.code} submitted for Owner approval`);
            return;
          }
          const dataUrl = await fileToDataUrl(file, 1400, 0.86);
          await saveOverride('photo:' + p.id, dataUrl);
          renderAdminBar(); renderProduct(p);
          toast('Product image replaced (click Push to GitHub to publish)');
        } catch (err) { toast('Could not load image: ' + err.message); }
      });
      $('#btn-restore-photo')?.addEventListener('click', async () => {
        await deleteOverride('photo:' + p.id);
        renderAdminBar(); renderProduct(p);
        toast('Original product image restored');
      });
      $('#upload-drawing')?.addEventListener('change', async e => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          if (!isOwnerAdmin) {
            const dataUrl = await compressForCloud(file, 1200, 0.78);
            await window.BL_CLOUD.submitPendingChange({
              type: 'replace_drawing',
              productId: p.id,
              productCode: p.code,
              productName: p.name,
              brand: p.brand,
              summary: `Update technical drawing for ${p.code}`,
              payload: { dataUrl },
            });
            toast(`Drawing update for ${p.code} submitted for Owner approval`);
            return;
          }
          const dataUrl = await fileToDataUrl(file, 1600, 0.88);
          await saveOverride('drawing:' + p.id, dataUrl);
          renderAdminBar(); renderProduct(p);
          toast('Technical drawing updated (click Push to GitHub to publish)');
        } catch (err) { toast('Could not load drawing: ' + err.message); }
      });
      $('#btn-restore-drawing')?.addEventListener('click', async () => {
        await deleteOverride('drawing:' + p.id);
        renderAdminBar(); renderProduct(p);
        toast('Original technical drawing restored');
      });
    }

    window.scrollTo(0, 0);
  }

  /* ---------- Proposal Builder ---------- */
  let proposalSearch = '';
  function renderProposal() {
    const selected = proposalIds.map(id => byId[id]).filter(Boolean);
    const terms = proposalSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = terms.length
      ? P.map(p => [p, score(p, terms)]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0])
      : [];

    app.innerHTML = `<div class="wrap proposal-page">
      <nav class="crumbs"><a href="#/">Home</a><span aria-hidden="true">/</span><span>Specifications builder</span></nav>
      <div class="page-head">
        <div>
          <h1>Specifications builder</h1>
          <p>Search and add products, edit detailed specifications, and export a formatted PowerPoint specification sheet.</p>
        </div>
        <div class="proposal-head-actions">
          <button type="button" class="img-btn img-btn--export" id="btn-export-pdf" ${selected.length ? '' : 'disabled'}>Export PDF (.pdf)${selected.length ? ` · ${plural(selected.length, 'page')}` : ''}</button>
          <button type="button" class="btn-primary" id="btn-export-pptx" ${selected.length ? '' : 'disabled'}>Export PowerPoint (.pptx)${selected.length ? ` · ${plural(selected.length, 'slide')}` : ''}</button>
        </div>
      </div>

      ${cloudUser
        ? `<div class="sync-banner sync-banner--ok">
            <span id="proposal-sync-text">Synced to cloud · ${esc(cloudUser.email || '')}</span>
          </div>`
        : `<div class="sync-banner sync-banner--warn" role="alert">
            <div class="sync-banner__copy">
              <strong class="sync-banner__title">⚠ Sign in with Google to save your specifications</strong>
              <p id="proposal-sync-text">Without signing in, your Detailed specifications, Contact details, and selected items are only saved in this browser and will not appear on other devices.</p>
            </div>
            <button type="button" class="btn-primary sync-banner__btn" id="btn-proposal-signin">Sign in with Google</button>
          </div>`}

      <section class="proposal-card">
        <div class="proposal-card__head">
          <h2>1. Contact &amp; PowerPoint details</h2>
          <span class="spec-saved" id="meta-sync-status">${cloudUser ? `Synced to cloud · ${esc(cloudUser.email || '')}` : 'Local only · Sign in with Google to sync across devices'}</span>
        </div>
        <div class="proposal-meta-grid">
          <label class="field">
            <span>CONTACT</span>
            <input type="text" id="meta-contact" value="${esc(proposalMeta.contact)}" placeholder="Contact name">
          </label>
          <label class="field">
            <span>TEL.</span>
            <input type="text" id="meta-tel" value="${esc(proposalMeta.tel)}" placeholder="Phone number">
          </label>
        </div>
        <details class="proposal-more">
          <summary>More template fields (Supplier, Address, Fax)</summary>
          <div class="proposal-meta-grid" style="margin-top:12px">
            <label class="field">
              <span>SUPPLIER</span>
              <input type="text" id="meta-supplier" value="${esc(proposalMeta.supplier)}">
            </label>
            <label class="field">
              <span>FAX</span>
              <input type="text" id="meta-fax" value="${esc(proposalMeta.fax)}" placeholder="N/A">
            </label>
            <label class="field field--full">
              <span>ADDRESS</span>
              <input type="text" id="meta-address" value="${esc(proposalMeta.address)}">
            </label>
          </div>
        </details>
      </section>

      <section class="proposal-card">
        <h2>2. Search &amp; add products</h2>
        <div class="proposal-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
          <input type="search" id="proposal-search-input" value="${esc(proposalSearch)}" placeholder="Type model code or name (e.g. CW7, L4724E, NEOREST)…" autocomplete="off" aria-label="Search products to add to proposal">
        </div>
        <div class="proposal-results" id="proposal-results">
          ${terms.length
            ? (matches.length
                ? matches.map(p => {
                    const isIn = inProposal(p.id);
                    const img = photoOf(p);
                    return `<div class="proposal-hit">
                      <a href="#/p/${p.id}" class="proposal-hit__thumb">${img ? `<img src="${esc(img)}" alt="${esc(p.code)}">` : ''}</a>
                      <div class="proposal-hit__info">
                        <div class="proposal-hit__code">${esc(p.brand)} · <strong>${esc(p.code)}</strong></div>
                        <div class="proposal-hit__name">${esc(p.name)}</div>
                      </div>
                      <button type="button" class="img-btn ${isIn ? 'img-btn--added' : ''}" data-quick-add="${esc(p.id)}">${isIn ? 'Added ✓' : '+ Add'}</button>
                    </div>`;
                  }).join('')
                : `<p class="muted" style="font-size:13.5px;margin:12px 0 0">No products match “${esc(proposalSearch)}”.</p>`)
            : `<p class="muted" style="font-size:13.5px;margin:10px 0 0">Try typing <strong>CW7</strong> or <strong>L4724E</strong> to quickly add models to your proposal.</p>`}
        </div>
      </section>

      <section class="proposal-list-section">
        <div class="section-head proposal-list-head" style="margin-top:34px">
          <div class="proposal-list-head__left">
            <h2>3. Selected products (${selected.length})</h2>
            <span class="muted" style="font-size:13px">Each item generates 1 slide · DIMENSION stays “As per drawing”</span>
          </div>
          ${selected.length ? `<button type="button" class="img-btn img-btn--danger img-btn--clear" id="btn-clear-proposal">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>
            Clear list (${selected.length})
          </button>` : ''}
        </div>
        ${selected.length
          ? `<div class="proposal-items">
              ${selected.map((p, idx) => {
                const img = photoOf(p);
                const drw = drawingOf(p);
                const fin = getFinish(p);
                const det = getDetailSpec(p.id);
                return `<div class="proposal-item" data-item-id="${esc(p.id)}">
                  <div class="proposal-item__head">
                    <span class="proposal-item__idx">${idx + 1}</span>
                    <a href="#/p/${p.id}" class="proposal-item__thumb">${img ? `<img src="${esc(img)}" alt="${esc(p.code)}">` : ''}</a>
                    <div class="proposal-item__title">
                      <div class="card__eyebrow">${esc(p.brand)}${p.series ? ` · <em>${esc(p.series)}</em>` : ''}</div>
                      <a href="#/p/${p.id}" class="proposal-item__code">${esc(p.code)}</a>
                      <div class="proposal-item__desc">DESCRIPTION: <strong>${esc(p.name.toUpperCase())}</strong></div>
                      <div class="proposal-item__badges">
                        <span class="chip">${drw ? 'Drawing ready ✓' : 'No drawing'}</span>
                        <span class="chip">Dimension: As per drawing</span>
                      </div>
                    </div>
                    <div class="proposal-item__controls">
                      <button type="button" class="icon-btn" data-move-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move up" aria-label="Move up">↑</button>
                      <button type="button" class="icon-btn" data-move-down="${idx}" ${idx === selected.length - 1 ? 'disabled' : ''} title="Move down" aria-label="Move down">↓</button>
                      <button type="button" class="icon-btn icon-btn--del" data-remove-id="${esc(p.id)}" title="Remove" aria-label="Remove">×</button>
                    </div>
                  </div>
                  <div class="proposal-item__fields">
                    <label class="field">
                      <span>FINISH / COLOUR</span>
                      <input type="text" data-finish-id="${esc(p.id)}" value="${esc(fin)}" placeholder="Please refer to the photo">
                    </label>
                    <label class="field field--full">
                      <span>DETAILED SPECIFICATIONS</span>
                      <textarea rows="3" data-detail-id="${esc(p.id)}" placeholder="Enter detailed specifications for this slide…">${esc(det)}</textarea>
                    </label>
                  </div>
                </div>`;
              }).join('')}
            </div>`
          : `<div class="pdp-drawing__empty" style="margin-top:12px">Your proposal list is empty. Search above (e.g. <strong>CW7</strong> or <strong>L4724E</strong>) or click <strong>+ Add to Proposal</strong> on any product page.</div>`}
      </section>
    </div>`;

    // Quick-add search
    const psInput = $('#proposal-search-input');
    let psTimer;
    psInput.addEventListener('input', () => {
      proposalSearch = psInput.value;
      clearTimeout(psTimer);
      psTimer = setTimeout(() => {
        const pos = psInput.selectionStart;
        keepScroll = true;
        renderProposal();
        const el2 = $('#proposal-search-input');
        if (el2) { el2.focus(); el2.setSelectionRange(pos, pos); }
      }, 150);
    });

    app.querySelectorAll('[data-quick-add]').forEach(btn => btn.addEventListener('click', () => {
      const id = btn.dataset.quickAdd;
      const added = toggleProposal(id);
      toast(added ? `Added ${byId[id].code}` : `Removed ${byId[id].code}`);
      keepScroll = true;
      renderProposal();
      const el2 = $('#proposal-search-input');
      if (el2) el2.focus();
    }));

    // Proposal meta fields
    ['contact', 'tel', 'fax', 'supplier', 'address'].forEach(k => {
      const el = $('#meta-' + k);
      if (el) el.addEventListener('input', () => {
        proposalMeta[k] = el.value;
        saveProposalMeta();
      });
    });

    // Item inline edits
    app.querySelectorAll('[data-finish-id]').forEach(el => el.addEventListener('input', () => {
      setFinish(el.dataset.finishId, el.value);
    }));
    app.querySelectorAll('[data-detail-id]').forEach(el => el.addEventListener('input', () => {
      setDetailSpec(el.dataset.detailId, el.value);
    }));

    $('#btn-proposal-signin')?.addEventListener('click', handleGoogleSignIn);

    // Reorder / remove
    app.querySelectorAll('[data-move-up]').forEach(btn => btn.addEventListener('click', () => {
      const i = Number(btn.dataset.moveUp);
      if (i > 0) {
        [proposalIds[i - 1], proposalIds[i]] = [proposalIds[i], proposalIds[i - 1]];
        saveJSON('bl_proposal_ids', proposalIds);
        scheduleCloudSave();
        keepScroll = true; renderProposal();
      }
    }));
    app.querySelectorAll('[data-move-down]').forEach(btn => btn.addEventListener('click', () => {
      const i = Number(btn.dataset.moveDown);
      if (i < proposalIds.length - 1) {
        [proposalIds[i], proposalIds[i + 1]] = [proposalIds[i + 1], proposalIds[i]];
        saveJSON('bl_proposal_ids', proposalIds);
        scheduleCloudSave();
        keepScroll = true; renderProposal();
      }
    }));
    app.querySelectorAll('[data-remove-id]').forEach(btn => btn.addEventListener('click', () => {
      toggleProposal(btn.dataset.removeId);
      keepScroll = true; renderProposal();
    }));

    $('#btn-clear-proposal')?.addEventListener('click', () => {
      if (!proposalIds.length) return;
      if (!confirm(`Clear all ${plural(proposalIds.length, 'product')} from your list?`)) return;
      proposalIds = [];
      saveJSON('bl_proposal_ids', proposalIds);
      scheduleCloudSave();
      renderNav('proposal', '');
      renderProposal();
      toast('Specifications list cleared');
    });

    // Export PDF
    $('#btn-export-pdf')?.addEventListener('click', async () => {
      const btn = $('#btn-export-pdf');
      if (!selected.length) return;
      btn.disabled = true;
      const origText = btn.textContent;
      try {
        const items = selected.map(p => ({
          product: p,
          detailText: getDetailSpec(p.id),
          finishText: getFinish(p),
          originText: (p.attrs && p.attrs.Origin) || '',
        }));
        const fileName = await window.exportProposalPDF(
          items,
          proposalMeta,
          async (p) => ({ photoSrc: photoOf(p), drawingSrc: drawingOf(p) }),
          (i, total, code) => { btn.textContent = `Building ${i}/${total}: ${code}…`; }
        );
        toast(`Exported ${fileName}`);
      } catch (err) {
        toast('PDF export failed: ' + err.message);
        console.error(err);
      } finally {
        btn.disabled = false;
        btn.textContent = origText;
      }
    });

    // Export PPTX
    $('#btn-export-pptx')?.addEventListener('click', async () => {
      const btn = $('#btn-export-pptx');
      if (!selected.length) return;
      btn.disabled = true;
      const origText = btn.textContent;
      try {
        const items = selected.map(p => ({
          product: p,
          detailText: getDetailSpec(p.id),
          finishText: getFinish(p),
          originText: (p.attrs && p.attrs.Origin) || '',
        }));
        const fileName = await window.exportProposalPPTX(
          items,
          proposalMeta,
          async (p) => ({ photoSrc: photoOf(p), drawingSrc: drawingOf(p) }),
          (i, total, code) => { btn.textContent = `Building ${i}/${total}: ${code}…`; }
        );
        toast(`Exported ${fileName}`);
      } catch (err) {
        toast('Export failed: ' + err.message);
        console.error(err);
      } finally {
        btn.disabled = false;
        btn.textContent = origText;
      }
    });
  }

  /* ---------- lightbox ---------- */
  const lb = $('#lightbox');
  function openLightbox(src, alt) { $('#lightbox-img').src = src; $('#lightbox-img').alt = alt; lb.hidden = false; }
  lb.addEventListener('click', () => { lb.hidden = true; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { lb.hidden = true; drawerOpen = false; const f = $('#filters'); f && f.classList.remove('is-open'); } });

  /* ---------- search box ---------- */
  let t;
  const si = $('#search-input');
  si.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => { const v = si.value.trim(); if (v) { keepScroll = true; location.hash = `/search?q=${encodeURIComponent(v)}`; } }, 220);
  });
  $('#search-form').addEventListener('submit', e => { e.preventDefault(); const v = si.value.trim(); if (v) location.hash = `/search?q=${encodeURIComponent(v)}`; });

  document.addEventListener('click', e => {
    const a = e.target.closest('a[data-scroll="brands"]');
    if (a) { store.setItem('scrollBrands', '1'); if (!parseHash().parts.length) { e.preventDefault(); $('#brands').scrollIntoView(); } }
  });

  $('#btn-admin-toggle')?.addEventListener('click', promptAdminToggle);

  window.addEventListener('hashchange', () => {
    const y = window.scrollY; const focus = document.activeElement === si;
    if (!keepScroll) drawerOpen = false;
    editingSpecsId = null;
    render();
    if (keepScroll) { window.scrollTo(0, y); keepScroll = false; } else if (parseHash().parts[0] !== 'p' && parseHash().parts.length) window.scrollTo(0, 0);
    if (focus) si.focus();
  });

  function bindCloud() {
    if (!window.BL_CLOUD || bindCloud.done) return;
    bindCloud.done = true;

    window.BL_CLOUD.onAuthChange((user, adminFlag, ownerFlag) => {
      const prevUid = cloudUser ? cloudUser.uid : null;
      cloudUser = user || null;
      const nextUid = cloudUser ? cloudUser.uid : null;
      isAdmin = !!adminFlag;
      isOwnerAdmin = !!ownerFlag;
      if (!isAdmin) editingSpecsId = null;

      if (prevUid !== nextUid) {
        if (!cloudUser) {
          // Signed out: restore guest/blank defaults so previous user's Contact/Tel/Notes are cleared from view
          proposalIds = loadJSON('bl_proposal_ids', []).filter(id => byId[id]);
          detailSpecs = loadJSON('bl_detailed_specs', {});
          finishOverrides = loadJSON('bl_finish_overrides', {});
          proposalMeta = normalizeMeta(loadJSON('bl_proposal_meta', {}));
        } else {
          // Switched to a Google account: load its own cached local copy until Firestore snapshot arrives
          proposalIds = loadJSON(userKey('proposal_ids'), []).filter(id => byId[id]);
          detailSpecs = loadJSON(userKey('detailed_specs'), {});
          finishOverrides = loadJSON(userKey('finish_overrides'), {});
          proposalMeta = normalizeMeta(loadJSON(userKey('proposal_meta'), {}));
        }
      }

      cloudSyncState = user ? 'saved' : 'idle';
      renderAuthSlot();
      renderAdminBar();
      render();
    });

    window.BL_CLOUD.onAdminsListChange((list) => {
      adminsList = Array.isArray(list) ? list : [];
      const m = $('#manage-admins-modal');
      if (m && !m.hidden && m._redraw) m._redraw();
    });

    window.BL_CLOUD.onPendingChanges((items) => {
      pendingChangesList = Array.isArray(items) ? items : [];
      renderAdminBar();
      const ma = $('#approvals-modal');
      if (ma && !ma.hidden && ma._redraw) ma._redraw();
      const ms = $('#my-subs-modal');
      if (ms && !ms.hidden && ms._redraw) ms._redraw();
    });

    window.BL_CLOUD.onWorkspaceChange((data, info) => {
      if (!cloudUser) return;
      if (!info.exists && info.firstLoad) {
        // Brand-new Google account: save clean defaults (with Supplier/Address preset) if any local data exists
        const hasLocal = proposalIds.length > 0 || Object.keys(detailSpecs).length > 0 || Object.keys(finishOverrides).length > 0
          || Boolean((proposalMeta.contact || '').trim() || (proposalMeta.tel || '').trim());
        if (hasLocal) {
          scheduleCloudSave();
        }
        updateCloudStatusEls();
        return;
      }
      if (data) {
        // Apply live cloud data without echoing a write back
        suppressCloudWrite = true;
        proposalIds = Array.isArray(data.proposalIds) ? data.proposalIds.filter(id => byId[id]) : [];
        detailSpecs = (data.detailSpecs && typeof data.detailSpecs === 'object') ? Object.assign({}, data.detailSpecs) : {};
        finishOverrides = (data.finishOverrides && typeof data.finishOverrides === 'object') ? Object.assign({}, data.finishOverrides) : {};
        proposalMeta = normalizeMeta(data.meta && typeof data.meta === 'object' ? data.meta : {});
        saveJSON(userKey('proposal_ids'), proposalIds);
        saveJSON(userKey('detailed_specs'), detailSpecs);
        saveJSON(userKey('finish_overrides'), finishOverrides);
        saveJSON(userKey('proposal_meta'), proposalMeta);
        suppressCloudWrite = false;
        cloudSyncState = 'saved';
        renderNav(parseHash().parts[0], parseHash().parts[1]);
        // Only re-render if user is not actively typing in a textarea/input
        const tag = document.activeElement && document.activeElement.tagName;
        if (tag !== 'TEXTAREA' && tag !== 'INPUT') {
          keepScroll = true;
          render();
          keepScroll = false;
        } else {
          updateCloudStatusEls();
        }
      }
    });
  }

  // Load any saved custom images before first render (with immediate fallback render)
  loadAllOverrides().then(() => {
    renderAuthSlot();
    render();
    renderAdminBar();
    if (window.BL_CLOUD) bindCloud();
    else window.addEventListener('bl-cloud-ready', bindCloud, { once: true });
  });
})();
