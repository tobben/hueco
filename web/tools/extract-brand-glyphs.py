#!/usr/bin/env python3
"""Skriver src/ui/brandGlyphs.json: ordmärket "hueco" och monogrammet "h" som SVG-banor (konturer ur Source Serif 4, SIL OFL 1.1).

Varför banor: logotypen och ikonen ska se likadana ut överallt (favicon, ikon, startskärm, ordmärke i appen) utan att vänta på typsnittet.
Körs sällan, bara när ordmärkets vikt, mellanrum eller understreck ändras (kräver `pip install fonttools brotli`):

    python3 tools/extract-brand-glyphs.py            # från web/
    node scripts/make-ios-assets.cjs               # renderar om ikoner, startbilder, OG-bild och startsidans ordmärke

Enhet: 1000 = 1 em, y nedåt, baslinjen vid y = 0.
"""
import json
import os
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, '../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-opsz-normal.woff2')
OUT = os.path.join(HERE, '../src/ui/brandGlyphs.json')

SPACING = -12      # bokstavsavstånd i enheter (-0,012 em, som rubrikerna i appen)
KERN = {('u', 'e'): 0, ('e', 'c'): 0, ('c', 'o'): 0}
GAP_BEFORE_BAR = 54
BAR_W = 520
BAR_H = 104        # lika tjock som h:ets stam (ca 105 vid vikt 600)
BAR_TOP = -86      # understrecket ligger med nederkanten strax under baslinjen (som rundade bokstävers översläng)

font = TTFont(FONT)


def num(v):
    s = ('%.1f' % v).rstrip('0').rstrip('.')
    return '0' if s == '-0' else s


def instance(wght, opsz):
    return instantiateVariableFont(font, {'wght': wght, 'opsz': opsz}, inplace=False)


def glyph(inst, ch, dx=0.0):
    gs = inst.getGlyphSet()
    name = inst.getBestCmap()[ord(ch)]
    pen = SVGPathPen(gs, ntos=num)
    gs[name].draw(TransformPen(pen, (1, 0, 0, -1, dx, 0)))
    bp = BoundsPen(gs)
    gs[name].draw(bp)
    return pen.getCommands(), gs[name].width, bp.bounds


# Ordmärket (vikt 600, optisk storlek 36: rubrikernas storlek)
mi = instance(600, 36)
x = 0.0
parts = []
first_left = None
top = 0
bottom = 0
prev = None
for ch in 'hueco':
    if prev:
        x += KERN.get((prev, ch), 0)
    d, adv, b = glyph(mi, ch, x)
    if first_left is None:
        first_left = x + b[0]
    top = max(top, b[3])
    bottom = min(bottom, b[1])
    parts.append(d)
    x += adv + SPACING
    prev = ch
ink_right = x - SPACING
bar_x = ink_right + GAP_BEFORE_BAR
bar_right = bar_x + BAR_W
view_x = round(first_left)
view_y = -round(top) - 4
view_h = round(top) + 4 + round(BAR_TOP + BAR_H) + 4
mark = {
    'd': ''.join(parts),
    'bar': {'x': round(bar_x), 'y': BAR_TOP, 'w': BAR_W, 'h': BAR_H},
    'view': [view_x, view_y, round(bar_right) - view_x, view_h],
    'xHeight': 483,
}

# Monogrammet h (vikt 620, optisk storlek 60: stora ytor)
ii = instance(620, 60)
d, adv, b = glyph(ii, 'h')
icon = {'d': d, 'bounds': [round(v, 1) for v in b], 'adv': adv, 'xHeight': 472}

with open(OUT, 'w') as f:
    json.dump({'mark': mark, 'h': icon}, f, separators=(',', ':'))
    f.write('\n')
print('skrev', OUT, 'mark view', mark['view'], 'bytes', os.path.getsize(OUT))
