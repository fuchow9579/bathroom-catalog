/* Bathroom Library — Batch GitHub Sync (Git Data API atomic commit) & Changes ZIP Exporter.
 * Allows Admin Mode to push dozens of replaced photos, drawings, and specification edits
 * to GitHub Pages in ONE single commit, or export them as a single ready-to-upload ZIP.
 *
 * Security: The GitHub Fine-grained PAT is stored ONLY in the admin's own browser localStorage.
 * It is never written into the repository or sent anywhere other than api.github.com.
 */
(() => {
  'use strict';

  const DEFAULT_REPO = {
    owner: 'fuchow9579',
    repo: 'bathroom-catalog',
    branch: 'main',
  };

  function safeName(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'item';
  }

  function dataUrlToBase64(dataUrl) {
    const idx = dataUrl.indexOf(',');
    return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  }

  function versionStamp() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
  }

  function buildPayload({ catalog, products, imgOverrides, specOverrides, addedCount = 0, deletedCount = 0 }) {
    const stamp = versionStamp();
    const clonedProducts = products.map(p => ({
      ...p,
      attrs: p.attrs ? { ...p.attrs } : {},
    }));
    const byId = Object.fromEntries(clonedProducts.map(p => [p.id, p]));
    const binaryFiles = []; // { path, base64, dataUrl }
    let photoCount = 0;
    let drawingCount = 0;

    for (const [key, dataUrl] of Object.entries(imgOverrides || {})) {
      const colon = key.indexOf(':');
      if (colon < 0) continue;
      const kind = key.slice(0, colon);
      const id = key.slice(colon + 1);
      const p = byId[id];
      if (!p || !dataUrl) continue;

      const brandSlug = safeName(p.brand);
      const isJpeg = /^data:image\/jpeg/i.test(dataUrl);
      const ext = isJpeg ? '.jpg' : '.png';

      let targetPath;
      if (kind === 'photo') {
        if (p.image && p.image.toLowerCase().endsWith(ext)) {
          targetPath = p.image;
        } else {
          targetPath = `images/${brandSlug}/${safeName(p.id)}${ext}`;
        }
        p.image = targetPath;
        p.imgV = stamp;
        photoCount++;
      } else if (kind === 'drawing') {
        if (p.drawing && p.drawing.toLowerCase().endsWith(ext)) {
          targetPath = p.drawing;
        } else {
          targetPath = `images/${brandSlug}/drawings/${safeName(p.id)}${ext}`;
        }
        p.drawing = targetPath;
        p.drwV = stamp;
        drawingCount++;
      } else {
        continue;
      }

      binaryFiles.push({
        path: targetPath,
        base64: dataUrlToBase64(dataUrl),
        dataUrl,
      });
    }

    const specCount = Object.keys(specOverrides || {}).length;
    const outCatalog = {
      ...catalog,
      generated: stamp,
      products: clonedProducts,
    };
    const catalogText = '/* Updated via Bathroom Library Admin Mode */\nwindow.CATALOG = ' + JSON.stringify(outCatalog, null, 1) + ';\n';

    const parts = [];
    if (addedCount) parts.push(`+${addedCount} added`);
    if (deletedCount) parts.push(`-${deletedCount} removed`);
    if (photoCount) parts.push(`${photoCount} photo${photoCount === 1 ? '' : 's'}`);
    if (drawingCount) parts.push(`${drawingCount} drawing${drawingCount === 1 ? '' : 's'}`);
    if (specCount) parts.push(`${specCount} spec edit${specCount === 1 ? '' : 's'}`);
    const summary = parts.length ? parts.join(', ') : 'catalogue data';

    return {
      binaryFiles,
      catalogText,
      photoCount,
      drawingCount,
      specCount,
      totalChanges: addedCount + deletedCount + photoCount + drawingCount + specCount,
      summary,
    };
  }

  async function ghRequest(path, token, opts = {}) {
    const res = await fetch(`https://api.github.com${path}`, {
      ...opts,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        ...(opts.headers || {}),
      },
    });
    if (!res.ok) {
      let msg = `GitHub API error (${res.status})`;
      try {
        const j = await res.json();
        if (j && j.message) msg = `${msg}: ${j.message}`;
      } catch {}
      if (res.status === 401) msg = 'Invalid or expired GitHub Token (HTTP 401). Please update your token.';
      if (res.status === 403) msg = 'Permission denied (HTTP 403). Ensure your Fine-grained Token has Contents: Read & write for this repo.';
      throw new Error(msg);
    }
    return res.json();
  }

  function decodeBase64Utf8(b64) {
    const bin = atob(b64.replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  window.pushChangesToGitHub = async function pushChangesToGitHub({
    token,
    owner = DEFAULT_REPO.owner,
    repo = DEFAULT_REPO.repo,
    branch = DEFAULT_REPO.branch,
    catalog,
    products,
    imgOverrides,
    specOverrides,
    addedCount = 0,
    deletedCount = 0,
    onProgress,
  }) {
    if (!token || !token.trim()) throw new Error('Please enter your GitHub Personal Access Token first.');
    token = token.trim();

    const payload = buildPayload({ catalog, products, imgOverrides, specOverrides, addedCount, deletedCount });
    if (payload.totalChanges === 0) {
      throw new Error('No pending changes to push.');
    }

    const report = (msg) => { if (onProgress) onProgress(msg); };
    const base = `/repos/${owner}/${repo}`;

    report('Connecting to GitHub…');
    const refData = await ghRequest(`${base}/git/ref/heads/${encodeURIComponent(branch)}`, token);
    const baseCommitSha = refData.object.sha;
    const commitData = await ghRequest(`${base}/git/commits/${baseCommitSha}`, token);
    const baseTreeSha = commitData.tree.sha;

    // Fetch current index.html so we can bump ?v= for immediate cache-busting on all devices
    let updatedIndexHtml = null;
    try {
      const idxFile = await ghRequest(`${base}/contents/index.html?ref=${encodeURIComponent(branch)}`, token);
      if (idxFile && idxFile.content) {
        const curHtml = decodeBase64Utf8(idxFile.content);
        const stamp = versionStamp();
        const nextHtml = curHtml.replace(/\?v=[A-Za-z0-9_-]+/g, `?v=${stamp}`);
        if (nextHtml !== curHtml) updatedIndexHtml = nextHtml;
      }
    } catch {
      // non-fatal: skip cache bump if index.html couldn't be read
    }

    const treeItems = [];
    const totalUploads = payload.binaryFiles.length + 1 + (updatedIndexHtml ? 1 : 0);
    let done = 0;

    // 1. Upload every changed photo/drawing blob
    for (const f of payload.binaryFiles) {
      done++;
      report(`Uploading ${done}/${totalUploads}: ${f.path.split('/').pop()}…`);
      const blob = await ghRequest(`${base}/git/blobs`, token, {
        method: 'POST',
        body: JSON.stringify({ content: f.base64, encoding: 'base64' }),
      });
      treeItems.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
    }

    // 2. Upload updated data/catalog.js
    done++;
    report(`Uploading ${done}/${totalUploads}: data/catalog.js…`);
    const catBlob = await ghRequest(`${base}/git/blobs`, token, {
      method: 'POST',
      body: JSON.stringify({ content: payload.catalogText, encoding: 'utf-8' }),
    });
    treeItems.push({ path: 'data/catalog.js', mode: '100644', type: 'blob', sha: catBlob.sha });

    // 3. Upload cache-busted index.html
    if (updatedIndexHtml) {
      done++;
      report(`Uploading ${done}/${totalUploads}: index.html…`);
      const idxBlob = await ghRequest(`${base}/git/blobs`, token, {
        method: 'POST',
        body: JSON.stringify({ content: updatedIndexHtml, encoding: 'utf-8' }),
      });
      treeItems.push({ path: 'index.html', mode: '100644', type: 'blob', sha: idxBlob.sha });
    }

    // 4. Create new tree & commit & update branch ref (1 atomic commit!)
    report('Creating GitHub commit…');
    const newTree = await ghRequest(`${base}/git/trees`, token, {
      method: 'POST',
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeItems }),
    });

    const newCommit = await ghRequest(`${base}/git/commits`, token, {
      method: 'POST',
      body: JSON.stringify({
        message: `Admin update: ${payload.summary}`,
        tree: newTree.sha,
        parents: [baseCommitSha],
      }),
    });

    await ghRequest(`${base}/git/refs/heads/${encodeURIComponent(branch)}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ sha: newCommit.sha }),
    });

    return {
      commitSha: newCommit.sha,
      commitUrl: `https://github.com/${owner}/${repo}/commit/${newCommit.sha}`,
      summary: payload.summary,
      totalChanges: payload.totalChanges,
      updatedCatalog: payload.catalogText,
      appliedFiles: payload.binaryFiles.map(f => f.path),
    };
  };

  window.exportChangesZip = async function exportChangesZip({ catalog, products, imgOverrides, specOverrides, addedCount = 0, deletedCount = 0 }) {
    if (typeof window.JSZip !== 'function') {
      throw new Error('JSZip library failed to load.');
    }
    const payload = buildPayload({ catalog, products, imgOverrides, specOverrides, addedCount, deletedCount });
    const zip = new window.JSZip();
    for (const f of payload.binaryFiles) {
      zip.file(f.path, f.base64, { base64: true });
    }
    zip.file('data/catalog.js', payload.catalogText);
    zip.file(
      'README_APPLY.txt',
      `Bathroom Library — Exported Admin Changes\nSummary: ${payload.summary}\n\nTo publish: copy these files into the root of fuchow9579/bathroom-catalog (preserving folders) and push to main.\n`
    );

    const blob = await zip.generateAsync({ type: 'blob' });
    const stamp = versionStamp().slice(0, 12);
    const fileName = `bathroom-catalog-changes-${stamp}.zip`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { fileName, summary: payload.summary, totalChanges: payload.totalChanges };
  };

  window.BL_GITHUB_DEFAULT_REPO = DEFAULT_REPO;
})();
