"""Extract products + product images from the TOTO Sanitary Catalogue 2026 (grid-layout pages).

Each product on a grid page is a bold model code (AvenirNext-DemiBold ~10pt) with spec lines
(AvenirNext-Regular ~7pt) underneath and a product photo directly above it.
"""
import json, re, sys, os
import pymupdf as fitz

SRC = os.path.join(os.path.dirname(__file__), '..', 'src', 'sanitary_orig.pdf')
OUT_IMG = os.path.join(os.path.dirname(__file__), '..', 'site', 'images', 'toto')
OUT_JSON = os.path.join(os.path.dirname(__file__), '..', 'data', 'toto_sanitary_raw.json')

# page -> (category, subcategory)
PAGES = {
    8: ('Toilets', 'One Piece'),
    10: ('Toilets', 'Close Coupled'), 11: ('Toilets', 'Close Coupled'),
    13: ('Toilets', 'Back to Wall'),
    14: ('Toilets', 'Wall Hung'), 15: ('Toilets', 'Wall Hung'),
    20: ('Basins', 'Countertop'), 21: ('Basins', 'Countertop'), 23: ('Basins', 'Countertop'),
    24: ('Basins', 'Countertop'), 25: ('Basins', 'Countertop'), 26: ('Basins', 'Countertop'),
    27: ('Basins', 'Self-Rimming'), 28: ('Basins', 'Semi-Recessed'),
    29: ('Basins', 'Wall Hung'), 30: ('Basins', 'Under-Counter'), 31: ('Basins', 'Under-Counter'),
    37: ('Bathtubs', None), 38: ('Bathtubs', None),
}
# accessories / components the user does not want
EXCLUDE = re.compile(r'^(WH\d|MB\d|DCE|TREF|DUE|PCS|TC\d|TCF)')
CODE_RE = re.compile(r'^[A-Z]{1,4}\d[A-Z0-9#\-/ ]*$')
SECTION_MAP = {
    'OnePieceToilet': 'One Piece', 'CloseCoupledToilet': 'Close Coupled', 'WallFacedToilet': 'Back to Wall',
    'WallHungToilet': 'Wall Hung', 'ConsoleLavatory': 'Countertop', 'Self-RimmingLavatory': 'Self-Rimming',
    'PedestalLavatory': 'Pedestal', 'FloorStandingLavatory': 'Floor Standing', 'SemiRecessedLavatory': 'Semi-Recessed',
    'WallHungLavatory': 'Wall Hung', 'UnderCounterLavatory': 'Under-Counter',
}


def spans(page):
    out = []
    for b in page.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            for s in l['spans']:
                t = s['text'].strip()
                if t:
                    out.append(dict(t=t, bbox=fitz.Rect(s['bbox']), font=s['font'], size=s['size']))
    return out


def main():
    doc = fitz.open(SRC)
    os.makedirs(OUT_IMG, exist_ok=True)
    products = []
    for pno, (cat, sub) in PAGES.items():
        page = doc[pno - 1]
        ss = spans(page)
        imgs = [fitz.Rect(i['bbox']) for i in page.get_image_info()]
        imgs = [r for r in imgs if r.width > 35 and r.height > 35 and r.y0 > 75]
        heads = [s for s in ss if 'DemiBold' in s['font'] and s['size'] >= 9 and CODE_RE.match(s['t'])
                 and '#M' not in s['t'][3:] or ('DemiBold' in s['font'] and s['size'] >= 9 and s['t'].startswith('PJS'))]
        # drop colour-variant lines like "L4704E #MW/#MBE/#MGR/#MBL"
        heads = [h for h in heads if not re.search(r' #\w+/#', h['t'])]
        heads.sort(key=lambda h: (round(h['bbox'].y0), h['bbox'].x0))
        regs = [s for s in ss if 'DemiBold' not in s['font'] and s['size'] < 9]
        # spaced-out section titles, e.g. "P e d e s t a l  L a v a t o r y"
        titles = []
        for s in ss:
            if re.fullmatch(r'(?:[A-Za-z\-] ){4,}.*', s['t'] + ' ') and s['bbox'].y0 > 50:
                joined = s['t'].replace(' ', '')
                for key, name in SECTION_MAP.items():
                    if joined.lower().startswith(key.lower()):
                        titles.append((s['bbox'].y0, name))
        titles.sort()
        prev_img = {}
        for i, h in enumerate(heads):
            code = re.sub(r'\s+', '', h['t'])
            hb = h['bbox']
            # spec lines: below the code, same column, until next heading in that column
            nxt = min([g['bbox'].y0 for g in heads if g is not h and abs(g['bbox'].x0 - hb.x0) < 15 and g['bbox'].y0 > hb.y0 + 2] + [hb.y0 + 90])
            specs = [r['t'] for r in sorted(regs, key=lambda r: r['bbox'].y0)
                     if abs(r['bbox'].x0 - hb.x0) < 15 and hb.y1 - 3 < r['bbox'].y0 < nxt]
            # stacked code sharing the photo of the code above it
            above = [g for g in heads if g is not h and abs(g['bbox'].x0 - hb.x0) < 15 and 0 < hb.y0 - g['bbox'].y0 < 60]
            if above and id(above[-1]) in prev_img:
                img = prev_img[id(above[-1])]
            else:
                right = [g['bbox'].x0 for g in heads if g['bbox'].x0 > hb.x0 + 30 and abs(g['bbox'].y0 - hb.y0) < 20]
                colx1 = min(right) - 5 if right else min(hb.x0 + 170, page.rect.width)
                cands = [r for r in imgs if r.y1 <= hb.y0 + 6 and hb.y0 - r.y1 < 140
                         and r.x0 < colx1 and r.x1 > hb.x0 - 10 and (r.x0 + r.x1) / 2 > hb.x0 - 25]
                img = None
                if cands:
                    best = max(cands, key=lambda r: r.width * r.height)
                    img = best
            prev_img[id(h)] = img
            if EXCLUDE.match(code):
                continue
            if cat == 'Toilets' and not code.startswith('C'):
                continue
            psub = sub
            for ty, name in titles:
                if ty < hb.y0:
                    psub = name
            # pedestal / half pedestal printed as its own code next to the basin -> merge
            if specs and specs[0] in ('Pedestal', 'Half Pedestal') and products and products[-1]['page'] == pno:
                base = products[-1]
                base['code'] = base['code'] + ' + ' + code
                base['specs'].append(f'{specs[0]}: {code}')
                continue
            fname = None
            if img is not None:
                fname = re.sub(r'[^A-Za-z0-9]+', '_', code).strip('_') + '.jpg'
                clip = fitz.Rect(img.x0 - 4, img.y0 - 4, img.x1 + 4, min(img.y1 + 4, hb.y0 - 1))
                pix = page.get_pixmap(clip=clip, dpi=220)
                pix.save(os.path.join(OUT_IMG, fname), jpg_quality=85)
            products.append(dict(code=code, category=cat, subcategory=psub, specs=specs,
                                 image=fname, source='Sanitary Catalogue 2026', page=pno))
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    json.dump(products, open(OUT_JSON, 'w'), indent=1, ensure_ascii=False)
    print(len(products), 'products;', sum(1 for p in products if not p['image']), 'without image')
    for p in products:
        print(p['page'], p['subcategory'], p['code'], p['image'] is not None, ' | '.join(p['specs'])[:110])


if __name__ == '__main__':
    main()
