"""Hand-curated product list for the TOTO NEOREST & WASHLET brochure.

The brochure uses free-form magazine spreads (not a grid), so product photos are cropped
from manually measured regions (PDF points on the 1190 x 842 spread).
"""
import json, os
import pymupdf as fitz

BASE = os.path.join(os.path.dirname(__file__), '..')
SRC = os.path.join(BASE, 'src', 'neorest.pdf')
OUT_IMG = os.path.join(BASE, 'site', 'images', 'toto')
OUT_JSON = os.path.join(BASE, 'data', 'toto_neorest_raw.json')

SRC_NAME = 'NEOREST & WASHLET Brochure'

P = [
    # ---- NEOREST smart toilets ----
    dict(code='CS903KVF', name='NEOREST NX Actilight', series='NEOREST NX', page=8,
         clip=(920, 383, 1140, 669), installation='Floor Standing',
         specs=['Smart Toilet (Integrated)', 'Size: 800 x 468 x 565mm', 'Tornado Flush (3L/3.8L)',
                'S-Trap, 305mm Rough-In', 'Colour: Nickel', 'External sensor']),
    dict(code='CS911VT/TCF87320GHK#NW1', name='NEOREST LS (Nickel)', series='NEOREST LS', page=10,
         clip=(256, 345, 446, 631), installation='Floor Standing',
         variants=['CS911VT/TCF87320GHK#NW1 (Nickel)', 'CS911VT/TCF87220GHK#NW1 (Black)', 'CS911VT/TCF87120GHK#NW1 (Silver)'],
         specs=['Smart Toilet (Integrated)', 'Size: 725 x 411 x 497mm', 'Tornado Flush (3L/3.8L)',
                'S-Trap, 305mm Rough-In', '(P-Trap 120-130mm Rough-In, 3L/4.5L Also Available)',
                'Colours: Nickel / Black / Silver']),
    dict(code='CS921VT/TCF83410GHK#NW1', name='NEOREST RS', series='NEOREST RS', page=11,
         clip=(243, 372, 485, 615), installation='Floor Standing',
         variants=['CS921VT/TCF83410GHK#NW1 (S-Trap)', 'CS921PVT/TCF83410GHK#NW1 (P-Trap)'],
         specs=['Smart Toilet (Integrated)', 'Size: 690 x 386 x 515mm', 'Tornado Flush (3L/3.8L)',
                'S-Trap, 305mm Rough-In', '(CS921PVT: P-Trap 120-155mm Rough-In, 3L/4.5L)', 'Colour: White']),
    dict(code='CS921VT/TCF85510GHK#NW1', name='NEOREST AS', series='NEOREST AS', page=12,
         clip=(259, 387, 453, 678), installation='Floor Standing',
         variants=['CS921VT/TCF85510GHK#NW1 (S-Trap)', 'CS921PVT/TCF85510GHK#NW1 (P-Trap)'],
         specs=['Smart Toilet (Integrated)', 'Size: 692 x 386 x 512mm', 'Tornado Flush (3L/3.8L)',
                'S-Trap, 305mm Rough-In', '(CS921PVT: P-Trap 120-155mm Rough-In, 3L/4.5L)', 'Colour: Silver', 'External sensor']),
    dict(code='CW927PZT/TCF95380GHK#NW1', name='NEOREST WX', series='NEOREST WX', page=13,
         clip=(49, 176, 243, 369), installation='Wall Hung',
         specs=['Smart Toilet (Wall Hung)', 'Size: 675 x 449 x 447mm', 'Tornado Flush (3L/4.5L)',
                'P-Trap, 220mm Rough-In', 'Colour: Silver', 'External sensor']),
    # ---- WASHLET+ (toilet + washlet sets) ----
    dict(code='CW542EB/TCF802C2Z', name='WASHLET+ RW', series='WASHLET+ RW', page=21,
         clip=(40, 80, 330, 380), installation='Wall Hung',
         specs=['WASHLET+ Toilet Set (D-Shape Wall Hung)', 'Size: 589 x 391 x 435mm', 'Tornado Flush (3L/4.5L)',
                'P-Trap, 220mm Rough-In', 'Concealed cables & water hose']),
    dict(code='CW522EB/TCF804C2Z', name='WASHLET+ SW', series='WASHLET+ SW', page=21,
         clip=(40, 500, 330, 800), installation='Wall Hung',
         specs=['WASHLET+ Toilet Set (Square Wall Hung)', 'Size: 580 x 380 x 443mm', 'Tornado Flush (3L/4.5L)',
                'P-Trap, 220mm Rough-In', 'Concealed cables & water hose']),
    dict(code='CW766PEB/SW766HK+TCF34570GAA', name='WASHLET Toilet Set (with Remote)', series='WASHLET Set', page=23,
         clip=(0, 10, 340, 415), installation='Close Coupled',
         specs=['Close Coupled Toilet + WASHLET (D-Shape)', 'Size: 724 x 408 x 777mm', 'Tornado Flush (3L/6L)',
                'P-Trap, 180mm Rough-In', 'Remote control']),
    dict(code='CW766PEB/SW766HK+TCF33370GAA', name='WASHLET Toilet Set', series='WASHLET Set', page=23,
         clip=(0, 425, 340, 835), installation='Close Coupled',
         specs=['Close Coupled Toilet + WASHLET (D-Shape)', 'Size: 724 x 408 x 777mm', 'Tornado Flush (3L/6L)',
                'P-Trap, 180mm Rough-In']),
    # ---- WASHLET electronic bidet seats ----
    dict(code='TCF4731A', name='WASHLET Electronic Bidet Seat', series='WASHLET Seat', page=17,
         clip=(110, 60, 370, 260), kind='seat', specs=['Electronic Bidet Seat', 'Elongated', 'Remote control']),
    dict(code='TCF791HK', name='WASHLET Electronic Bidet Seat', series='WASHLET Seat', page=17,
         clip=(0, 380, 299, 560), kind='seat', specs=['Electronic Bidet Seat', 'Elongated', 'Remote control']),
    dict(code='TCF34320GAA', name='WASHLET Electronic Bidet Seat', series='WASHLET Seat', page=17,
         clip=(300, 290, 596, 440), kind='seat', specs=['Electronic Bidet Seat', 'D-Shape', 'Remote control']),
    dict(code='TCF23410AAA', name='WASHLET Electronic Bidet Seat', series='WASHLET Seat', page=17,
         clip=(100, 675, 370, 815), kind='seat', specs=['Electronic Bidet Seat', 'Elongated']),
    dict(code='TCF33320GAA', name='WASHLET Electronic Bidet Seat', series='WASHLET Seat', page=17,
         clip=(260, 560, 560, 720), kind='seat', specs=['Electronic Bidet Seat', 'D-Shape']),
]


def main():
    doc = fitz.open(SRC)
    os.makedirs(OUT_IMG, exist_ok=True)
    out = []
    for p in P:
        fname = 'neo_' + ''.join(c if c.isalnum() else '_' for c in p['code']).strip('_') + '.jpg'
        doc[p['page'] - 1].get_pixmap(clip=fitz.Rect(p['clip']), dpi=200).save(os.path.join(OUT_IMG, fname), jpg_quality=85)
        q = {k: v for k, v in p.items() if k != 'clip'}
        q.update(image=fname, source=SRC_NAME)
        out.append(q)
    json.dump(out, open(OUT_JSON, 'w'), indent=1, ensure_ascii=False)
    print(len(out), 'neorest/washlet products')


if __name__ == '__main__':
    main()
