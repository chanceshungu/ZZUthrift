"""Demo product art.

Writes flat, minimal SVG illustrations into the uploads dir so seeded
listings ship with images and the marketplace looks alive on first boot.
Real user photos replace these organically; delete uploads/demo-*.svg any
time. Pure-python, no deps, idempotent.
"""

import os
from pathlib import Path

from PIL import Image

from .storage import LocalStorage

W = 800  # per-item heights vary below so cards genuinely stagger in the masonry grid


def _frame(stops: tuple[str, str], art: str, uid: str, h: int = 600) -> str:
    """Shared stage: soft gradient backdrop + ground shadow + item art.
    Art was authored on an 800x600 canvas; taller/shorter canvases just
    recenter that same composition via translate, so the illustrations
    above don't need per-item coordinate rework."""
    dy = (h - 600) / 2
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {h}">
<defs>
<linearGradient id="bg{uid}" x1="0" y1="0" x2="0.6" y2="1">
<stop offset="0" stop-color="{stops[0]}"/><stop offset="1" stop-color="{stops[1]}"/>
</linearGradient>
</defs>
<rect width="{W}" height="{h}" fill="url(#bg{uid})"/>
<g transform="translate(0 {dy})">
<ellipse cx="400" cy="500" rx="230" ry="26" fill="rgba(29,29,31,0.08)"/>
{art}
</g>
</svg>'''


CRIMSON = "#981E32"
CRIMSON_D = "#7A1727"
INK = "#1D1D1F"
GRAY = "#55585E"

ART = {
    "demo-hoodie.svg": _frame(
        ("#FBF1F3", "#F3E2E6"),
        f'''
<g>
  <path d="M300 265 L245 300 L225 380 Q222 396 238 400 L272 408 L282 372 L282 476 Q282 494 300 494 L500 494 Q518 494 518 476 L518 372 L528 408 L562 400 Q578 396 575 380 L555 300 L500 265 Z" fill="{CRIMSON}"/>
  <path d="M300 265 Q400 225 500 265 Q502 284 486 292 Q400 262 314 292 Q298 284 300 265 Z" fill="{CRIMSON_D}"/>
  <line x1="382" y1="288" x2="378" y2="348" stroke="#fff" stroke-width="7" stroke-linecap="round"/>
  <line x1="418" y1="288" x2="422" y2="348" stroke="#fff" stroke-width="7" stroke-linecap="round"/>
  <text x="400" y="392" text-anchor="middle" font-family="Inter,-apple-system,sans-serif" font-size="44" font-weight="800" fill="#fff" letter-spacing="5">WSU</text>
  <path d="M336 420 L464 420 L452 474 L348 474 Z" fill="none" stroke="{CRIMSON_D}" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="282" y="476" width="236" height="18" rx="9" fill="{CRIMSON_D}"/>
</g>''',
        "a",
        h=760,
    ),
    "demo-parka.svg": _frame(
        ("#EFF1F5", "#E3E7EE"),
        """
<g>
  <path d="M310 250 L255 285 L238 360 Q235 376 251 380 L284 388 L292 356 L292 472 Q292 492 312 492 L488 492 Q508 492 508 472 L508 356 L516 388 L549 380 Q565 376 562 360 L545 285 L490 250 Z" fill="#3C4048"/>
  <path d="M352 250 Q400 226 448 250 L448 278 Q400 258 352 278 Z" fill="#575C66"/>
  <path d="M292 336 L508 336 M292 388 L508 388 M292 440 L508 440" stroke="#2C2F35" stroke-width="5" fill="none"/>
  <path d="M251 380 L284 388 M516 388 L549 380" stroke="none"/>
  <line x1="400" y1="278" x2="400" y2="488" stroke="#22252B" stroke-width="8"/>
  <circle cx="400" cy="300" r="6" fill="#8B929D"/>
</g>""",
        "b",
        h=860,
    ),
    "demo-calc-book.svg": _frame(
        ("#FBF1F3", "#F1E0E4"),
        f'''
<g transform="rotate(-4 400 360)">
  <rect x="270" y="200" width="260" height="310" rx="10" fill="{CRIMSON}"/>
  <rect x="270" y="200" width="34" height="310" rx="10" fill="{CRIMSON_D}"/>
  <rect x="318" y="248" width="180" height="10" rx="5" fill="rgba(255,255,255,0.85)"/>
  <rect x="318" y="270" width="120" height="10" rx="5" fill="rgba(255,255,255,0.55)"/>
  <text x="416" y="420" text-anchor="middle" font-family="Georgia,serif" font-size="120" font-style="italic" fill="#fff">&#8747;</text>
  <rect x="318" y="452" width="150" height="9" rx="4.5" fill="rgba(255,255,255,0.45)"/>
</g>''',
        "c",
        h=560,
    ),
    "demo-futon.svg": _frame(
        ("#F2F1EE", "#E8E6E1"),
        f'''
<g>
  <rect x="230" y="330" width="340" height="64" rx="30" fill="{INK}"/>
  <rect x="238" y="338" width="324" height="20" rx="10" fill="#3A3D42"/>
  <path d="M228 300 Q206 300 206 322 L206 430" fill="none" stroke="{GRAY}" stroke-width="13" stroke-linecap="round"/>
  <path d="M572 300 Q594 300 594 322 L594 430" fill="none" stroke="{GRAY}" stroke-width="13" stroke-linecap="round"/>
  <line x1="256" y1="394" x2="240" y2="470" stroke="{INK}" stroke-width="12" stroke-linecap="round"/>
  <line x1="544" y1="394" x2="560" y2="470" stroke="{INK}" stroke-width="12" stroke-linecap="round"/>
  <line x1="360" y1="394" x2="360" y2="462" stroke="{INK}" stroke-width="10" stroke-linecap="round"/>
  <line x1="440" y1="394" x2="440" y2="462" stroke="{INK}" stroke-width="10" stroke-linecap="round"/>
  <rect x="250" y="278" width="90" height="42" rx="18" fill="{CRIMSON}"/>
</g>''',
        "d",
        h=460,
    ),
    "demo-ti84.svg": _frame(
        ("#EDF1F4", "#E0E6EC"),
        f'''
<g transform="rotate(3 400 350)">
  <rect x="315" y="150" width="170" height="400" rx="22" fill="{INK}"/>
  <rect x="333" y="172" width="134" height="86" rx="8" fill="#B9C6AF"/>
  <text x="452" y="228" text-anchor="end" font-family="Menlo,monospace" font-size="26" fill="#2E3329">84.0</text>
  <g fill="#4A4E55">
    <rect x="333" y="284" width="36" height="22" rx="6"/><rect x="382" y="284" width="36" height="22" rx="6"/><rect x="431" y="284" width="36" height="22" rx="6"/>
    <rect x="333" y="318" width="36" height="22" rx="6"/><rect x="382" y="318" width="36" height="22" rx="6"/><rect x="431" y="318" width="36" height="22" rx="6"/>
  </g>
  <g fill="#6A6F78">
    <rect x="333" y="356" width="36" height="26" rx="7"/><rect x="382" y="356" width="36" height="26" rx="7"/><rect x="431" y="356" width="36" height="26" rx="7"/>
    <rect x="333" y="394" width="36" height="26" rx="7"/><rect x="382" y="394" width="36" height="26" rx="7"/><rect x="431" y="394" width="36" height="26" rx="7"/>
    <rect x="333" y="432" width="36" height="26" rx="7"/><rect x="382" y="432" width="36" height="26" rx="7"/><rect x="431" y="432" width="36" height="26" rx="7"/>
  </g>
  <rect x="333" y="474" width="134" height="30" rx="8" fill="{CRIMSON}"/>
</g>''',
        "e",
        h=900,
    ),
    "demo-monitor.svg": _frame(
        ("#EEF0F5", "#E1E5ED"),
        f'''
<g>
  <rect x="210" y="170" width="380" height="240" rx="14" fill="{INK}"/>
  <rect x="222" y="182" width="356" height="216" rx="8" fill="#101114"/>
  <text x="260" y="270" font-family="Menlo,monospace" font-size="34" fill="#7EE0A3">&#123;</text>
  <rect x="292" y="246" width="130" height="12" rx="6" fill="#4E9BD6"/>
  <rect x="292" y="272" width="180" height="12" rx="6" fill="#3D4450"/>
  <rect x="316" y="298" width="140" height="12" rx="6" fill="{CRIMSON}"/>
  <rect x="316" y="324" width="90" height="12" rx="6" fill="#3D4450"/>
  <text x="260" y="372" font-family="Menlo,monospace" font-size="34" fill="#7EE0A3">&#125;</text>
  <rect x="382" y="410" width="36" height="52" fill="#3A3D42"/>
  <path d="M320 478 L480 478 L466 462 L334 462 Z" fill="{GRAY}"/>
</g>''',
        "f",
        h=520,
    ),
    "demo-fridge.svg": _frame(
        ("#F0F2F1", "#E3E8E6"),
        f'''
<g>
  <rect x="290" y="180" width="220" height="310" rx="18" fill="#F7F8F8" stroke="#D8DCDB" stroke-width="3"/>
  <line x1="290" y1="268" x2="510" y2="268" stroke="#D8DCDB" stroke-width="3"/>
  <rect x="474" y="204" width="12" height="42" rx="6" fill="{GRAY}"/>
  <rect x="474" y="292" width="12" height="86" rx="6" fill="{GRAY}"/>
  <rect x="322" y="214" width="52" height="22" rx="11" fill="{CRIMSON}"/>
  <rect x="302" y="490" width="26" height="16" rx="5" fill="#C9CECC"/>
  <rect x="472" y="490" width="26" height="16" rx="5" fill="#C9CECC"/>
</g>''',
        "g",
        h=700,
    ),
    "demo-books.svg": _frame(
        ("#F2EFEA", "#E9E4DB"),
        f'''
<g>
  <rect x="250" y="404" width="300" height="52" rx="8" fill="{CRIMSON}"/>
  <rect x="264" y="418" width="120" height="9" rx="4.5" fill="rgba(255,255,255,0.8)"/>
  <rect x="268" y="344" width="264" height="52" rx="8" fill="{INK}" transform="rotate(-1.5 400 370)"/>
  <rect x="284" y="360" width="96" height="9" rx="4.5" fill="rgba(255,255,255,0.7)" transform="rotate(-1.5 400 370)"/>
  <rect x="286" y="286" width="228 " height="50" rx="8" fill="{GRAY}" transform="rotate(1.5 400 311)"/>
  <text x="400" y="262" text-anchor="middle" font-family="Menlo,monospace" font-size="42" font-weight="700" fill="{INK}">&#123; &#125;</text>
</g>''',
        "h",
        h=500,
    ),
}


def write_demo_images() -> dict[str, str]:
    """Install realistic demo photos plus SVG fallbacks; return served URLs."""
    out_dir = Path(os.getenv("UPLOAD_DIR", "uploads"))
    out_dir.mkdir(exist_ok=True)
    urls = {}
    for name, svg in ART.items():
        (out_dir / name).write_text(svg)
        urls[name] = f"/uploads/{name}"
    asset_dir = Path(__file__).parent / "demo_assets"
    # Exercise the same responsive output as new marketplace uploads.
    store = LocalStorage()
    for source in asset_dir.glob("*.webp"):
        with Image.open(source) as photo:
            urls[source.name] = store.save_listing(photo.convert("RGB"))
    return urls
