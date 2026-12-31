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
        : ((p.attrs && p.attrs.Origin) || meta.origin || '');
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
})();
