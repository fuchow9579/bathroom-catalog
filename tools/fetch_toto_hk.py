"""Fetch official English metadata and technical DRAWING PNGs from hk.toto.com/en.

Uses the cached product index in data/toto_hk_api_en.json (from
https://toto.codauat.com/wp-json/api/v1/en/products) and scrapes each matched
product page's server-rendered RSC payload for its downloads -> DRAWING URL.
"""
import concurrent.futures
import json
import os
import re
import time
import urllib.request
from PIL import Image
import io

BASE = os.path.join(os.path.dirname(__file__), '..')
API_PATH = os.path.join(BASE, 'data', 'toto_hk_api_en.json')
CATALOG_JS = os.path.join(BASE, 'site', 'data', 'catalog.js')
DRAW_DIR = os.path.join(BASE, 'site', 'images', 'toto', 'drawings')
META_OUT = os.path.join(BASE, 'data', 'toto_hk_meta.json')

HEADERS = {'User-Agent': 'Mozilla/5.0 (compatible; CatalogBuilder/1.0)'}

# Verified aliases where the 2026 catalogue model code differs slightly from hk.toto.com's SKU
ALIASES = {
    'CW166SPB': 'CW166RPB',
    'CW631RPJ/SW631NJP': 'CW631PJ / SW631JP',
    'CW766PBF/SW766HKBF': 'CW766PB / SW766HK',
    'L5616E': 'L5616CE#XW',
    'L5615E': 'L5615CE#XW',
    'LW818J': 'LW818JW/F',
    'LW813CJ': 'LW813CJW/F',
    'LW643J': 'LW643JW/F',
    'LW246J': 'LW246JW/F',
    'LW898CJ': 'LW898CJW/F',
    'PJY1744HPWE#GW': 'PJY1744HPWET',
    'PJY1724HPWE#GW': 'PJY1724WHPWE',
    'P124LT969PA/P124RT969PA': 'P124L/R#SC1',
    'P164LT969PA/P164RT969PA': 'P164L/R#SC1',
}


def norm(s):
    return re.sub(r'[^a-z0-9]', '', s.lower())


def base(s):
    return re.sub(r'[^a-z0-9]', '', re.split(r'[/+#\s]', s.strip())[0].lower())


def fetch_bytes(url, timeout=25, retries=2):
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception:
            if attempt == retries:
                raise
            time.sleep(0.8 * (attempt + 1))


def extract_drawing_and_specs(html):
    unesc = html.replace('\\"', '"').replace('\\/', '/')
    drawing_url = None
    # Search downloads JSON array
    m = re.search(r'"downloads":(\[[^\]]*\])', unesc)
    if m:
        try:
            dl = json.loads(m.group(1))
            for item in dl:
                if 'drawing' in (item.get('name') or '').lower() and item.get('url'):
                    drawing_url = item['url']
                    break
        except Exception:
            pass
    if not drawing_url:
        m = re.search(r'"name":"DRAWING","url":"(https://[^"]+)"', unesc, re.I)
        if m:
            drawing_url = m.group(1)
    # Extract description/subtitle if present
    desc = None
    m = re.search(r'"description":"([^"]{3,300})"', unesc)
    if m:
        desc = m.group(1)
    return drawing_url, desc


def process_one(task):
    pid, code, api_item = task
    href = api_item['link']['href']
    page_url = 'https://hk.toto.com' + href
    result = {
        'id': pid,
        'code': code,
        'matchedSku': api_item['id'],
        'officialName': api_item['name'],
        'officialUrl': page_url,
        'drawingUrl': None,
        'drawingLocal': None,
        'error': None,
    }
    try:
        html = fetch_bytes(page_url, timeout=20).decode('utf-8', 'ignore')
        drawing_url, _ = extract_drawing_and_specs(html)
        result['drawingUrl'] = drawing_url
        if drawing_url:
            raw = fetch_bytes(drawing_url, timeout=25)
            im = Image.open(io.BytesIO(raw))
            # Flatten transparency onto white background so multiply / light surfaces look crisp
            if im.mode in ('RGBA', 'LA', 'P'):
                bg = Image.new('RGB', im.size, (255, 255, 255))
                if im.mode == 'P':
                    im = im.convert('RGBA')
                bg.paste(im, mask=im.split()[-1] if im.mode in ('RGBA', 'LA') else None)
                im = bg
            else:
                im = im.convert('RGB')
            # Cap max dimension to 1200px (plenty sharp for line drawings & zoom)
            im.thumbnail((1200, 1200), Image.Resampling.LANCZOS)
            fname = re.sub(r'[^a-z0-9]+', '_', pid.lower()).strip('_') + '.png'
            out_file = os.path.join(DRAW_DIR, fname)
            im.save(out_file, 'PNG', optimize=True)
            result['drawingLocal'] = 'images/toto/drawings/' + fname
    except Exception as e:
        result['error'] = str(e)[:120]
    return result


def main():
    os.makedirs(DRAW_DIR, exist_ok=True)
    api = json.load(open(API_PATH))['data']
    cat = json.loads(open(CATALOG_JS).read().split('= ', 1)[1].rstrip().rstrip(';'))

    api_by_id = {it['id']: it for it in api}
    api_by_norm = {}
    api_by_base = {}
    for it in api:
        api_by_norm[norm(it['id'])] = it
        api_by_norm.setdefault(norm(re.sub(r'#\w+', '', it['id'])), it)
        api_by_base.setdefault(base(it['id']), []).append(it)

    tasks = []
    unmatched = []
    for p in cat['products']:
        code = p['code']
        hit = None
        if code in ALIASES:
            hit = api_by_id.get(ALIASES[code])
        if not hit:
            hit = api_by_norm.get(norm(code)) or api_by_norm.get(norm(re.sub(r'#\w+', '', code)))
        if not hit:
            b = base(code)
            if b in api_by_base:
                hit = api_by_base[b][0]
        if hit:
            tasks.append((p['id'], code, hit))
        else:
            unmatched.append(code)

    print(f'Matched {len(tasks)} / {len(cat["products"])}; unmatched: {unmatched}')

    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        for i, res in enumerate(ex.map(process_one, tasks), 1):
            results[res['id']] = res
            if i % 25 == 0 or i == len(tasks):
                ok = sum(1 for r in results.values() if r['drawingLocal'])
                print(f'  progress {i}/{len(tasks)} (drawings saved: {ok})')

    with open(META_OUT, 'w') as f:
        json.dump(results, f, indent=1, ensure_ascii=False)

    n_draw = sum(1 for r in results.values() if r['drawingLocal'])
    n_err = sum(1 for r in results.values() if r['error'])
    no_draw = [r['code'] for r in results.values() if not r['drawingLocal']]
    print(f'DONE: {n_draw} drawings saved, {n_err} errors, {len(no_draw)} matched without drawing')
    if no_draw:
        print('Without drawing:', no_draw[:30])
    errs = [(r['code'], r['error']) for r in results.values() if r['error']]
    if errs:
        print('Errors:', errs[:15])


if __name__ == '__main__':
    main()
