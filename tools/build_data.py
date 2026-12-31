"""Normalise raw extracted products into the website dataset (site/data/catalog.js).

Classification rules (TOTO):
  Toilets  : Smart Toilet | Close Coupled | Wall Hung | Back to Wall | One Piece | WASHLET Seat
  Basins   : Countertop | Under-Counter | Semi-Recessed | Self-Rimming | Wall Hung | Pedestal | Floor Standing
  Bathtubs : Free-Standing | Apron
Accessories (concealed cisterns, flush plates, flush valves, covers) are excluded upstream.
"""
import json, os, re

BASE = os.path.join(os.path.dirname(__file__), '..')
DATA = os.path.join(BASE, 'data')
OUT = os.path.join(BASE, 'site', 'data', 'catalog.js')

TYPE_ORDER = {
    'Toilets': ['Smart Toilet', 'Close Coupled', 'Wall Hung', 'Back to Wall', 'One Piece', 'WASHLET Seat'],
    'Basins': ['Countertop', 'Under-Counter', 'Semi-Recessed', 'Self-Rimming', 'Wall Hung', 'Pedestal', 'Floor Standing'],
    'Bathtubs': ['Free-Standing', 'Apron'],
}
TYPE_BLURB = {
    ('Toilets', 'Smart Toilet'): 'Integrated toilets and WASHLET sets with automatic cleansing, heated seats and more.',
    ('Toilets', 'Close Coupled'): 'Two-piece toilets with the cistern mounted directly on the bowl.',
    ('Toilets', 'Wall Hung'): 'Floating bowls for a clean floor line; used with a concealed cistern frame.',
    ('Toilets', 'Back to Wall'): 'Floor-standing bowls that sit flush against the wall, hiding all pipework.',
    ('Toilets', 'One Piece'): 'Seamless toilets with the bowl and cistern moulded as a single unit.',
    ('Toilets', 'WASHLET Seat'): 'Electronic bidet seats that upgrade a compatible toilet.',
    ('Basins', 'Countertop'): 'Vessel basins that sit on top of the vanity counter.',
    ('Basins', 'Under-Counter'): 'Basins mounted beneath the counter for a seamless worktop.',
    ('Basins', 'Semi-Recessed'): 'Basins set partly into the counter with the front edge projecting.',
    ('Basins', 'Self-Rimming'): 'Drop-in basins whose rim rests on the counter surface.',
    ('Basins', 'Wall Hung'): 'Compact basins fixed directly to the wall.',
    ('Basins', 'Pedestal'): 'Basins supported by a full or half pedestal.',
    ('Basins', 'Floor Standing'): 'Sculptural one-piece freestanding basins.',
    ('Bathtubs', 'Free-Standing'): 'Statement freestanding tubs in GALALINE artificial marble.',
    ('Bathtubs', 'Apron'): 'Built-in tubs with a finished front apron panel.',
}


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def parse_attrs(specs):
    txt = ' | '.join(specs)
    a = {}
    m = re.search(r'Size:\s*([\d\s x×]+mm|[\d\s x×]+)', txt)
    if m:
        a['Size'] = re.sub(r'\s+', ' ', m.group(1).replace('×', 'x')).strip()
        a['Size'] = a['Size'].replace(' mm', 'mm')
        if not a['Size'].endswith('mm'):
            a['Size'] += 'mm'
        w = re.match(r'(\d+)', a['Size'])
        if w:
            a['_width'] = int(w.group(1))
    m = re.search(r'Flush Volume:\s*([\d.]+L(?:/[\d.]+L)?)', txt) or re.search(r'Flush \(([\d.]+L/[\d.]+L)\)', txt)
    if m:
        a['Flush Volume'] = m.group(1)
    m = re.search(r'\b(P-Trap|S-Trap),\s*(\d+)mm Rough-In', txt)
    if m:
        a['Trap'] = m.group(1)
        a['Rough-In'] = m.group(2) + 'mm'
    for shape in ('Elongated', 'D-Shape', 'Regular', 'Square'):
        if re.search(r'\b' + shape, txt):
            a['Bowl Shape'] = shape
            break
    if 'Tornado Flush' in txt:
        a['Flush Type'] = 'Tornado Flush'
    elif 'Wash Down' in txt:
        a['Flush Type'] = 'Wash Down'
    if 'CEFIONTECT' in txt:
        a['Glaze'] = 'CEFIONTECT'
    m = re.search(r'Material:\s*(\w+)', txt)
    if m:
        a['Material'] = m.group(1).upper() if m.group(1).lower() == 'galaline' else m.group(1)
    m = re.search(r'Colours?:\s*([^|]+)', txt)
    if m:
        a['Colour'] = m.group(1).strip()
    if 'For WASHLET Installation' in txt:
        a['WASHLET Ready'] = 'Yes'
    return a


def width_band(w):
    if w is None:
        return None
    if w < 450:
        return 'Under 450mm'
    if w < 550:
        return '450–549mm'
    if w < 650:
        return '550–649mm'
    return '650mm +'


def main():
    san = json.load(open(os.path.join(DATA, 'toto_sanitary_raw.json')))
    neo = json.load(open(os.path.join(DATA, 'toto_neorest_raw.json')))
    out = []
    prev = None
    for p in san:
        specs = [s for s in p['specs'] if s not in ('Console Lavatory',)]
        cat, typ = p['category'], p['subcategory']
        series = None
        colours = None
        if p['page'] in (20, 21):
            series = 'Matte Colour Editions'
            colours = 'Matte White / Matte Beige / Matte Grey / Matte Black'
            specs = [s.replace(' (White Colour Model Only)', ' (white only)') for s in specs]
        elif p['page'] == 23:
            series = 'Four Season Colours'
            colours = 'Mandarin Orange / Scarlet Red / Forest Green / Ash Blue'
            specs = [s for s in specs if s != 'Four Season Colours']
        elif p['code'].startswith('PJS'):
            series = 'GALALINE'
        if cat == 'Bathtubs':
            if not any('Bathtub' in s for s in specs) and prev and prev['category'] == 'Bathtubs':
                specs = [prev['name']] + specs  # stacked size variant inherits the type line
            idx = next(i for i, s in enumerate(specs) if 'Bathtub' in s)
            first = specs[idx].strip()
            if idx > 0 and specs[idx - 1].strip().endswith('&'):
                first = specs[idx - 1].strip() + ' ' + first  # title wrapped onto two lines
            typ = 'Free-Standing' if 'Free-Standing' in first else 'Apron'
            series = 'GALALINE' if 'Galaline' in first else series
            name = first.replace('Galaline ', '').strip()
        elif cat == 'Toilets':
            name = specs[0] if specs else f'{typ} Toilet'
            name = name.replace(' Wall Faced Toilet', ' Back to Wall Toilet')
            if typ == 'Close Coupled' and 'Close Coupled' not in name:
                name = name.replace(' Toilet', ' Close Coupled Toilet')
            if typ == 'One Piece' and 'One Piece' not in name:
                name = name.replace(' Toilet', ' One Piece Toilet')
            if name == 'Tornado Flush':
                name = 'Tornado Flush Wall Hung Toilet'
        else:
            name = f'{typ} Basin'
        attrs = parse_attrs(specs)
        if colours:
            attrs['Colour'] = colours
        if cat == 'Bathtubs' and 'Colour' in attrs:
            pass
        item = dict(id=slug('toto-' + p['code']), brand='TOTO', code=p['code'], name=name,
                    category=cat, type=typ, series=series, specs=specs, attrs=attrs,
                    image='images/toto/' + p['image'] if p['image'] else None,
                    source=f"{p['source']}, p.{p['page']}")
        out.append(item)
        prev = item

    for p in neo:
        kind = p.get('kind')
        typ = 'WASHLET Seat' if kind == 'seat' else 'Smart Toilet'
        attrs = parse_attrs(p['specs'])
        if p.get('installation'):
            attrs['Installation'] = p['installation']
        item = dict(id=slug('toto-' + p['code']), brand='TOTO', code=p['code'], name=p['name'],
                    category='Toilets', type=typ, series=p['series'], specs=p['specs'], attrs=attrs,
                    variants=p.get('variants'), image='images/toto/' + p['image'],
                    source=f"{p['source']}, p.{p['page']}")
        out.append(item)

    for it in out:
        wb = width_band(it['attrs'].pop('_width', None))
        if it['category'] == 'Basins' and wb:
            it['attrs']['Width'] = wb

    # ensure unique ids
    seen = {}
    for it in out:
        if it['id'] in seen:
            seen[it['id']] += 1
            it['id'] += f"-{seen[it['id']]}"
        else:
            seen[it['id']] = 1

    # merge official TOTO HK metadata (technical drawings, official URLs, official NEOREST/WASHLET English names)
    hk_meta_path = os.path.join(DATA, 'toto_hk_meta.json')
    hk_meta = json.load(open(hk_meta_path)) if os.path.exists(hk_meta_path) else {}
    for it in out:
        meta = hk_meta.get(it['id'])
        if not meta:
            continue
        if meta.get('drawingLocal'):
            it['drawing'] = meta['drawingLocal']
        if meta.get('officialUrl'):
            it['officialUrl'] = meta['officialUrl']
        # Use official TOTO HK English naming for NEOREST / WASHLET products
        if it['type'] in ('Smart Toilet', 'WASHLET Seat') and meta.get('officialName'):
            official = meta['officialName'].replace('Closed-coupled', 'Close-Coupled').replace('Toilet(', 'Toilet (').replace('Neorest ', 'NEOREST ')
            it['name'] = official

    # Consolidated parent series (keeps the Filter sidebar neat when many brands/series exist)
    def series_group_of(s):
        if not s:
            return None
        if s.startswith('NEOREST'):
            return 'NEOREST'
        if s.startswith('WASHLET'):
            return 'WASHLET'
        return s

    for it in out:
        it['seriesGroup'] = series_group_of(it.get('series'))

    catalog = dict(
        generated='2026-12-31',
        brands=[dict(id='toto', name='TOTO', country='Japan',
                     blurb='Japanese sanitaryware pioneer — inventor of the WASHLET and home of NEOREST, CEFIONTECT and TORNADO FLUSH.')],
        categories=[dict(id=slug(c), name=c, types=[dict(id=slug(t), name=t, blurb=TYPE_BLURB.get((c, t), ''))
                                                     for t in ts if any(i['category'] == c and i['type'] == t for i in out)])
                    for c, ts in TYPE_ORDER.items()],
        products=out,
    )
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as f:
        f.write('/* Generated by tools/build_data.py — do not edit by hand */\nwindow.CATALOG = ')
        json.dump(catalog, f, ensure_ascii=False, indent=1)
        f.write(';\n')
    from collections import Counter
    print(len(out), 'products')
    for k, v in Counter((i['category'], i['type']) for i in out).items():
        print(' ', k, v)


if __name__ == '__main__':
    main()
