"""Bundle site/ into ONE self-contained HTML file (CSS, JS, data and images inlined as data URIs).

Useful for sharing by AirDrop / email / chat and for opening on phones without any server.
Usage: python3 tools/bundle_single.py <output.html>
"""
import base64, io, json, os, re, sys
from PIL import Image

BASE = os.path.join(os.path.dirname(__file__), '..', 'site')
out_path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(BASE, '..', 'dist', 'catalogue.html')


def data_uri(rel, max_px=720, q=80, grayscale=False):
    im = Image.open(os.path.join(BASE, rel))
    im = im.convert('L') if grayscale else im.convert('RGB')
    im.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'JPEG', quality=q, optimize=True, progressive=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()


html = open(os.path.join(BASE, 'index.html')).read()
css = open(os.path.join(BASE, 'assets', 'styles.css')).read()
js = open(os.path.join(BASE, 'assets', 'app.js')).read()
data_js = open(os.path.join(BASE, 'data', 'catalog.js')).read()
catalog = json.loads(data_js.split('= ', 1)[1].rstrip().rstrip(';'))
for p in catalog['products']:
    if p.get('image'):
        p['image'] = data_uri(p['image'])
    if p.get('drawing'):
        p['drawing'] = data_uri(p['drawing'], max_px=960, q=72, grayscale=True)

# drop external font requests (not available offline / in sandboxed viewers); system font fallback is used
html = re.sub(r'\s*<link rel="preconnect"[^>]*>', '', html)
html = re.sub(r'\s*<link href="https://fonts.googleapis.com[^>]*>', '', html)
html = html.replace('<link rel="stylesheet" href="assets/styles.css">', '<style>\n' + css + '\n</style>')
safe = lambda s: s.replace('</script', '<\\/script')
html = html.replace('<script src="data/catalog.js"></script>',
                    '<script>window.CATALOG = ' + safe(json.dumps(catalog, ensure_ascii=False)) + ';</script>')
html = html.replace('<script src="assets/app.js"></script>', '<script>\n' + safe(js) + '\n</script>')
os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
open(out_path, 'w').write(html)
print(out_path, round(os.path.getsize(out_path) / 1e6, 2), 'MB')
