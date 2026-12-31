/* Bathroom Library — Client-side PowerPoint (.pptx) spec-sheet exporter using PptxGenJS.
 * Layout mirrors the user's "TOTO specifications.ppt" (7.5" × 10.835" portrait sheet),
 * with improved bottom spacing so technical drawings never overlap TEL. / FAX rows.
 */
(() => {
  'use strict';

  function loadImageAsDataUrl(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth;
          canvas.height = img.naturalHeight;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);
          resolve({
            data: canvas.toDataURL('image/png'),
            w: img.naturalWidth,
            h: img.naturalHeight,
          });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function fitBox(imgW, imgH, boxX, boxY, boxW, boxH) {
    if (!imgW || !imgH) return { x: boxX, y: boxY, w: boxW, h: boxH };
    const ratio = Math.min(boxW / imgW, boxH / imgH);
    const w = imgW * ratio;
    const h = imgH * ratio;
    return {
      x: boxX + (boxW - w) / 2,
      y: boxY + (boxH - h) / 2,
      w,
      h,
    };
  }

  function formatSpecLines(text) {
    const clean = (text || '').trim();
    if (!clean) return [{ text: 'DETAILED SPECIFICATIONS:', options: { bold: true, fontFace: 'Times New Roman', fontSize: 10.5 } }];
    return [
      { text: 'DETAILED SPECIFICATIONS:', options: { bold: true, fontFace: 'Times New Roman', fontSize: 10.5, breakLine: true } },
      { text: clean, options: { fontFace: 'Times New Roman', fontSize: 10 } },
    ];
  }

  window.exportProposalPPTX = async function exportProposalPPTX(items, meta, getAssets, onProgress) {
    if (typeof window.PptxGenJS !== 'function') {
      throw new Error('PptxGenJS library failed to load.');
    }
    const pptx = new window.PptxGenJS();
    // Exact portrait dimensions matching "TOTO specifications.ppt"
    pptx.defineLayout({ name: 'SPEC_SHEET', width: 7.5, height: 10.835 });
    pptx.layout = 'SPEC_SHEET';
    pptx.title = 'Finish & Material Specifications';
    pptx.author = meta.contact || 'Bathroom Library';

    const companyLogo = await loadImageAsDataUrl('assets/company-logo.jpg');
    const logoCache = {};
    const getLogo = async (brand) => {
      const key = String(brand || '').toLowerCase();
      if (logoCache[key] !== undefined) return logoCache[key];
      if (key === 'toto') {
        logoCache[key] = await loadImageAsDataUrl('assets/brand-toto-logo.jpg');
      } else {
        logoCache[key] = null;
      }
      return logoCache[key];
    };

    const border = { type: 'solid', pt: 0.75, color: '000000' };
    const noBorder = { type: 'none', pt: 0, color: 'FFFFFF' };
    const cellBase = {
      fontFace: 'Times New Roman',
      fontSize: 10,
      color: '000000',
      valign: 'middle',
      margin: [3, 6, 3, 6],
      border: [border, border, border, border],
    };

    const X = 0.25;
    const Y = 1.42;
    const W_LABEL = 1.33;
    const W_VAL = 2.02;
    const W_LEFT = W_LABEL + W_VAL; // 3.35"
    const W_RIGHT = 3.65;           // 3.65"
    const W_TOTAL = W_LEFT + W_RIGHT; // 7.00"

    // Row heights (total upper table height = 5.53", ending at Y=6.95"; drawing box = 3.30", ending at Y=10.25")
    const rowH = [
      0.42, // R0 DESCRIPTION
      0.27, // R1 ITEM CODE
      0.27, // R2 ORIGIN
      1.68, // R3 DETAILED SPECIFICATIONS
      0.42, // R4 MODEL NO.
      0.42, // R5 FINISH / COLOUR
      0.38, // R6 DIMENSION (mm)
      0.42, // R7 SUPPLIER
      0.44, // R8 ADDRESS
      0.27, // R9 CONTACT
      0.27, // R10 TEL.
      0.27, // R11 FAX
    ];
    const upperH = rowH.reduce((a, b) => a + b, 0); // 5.53"
    const drawH = 3.30; // Bottom full-width drawing area

    for (let i = 0; i < items.length; i++) {
      const { product: p, detailText, finishText, originText } = items[i];
      if (onProgress) onProgress(i + 1, items.length, p.code);
      const slide = pptx.addSlide();
      slide.background = { color: 'FFFFFF' };

      // 0. Company Logo (top left — VSC 万顺昌)
      if (companyLogo) {
        const cbox = fitBox(companyLogo.w, companyLogo.h, 0.25, 0.12, 1.00, 1.08);
        slide.addImage({ data: companyLogo.data, x: cbox.x, y: cbox.y, w: cbox.w, h: cbox.h });
      }

      // 1. Brand Logo (top right)
      const logo = await getLogo(p.brand);
      if (logo) {
        const box = fitBox(logo.w, logo.h, 5.20, 0.30, 2.05, 0.56);
        slide.addImage({ data: logo.data, x: box.x, y: box.y, w: box.w, h: box.h });
      } else {
        slide.addText(p.brand.toUpperCase(), {
          x: 4.95, y: 0.34, w: 2.30, h: 0.48,
          fontFace: 'Arial', fontSize: 22, bold: true, color: '0F2F6B', align: 'right', valign: 'middle',
        });
      }

      // 2. Centered title
      slide.addText('FINISH & MATERIAL SPECIFICATIONS', {
        x: 0.25, y: 1.08, w: 7.00, h: 0.30,
        fontFace: 'Times New Roman', fontSize: 12, bold: true, color: '000000', align: 'center', valign: 'middle',
      });

      // 3. Left specification table (12 rows x 2 cols)
      const desc = (p.name || p.type || '').toUpperCase();
      const originVal = (originText !== undefined && originText !== '')
        ? originText
        : ((p.attrs && p.attrs.Origin) || '');
      const finish = (finishText !== undefined && finishText !== '')
        ? finishText
        : (p.attrs && p.attrs.Colour ? p.attrs.Colour : 'Please refer to the photo');

      const rows = [
        [
          { text: 'DESCRIPTION', options: { ...cellBase, valign: 'middle' } },
          { text: desc, options: { ...cellBase, bold: false } },
        ],
        [
          { text: 'ITEM CODE', options: { ...cellBase } },
          { text: '', options: { ...cellBase } },
        ],
        [
          { text: 'ORIGIN', options: { ...cellBase } },
          { text: originVal, options: { ...cellBase } },
        ],
        [
          {
            text: formatSpecLines(detailText),
            options: { ...cellBase, colspan: 2, valign: 'top', margin: [6, 6, 6, 6] },
          },
          { text: '', options: { ...cellBase, border: [noBorder, border, border, noBorder] } },
        ],
        [
          { text: 'MODEL NO.', options: { ...cellBase } },
          { text: p.code || '', options: { ...cellBase, bold: true } },
        ],
        [
          { text: 'FINISH /\nCOLOUR', options: { ...cellBase } },
          { text: finish, options: { ...cellBase } },
        ],
        [
          { text: 'DIMENSION\n(mm)', options: { ...cellBase } },
          { text: 'As per drawing', options: { ...cellBase } },
        ],
        [
          { text: 'SUPPLIER', options: { ...cellBase } },
          { text: meta.supplier || 'VSC Building Products Co. Ltd', options: { ...cellBase } },
        ],
        [
          { text: 'ADDRESS', options: { ...cellBase } },
          { text: meta.address || '41 Lockhart Road, East Town Building, Wan Chai', options: { ...cellBase, fontSize: 9.5 } },
        ],
        [
          { text: 'CONTACT', options: { ...cellBase } },
          { text: meta.contact || '', options: { ...cellBase } },
        ],
        [
          { text: 'TEL.', options: { ...cellBase } },
          { text: meta.tel || '', options: { ...cellBase } },
        ],
        [
          { text: 'FAX', options: { ...cellBase } },
          { text: meta.fax || 'N/A', options: { ...cellBase } },
        ],
      ];

      slide.addTable(rows, {
        x: X, y: Y, w: W_LEFT,
        colW: [W_LABEL, W_VAL],
        rowH,
        autoPage: false,
      });

      // 4. Right product photo cell border + fitted image
      slide.addShape(pptx.ShapeType.rect, {
        x: X + W_LEFT, y: Y, w: W_RIGHT, h: upperH,
        fill: { color: 'FFFFFF' }, line: { color: '000000', width: 0.75 },
      });

      const assets = await getAssets(p);
      const photo = await loadImageAsDataUrl(assets.photoSrc);
      if (photo) {
        const pad = 0.28;
        const box = fitBox(photo.w, photo.h, X + W_LEFT + pad, Y + pad, W_RIGHT - pad * 2, upperH - pad * 2);
        slide.addImage({ data: photo.data, x: box.x, y: box.y, w: box.w, h: box.h });
      } else {
        slide.addText('No product photo', {
          x: X + W_LEFT, y: Y, w: W_RIGHT, h: upperH,
          fontFace: 'Times New Roman', fontSize: 10, color: '888888', align: 'center', valign: 'middle',
        });
      }

      // 5. Bottom full-width Technical Drawing cell border + fitted drawing
      const drawY = Y + upperH;
      slide.addShape(pptx.ShapeType.rect, {
        x: X, y: drawY, w: W_TOTAL, h: drawH,
        fill: { color: 'FFFFFF' }, line: { color: '000000', width: 0.75 },
      });

      const drawing = await loadImageAsDataUrl(assets.drawingSrc);
      if (drawing) {
        const pad = 0.16;
        const box = fitBox(drawing.w, drawing.h, X + pad, drawY + pad, W_TOTAL - pad * 2, drawH - pad * 2);
        slide.addImage({ data: drawing.data, x: box.x, y: box.y, w: box.w, h: box.h });
      } else {
        slide.addText('Technical drawing not available', {
          x: X, y: drawY, w: W_TOTAL, h: drawH,
          fontFace: 'Times New Roman', fontSize: 10, color: '888888', align: 'center', valign: 'middle',
        });
      }

      // 6. Footer note
      slide.addText('Note: All recommended installation dimension are for reference only', {
        x: X, y: drawY + drawH + 0.16, w: W_TOTAL, h: 0.28,
        fontFace: 'Times New Roman', fontSize: 9.5, color: '000000', align: 'left', valign: 'middle',
      });
    }

    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const fileName = `Proposal_Specifications_${stamp}.pptx`;
    await pptx.writeFile({ fileName });
    return fileName;
  };

  /* ---------- Client-side PDF exporter (mirrors exact 7.5" x 10.835" PPTX layout) ---------- */
  function loadHtmlImage(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      if (/^https?:/i.test(src)) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function wrapCanvasText(ctx, text, maxWidth) {
    const out = [];
    const rawLines = String(text || '').split('\n');
    for (const raw of rawLines) {
      if (!raw) { out.push(''); continue; }
      let line = '';
      for (const ch of raw) {
        const test = line + ch;
        if (ctx.measureText(test).width > maxWidth && line) {
          // break on last space if ASCII word
          const sp = line.lastIndexOf(' ');
          if (sp > 0 && /[\x20-\x7e]/.test(ch)) {
            out.push(line.slice(0, sp));
            line = line.slice(sp + 1) + ch;
          } else {
            out.push(line);
            line = ch;
          }
        } else {
          line = test;
        }
      }
      if (line) out.push(line);
    }
    return out;
  }

  window.exportProposalPDF = async function exportProposalPDF(items, meta, getAssets, onProgress) {
    const jsPDFCtor = window.jspdf && window.jspdf.jsPDF;
    if (typeof jsPDFCtor !== 'function') {
      throw new Error('jsPDF library failed to load.');
    }

    const PAGE_W = 7.5;
    const PAGE_H = 10.835;
    const DPI = 200;
    const px = n => n * DPI;

    const pdf = new jsPDFCtor({
      orientation: 'portrait',
      unit: 'in',
      format: [PAGE_W, PAGE_H],
      compress: true,
    });

    const companyLogo = await loadHtmlImage('assets/company-logo.jpg');
    const logoCache = {};
    const getLogo = async (brand) => {
      const key = String(brand || '').toLowerCase();
      if (logoCache[key] !== undefined) return logoCache[key];
      logoCache[key] = key === 'toto' ? await loadHtmlImage('assets/brand-toto-logo.jpg') : null;
      return logoCache[key];
    };

    const X = 0.25;
    const Y = 1.42;
    const W_LABEL = 1.33;
    const W_VAL = 2.02;
    const W_LEFT = W_LABEL + W_VAL;
    const W_RIGHT = 3.65;
    const W_TOTAL = W_LEFT + W_RIGHT;

    const rowH = [0.42, 0.27, 0.27, 1.68, 0.42, 0.42, 0.38, 0.42, 0.44, 0.27, 0.27, 0.27];
    const upperH = rowH.reduce((a, b) => a + b, 0);
    const drawH = 3.30;
    const FONT = '"Times New Roman", "Noto Serif TC", "PingFang TC", Georgia, serif';

    for (let i = 0; i < items.length; i++) {
      const { product: p, detailText, finishText, originText } = items[i];
      if (onProgress) onProgress(i + 1, items.length, p.code);

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(px(PAGE_W));
      canvas.height = Math.round(px(PAGE_H));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // 0. Company Logo (top left)
      if (companyLogo) {
        const cb = fitBox(companyLogo.naturalWidth, companyLogo.naturalHeight, 0.25, 0.12, 1.00, 1.08);
        ctx.drawImage(companyLogo, px(cb.x), px(cb.y), px(cb.w), px(cb.h));
      }

      // 1. Brand Logo (top right)
      const logo = await getLogo(p.brand);
      if (logo) {
        const lb = fitBox(logo.naturalWidth, logo.naturalHeight, 5.20, 0.30, 2.05, 0.56);
        ctx.drawImage(logo, px(lb.x), px(lb.y), px(lb.w), px(lb.h));
      } else {
        ctx.fillStyle = '#0f2f6b';
        ctx.font = `bold ${Math.round(px(0.30))}px Arial, sans-serif`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(p.brand || '').toUpperCase(), px(7.25), px(0.58));
      }

      // 2. Centered title
      ctx.fillStyle = '#000000';
      ctx.font = `bold ${Math.round(px(12 / 72))}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('FINISH & MATERIAL SPECIFICATIONS', px(3.75), px(1.23));

      // 3. Draw table borders
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = Math.max(1.5, px(0.75 / 72));
      ctx.strokeRect(px(X), px(Y), px(W_TOTAL), px(upperH + drawH));

      // Vertical dividers
      ctx.beginPath();
      ctx.moveTo(px(X + W_LEFT), px(Y));
      ctx.lineTo(px(X + W_LEFT), px(Y + upperH));
      ctx.stroke();

      // Draw row contents
      const desc = (p.name || p.type || '').toUpperCase();
      const originVal = (originText !== undefined && originText !== '')
        ? originText
        : ((p.attrs && p.attrs.Origin) || '');
      const finish = (finishText !== undefined && finishText !== '')
        ? finishText
        : (p.attrs && p.attrs.Colour ? p.attrs.Colour : 'Please refer to the photo');

      const rowDefs = [
        { label: 'DESCRIPTION', val: desc },
        { label: 'ITEM CODE', val: '' },
        { label: 'ORIGIN', val: originVal },
        { merged: true, title: 'DETAILED SPECIFICATIONS:', val: (detailText || '').trim() },
        { label: 'MODEL NO.', val: p.code || '', boldVal: true },
        { label: 'FINISH /\nCOLOUR', val: finish },
        { label: 'DIMENSION\n(mm)', val: 'As per drawing' },
        { label: 'SUPPLIER', val: meta.supplier || 'VSC Building Products Co. Ltd' },
        { label: 'ADDRESS', val: meta.address || '41 Lockhart Road, East Town Building, Wan Chai', small: true },
        { label: 'CONTACT', val: meta.contact || '' },
        { label: 'TEL.', val: meta.tel || '' },
        { label: 'FAX', val: meta.fax || 'N/A' },
      ];

      let cy = Y;
      ctx.textAlign = 'left';
      for (let r = 0; r < rowDefs.length; r++) {
        const rh = rowH[r];
        const def = rowDefs[r];

        if (r > 0) {
          ctx.beginPath();
          ctx.moveTo(px(X), px(cy));
          ctx.lineTo(px(X + W_LEFT), px(cy));
          ctx.stroke();
        }
        if (!def.merged) {
          ctx.beginPath();
          ctx.moveTo(px(X + W_LABEL), px(cy));
          ctx.lineTo(px(X + W_LABEL), px(cy + rh));
          ctx.stroke();

          // Label
          const lFontPt = 9.5;
          const lSize = px(lFontPt / 72);
          ctx.fillStyle = '#000000';
          ctx.font = `normal ${Math.round(lSize)}px ${FONT}`;
          ctx.textBaseline = 'middle';
          const lLines = wrapCanvasText(ctx, def.label, px(W_LABEL - 0.14));
          const lStep = lSize * 1.2;
          const lStartY = px(cy + rh / 2) - ((lLines.length - 1) * lStep) / 2;
          lLines.forEach((ln, li) => ctx.fillText(ln, px(X + 0.08), lStartY + li * lStep));

          // Value
          const vFontPt = def.small ? 9.2 : 9.8;
          const vSize = px(vFontPt / 72);
          ctx.font = `${def.boldVal ? 'bold' : 'normal'} ${Math.round(vSize)}px ${FONT}`;
          const vLines = wrapCanvasText(ctx, def.val, px(W_VAL - 0.14));
          const vStep = vSize * 1.22;
          const vStartY = px(cy + rh / 2) - ((vLines.length - 1) * vStep) / 2;
          vLines.slice(0, 3).forEach((ln, li) => ctx.fillText(ln, px(X + W_LABEL + 0.08), vStartY + li * vStep));
        } else {
          // Merged DETAILED SPECIFICATIONS cell
          const tSize = px(10.2 / 72);
          const bSize = px(9.6 / 72);
          ctx.fillStyle = '#000000';
          ctx.textBaseline = 'top';
          ctx.font = `bold ${Math.round(tSize)}px ${FONT}`;
          ctx.fillText(def.title, px(X + 0.08), px(cy + 0.08));
          if (def.val) {
            ctx.font = `normal ${Math.round(bSize)}px ${FONT}`;
            const bLines = wrapCanvasText(ctx, def.val, px(W_LEFT - 0.16));
            const bStep = bSize * 1.28;
            let ty = px(cy + 0.08) + tSize * 1.45;
            const maxY = px(cy + rh - 0.08);
            for (const ln of bLines) {
              if (ty + bSize > maxY) break;
              ctx.fillText(ln, px(X + 0.08), ty);
              ty += bStep;
            }
          }
        }
        cy += rh;
      }

      // Horizontal divider above drawing box
      const drawY = Y + upperH;
      ctx.beginPath();
      ctx.moveTo(px(X), px(drawY));
      ctx.lineTo(px(X + W_TOTAL), px(drawY));
      ctx.stroke();

      // 4. Product photo (right cell)
      const assets = await getAssets(p);
      const photo = await loadHtmlImage(assets.photoSrc);
      if (photo) {
        const pad = 0.28;
        const pb = fitBox(photo.naturalWidth, photo.naturalHeight, X + W_LEFT + pad, Y + pad, W_RIGHT - pad * 2, upperH - pad * 2);
        ctx.drawImage(photo, px(pb.x), px(pb.y), px(pb.w), px(pb.h));
      } else {
        ctx.fillStyle = '#888888';
        ctx.font = `normal ${Math.round(px(10 / 72))}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('No product photo', px(X + W_LEFT + W_RIGHT / 2), px(Y + upperH / 2));
      }

      // 5. Technical drawing (bottom full-width cell)
      const drawing = await loadHtmlImage(assets.drawingSrc);
      if (drawing) {
        const pad = 0.16;
        const db = fitBox(drawing.naturalWidth, drawing.naturalHeight, X + pad, drawY + pad, W_TOTAL - pad * 2, drawH - pad * 2);
        ctx.drawImage(drawing, px(db.x), px(db.y), px(db.w), px(db.h));
      } else {
        ctx.fillStyle = '#888888';
        ctx.font = `normal ${Math.round(px(10 / 72))}px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Technical drawing not available', px(X + W_TOTAL / 2), px(drawY + drawH / 2));
      }

      // 6. Footer note
      ctx.fillStyle = '#000000';
      ctx.font = `normal ${Math.round(px(9.5 / 72))}px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('Note: All recommended installation dimension are for reference only', px(X), px(drawY + drawH + 0.30));

      if (i > 0) pdf.addPage([PAGE_W, PAGE_H], 'portrait');
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, PAGE_W, PAGE_H, undefined, 'FAST');
    }

    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const fileName = `Proposal_Specifications_${stamp}.pdf`;
    pdf.save(fileName);
    return fileName;
  };
})();
