"""Builds the v156i light-mode block of app.css from the inline colours in the code.
Run from the repo root: python3 tools/light-css.py  (prints CSS: replace the block at the end of app.css with it)."""
import re,glob,colorsys
src=''.join(open(f,encoding='utf-8').read() for f in glob.glob('*.js')+['index.html'] if not f.endswith('.min.js') and f not in('pdf-light.js','sw.js'))
def rgb(h): h=h[1:]; h=''.join(c*2 for c in h) if len(h)==3 else h; return tuple(int(h[i:i+2],16) for i in (0,2,4))
def lum(c): f=lambda v: v/12.92 if v<=.03928 else ((v+.055)/1.055)**2.4; r,g,b=(f(x/255) for x in c); return .2126*r+.7152*g+.0722*b
def hx(c): return '#%02x%02x%02x'%c
def hls(c): return colorsys.rgb_to_hls(*(x/255 for x in c))
def mk(h,l,s): return tuple(round(x*255) for x in colorsys.hls_to_rgb(h,l,s))
HEX=r'#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-zA-Z])'
bgs=set(m.group(1) for m in re.finditer(r'background(?:-color)?\s*[:=]\s*[\'"]?\s*('+HEX+')',src))
grads=set(h for g in re.findall(r'linear-gradient\((?:[^()]|\([^()]*\))*\)',src) for h in re.findall(HEX,g))
cols=set(re.findall(HEX,src))
dark=lambda h: max(rgb(h))<=100 and lum(rgb(h))<.07
D=sorted(h for h in cols if dark(h))
light_c,grey=[],[]
for h in sorted(cols):
    H,L,s=hls(rgb(h)); chroma=max(rgb(h))-min(rgb(h))
    if 1.05/(lum(rgb(h))+.05)<3.2: (light_c if chroma>40 else grey).append(h)
def darken(h):
    H,L,s=hls(rgb(h)); l=L
    while 1.05/(lum(mk(H,l,s))+.05)<4.8 and l>0: l-=.01
    return hx(mk(H,l,s))
def sel(prop,h):
    r='rgb('+', '.join(map(str,rgb(h)))+')'
    vals=[f'{prop}:{h}',f'{prop}: {r}']+([f'{prop}: {h}'] if f'{prop}: {h}' in src else [])
    out=[]
    for x in vals:
        # "color:" must not match inside border-color: / background-color:, so anchor it to the start of a declaration
        pre=[('^',x),('*',';'+x),('*',' '+x)] if prop=='color' else [('*',x)]
        for op,y in pre:
            if len(h)==4 and x.endswith(h): out+=[f'[style{op}="{y}{e}"]' for e in (';',' ')]+[f'[style$="{y}"]']
            else: out.append(f'[style{op}="{y}"]')
    return out
css=['/* v156i: light mode. Screens draw dark blocks and pale text with inline colours; re-tint them here (light mode only). Rebuild: tools/light-css.py */']
bg_sel=[]
for h in D:
    H,L,s=hls(rgb(h)); s=0 if max(rgb(h))-min(rgb(h))<10 else min(max(s,.5),.75)
    ss=sel('background',h)+(sel('background-color',h) if f'background-color:{h}' in src or f'backgroundColor' in src else [])
    if h in grads: ss.append(f'[style*="gradient"][style*="{h}"]')
    bg_sel+=ss
    css.append(',\n'.join(':root.light '+x for x in ss)+f'{{background:{hx(mk(H,.95,s))} !important;border-color:{hx(mk(H,.78,s))} !important;}}')
for h in light_c:
    css.append(',\n'.join(':root.light '+x for x in sel('color',h))+f'{{color:{darken(h)} !important;}}')
# pale greys / white: not on buttons or elements with their own background (white on a solid button stays white)
for h in grey:
    css.append(',\n'.join(f':root.light {x}:not([style*="background"]):not(button)' for x in sel('color',h))+f'{{color:{darken(h)} !important;}}')
css.append(':root.light .odin-bar{background:#eef6da;border-color:#c5dc8a;}\n:root.light .pass-opt.selected{background:#e8f5d0;}')
css.append(':root.light .hbg-section-label{color:#6b6b6b;}\n:root.light [style*="var(--muted2)"][style*="color"]:not([style*="background"]){color:#6b6b6b !important;}\n:root.light span[style*="background:#5a2a8a"][style*="color"][style]{color:#fff !important;}')
# form fields: dark by class or inline; one readable light style for all of them
css.append(':root.light input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]),\n:root.light select,\n:root.light textarea{background-color:#fff !important;color:#1a1a1a !important;border-color:#ccc !important;}')
css.append(':root.light .qe-preset{background:#fff;border-color:#ccc;color:#555;}\n:root.light .qe-preset.sel{background:#eef6da;border-color:#7aa520;color:#3f6000;}\n:root.light .qe-preset.abs{background:#e4e4e4;border-color:#bbb;color:#444;}\n:root.light .qe-total{background:#f0f0f0;}\n:root.light .qe-total span:first-child{color:#555;}')
css.append(':root.light{--accent:#4b8300;}')
print('\n'.join(css))
print(len(D),len(light_c),len(grey),file=__import__('sys').stderr)
