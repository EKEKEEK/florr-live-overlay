# Renders the extension icons, store screenshot and promo tile (original artwork, no game art).
import os
from playwright.sync_api import sync_playwright
H=os.path.dirname(os.path.abspath(__file__)); R=os.path.join(H,"..")
ICON='''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect x="4" y="4" width="120" height="120" rx="28" fill="#141821"/>
<path d="M24 86 A40 40 0 0 1 104 86" fill="none" stroke="#2a3140" stroke-width="13" stroke-linecap="round"/>
<path d="M24 86 A40 40 0 0 1 90 57" fill="none" stroke="#6ff08c" stroke-width="13" stroke-linecap="round"/>
<line x1="64" y1="86" x2="88" y2="60" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/><circle cx="64" cy="86" r="9" fill="#ffffff"/></svg>'''
CARD='''<div style="background:rgba(16,18,24,.82);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:14px 20px;text-align:center;font-family:system-ui,Segoe UI,sans-serif;color:#fff;box-shadow:0 6px 24px rgba(0,0,0,.35)">
<div style="color:{c};font-weight:600;font-size:17px">{name}</div><div style="font-weight:700;font-size:30px;margin:2px 0">{dps}</div>
<div style="color:#b9b2ff;font-size:15px">{calc}</div><div style="color:#e6e6e6;font-size:17px;margin-top:4px">{you}</div>
<div style="color:{lc};font-weight:600;font-size:17px">{loot}</div><div style="color:#9a9a9a;font-size:15px">{dies}</div></div>'''
def page(w,h,body): return f'<html><body style="margin:0;width:{w}px;height:{h}px;overflow:hidden;background:radial-gradient(circle at 30% 30%,#3fae5a,#2a8a45);font-family:system-ui,Segoe UI,sans-serif">{body}</body></html>'
HUD='<div style="position:absolute;right:24px;bottom:24px;background:rgba(16,18,24,.82);border:1px solid rgba(255,255,255,.08);border-radius:16px;padding:14px 20px;color:#fff;min-width:240px"><div style="font-size:14px;letter-spacing:.05em;opacity:.6">● FLORRDPSCAL LIVE</div><div style="font-size:36px;font-weight:700">149.2k DPS</div><div style="opacity:.72;font-size:16px">vs Ultra Target Dummy · Lvl 84</div></div>'
c1=CARD.format(c="#1fdbde",name="Mythic Soldier Ant",dps="183.2k DPS",calc="calc 283.4k · 65%",you="You 84% · #1 of 2",lc="#6ff08c",loot="✓ Lootable",dies="Dies in 0.4s")
c2=CARD.format(c="#ff5a5a",name="Legendary Worker Ant",dps="12.4k DPS",calc="calc 35.7k · 35%",you="You 3.1% · #2 of 3",lc="#ffc861",loot="Loot in 4.6s",dies="Dies in 9.3s")
mob=lambda x,y,r,col: f'<div style="position:absolute;left:{x-r}px;top:{y-r}px;width:{2*r}px;height:{2*r}px;border-radius:50%;background:{col};border:6px solid rgba(0,0,0,.25)"></div>'
shot=page(1280,800, mob(380,250,70,'#5b4a3a')+f'<div style="position:absolute;left:255px;top:335px;width:250px">{c1}</div>'+mob(900,230,55,'#6b5a48')+f'<div style="position:absolute;left:770px;top:300px;width:260px">{c2}</div>'+
  '<div style="position:absolute;left:40px;top:30px;color:#fff;font-size:34px;font-weight:700;text-shadow:0 2px 6px rgba(0,0,0,.3)">Your live DPS, loot status and calculated DPS</div>'+HUD)
tile=page(440,280,f'<div style="display:flex;align-items:center;gap:18px;padding:40px 30px"><div style="width:110px;height:110px">{ICON}</div><div style="color:#fff"><div style="font-size:30px;font-weight:800">FlorrDpsCal Live</div><div style="font-size:17px;opacity:.9;margin-top:6px">Live DPS &amp; loot overlay<br>for florr.io</div></div></div>')
with sync_playwright() as p:
    b=p.chromium.launch()
    for s in (16,32,48,128):
        pg=b.new_page(viewport={"width":s,"height":s}); pg.set_content(f'<html><body style="margin:0;background:transparent">{ICON.replace("<svg ",f"<svg width=\"{s}\" height=\"{s}\" ")}</body></html>')
        pg.screenshot(path=os.path.join(R,"icons",f"icon{s}.png"),omit_background=True); pg.close()
    for name,html,w,h in (("screenshot-1280x800.png",shot,1280,800),("promo-440x280.png",tile,440,280)):
        pg=b.new_page(viewport={"width":w,"height":h}); pg.set_content(html); pg.screenshot(path=os.path.join(H,name)); pg.close()
    b.close()
print("assets ok")
