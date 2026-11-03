"""Génère les logos proposés aux restaurants (SVG sources).

Badge rond coloré + pictogramme au trait blanc. Le rendu PNG 512 px
(frontend/public/logos/*.png) se fait ensuite avec un navigateur headless.
Usage : python generate.py  (écrit les SVG dans ce dossier)
"""
import pathlib

HERE = pathlib.Path(__file__).parent

ICONS = {
    # Cloche de service sur son plateau.
    "cloche": ("#0F5257", """
      <path d="M140 334a116 116 0 0 1 232 0"/>
      <path d="M108 356h296"/>
      <circle cx="256" cy="200" r="16"/>
      <path d="M186 300a76 76 0 0 1 44-52" opacity="0.6"/>"""),
    # Toque de chef.
    "toque": ("#2B2F36", """
      <path d="M182 302c-42-4-62-46-44-78 14-26 50-32 72-18 6-38 26-60 46-60s40 22 46 60c22-14 58-8 72 18 18 32-2 74-44 78"/>
      <rect x="182" y="302" width="148" height="56" rx="12"/>
      <path d="M222 312v36M256 312v36M290 312v36" opacity="0.6"/>"""),
    # Fourchette et couteau.
    "couverts": ("#7A1F2B", """
      <path d="M176 140v84a30 30 0 0 0 60 0v-84"/>
      <path d="M206 140v94M206 254v126"/>
      <path d="M318 140c34 22 44 84 32 134h-32z"/>
      <path d="M318 274v106"/>"""),
    # Feuille (cuisine saine, végétale).
    "feuille": ("#3F6B3A", """
      <path d="M158 362c0-132 92-212 222-212 0 132-82 222-212 222z"/>
      <path d="M160 360c50-60 100-110 160-150"/>"""),
    # Flamme (grill, rôtisserie).
    "flamme": ("#B5481C", """
      <path d="M256 118c42 62 112 104 112 184a112 112 0 0 1-224 0c0-48 28-80 52-100 4 42 26 62 46 68-10-62 0-112 14-152z"/>
      <path d="M256 330c18 18 26 34 26 46a26 26 0 0 1-52 0c0-12 8-28 26-46z" opacity="0.7"/>"""),
    # Tasse fumante (café, salon de thé).
    "tasse": ("#5B3A29", """
      <path d="M150 226h184v76a92 92 0 0 1-184 0z"/>
      <path d="M334 246h20a40 40 0 0 1 0 80h-26"/>
      <path d="M128 404h236"/>
      <path d="M206 150q-16 22 0 44M258 140q-16 22 0 44" opacity="0.7"/>"""),
    # Poisson sur les vagues (produits de la mer).
    "vague": ("#1B3A5C", """
      <path d="M176 222q72-64 144 0q-72 64-144 0z"/>
      <path d="M320 222l44-32v64z"/>
      <circle cx="210" cy="214" r="7" fill="#fff" stroke="none"/>
      <path d="M116 318q35-30 70 0t70 0t70 0t70 0"/>
      <path d="M116 368q35-30 70 0t70 0t70 0t70 0" opacity="0.6"/>"""),
    # Part de pizza.
    "pizza": ("#A3271F", """
      <path d="M256 128l124 244a300 300 0 0 1-248 0z"/>
      <path d="M118 382a320 320 0 0 0 276 0"/>
      <circle cx="240" cy="278" r="16" fill="#fff" stroke="none"/>
      <circle cx="286" cy="324" r="14" fill="#fff" stroke="none"/>
      <circle cx="226" cy="340" r="12" fill="#fff" stroke="none"/>"""),
}

TEMPLATE = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <circle cx="256" cy="256" r="244" fill="{color}"/>
  <circle cx="256" cy="256" r="218" fill="none" stroke="#fff" stroke-opacity="0.32" stroke-width="6"/>
  <g fill="none" stroke="#fff" stroke-width="22" stroke-linecap="round" stroke-linejoin="round">{icon}
  </g>
</svg>
"""

for name, (color, icon) in ICONS.items():
    (HERE / f"logo-{name}.svg").write_text(TEMPLATE.format(color=color, icon=icon), encoding="utf-8")
    print("logo", name)
