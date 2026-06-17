#!/usr/bin/env python3
"""Inline the CSS, JS, vendored ECharts and bundled data into ONE self-contained
HTML file that anyone can open by double-clicking — no server, no asset folder.

Run:  python3 scripts/build_standalone.py
Out:  Siren_Capital_Call_Value_Group03.html  (in the project root)
"""
import os, re

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(here)


def read(rel):
    with open(os.path.join(root, rel), encoding="utf-8") as f:
        return f.read()


def safe_js(rel):
    # Neutralise any literal "</script" so it can't close the inlined <script> block.
    return re.sub(r"</(script)", r"<\\/\1", read(rel), flags=re.I)


html = read("index.html")

# 1) inline the stylesheet
html = html.replace(
    '<link rel="stylesheet" href="assets/styles.css" />',
    "<style>\n" + read("assets/styles.css") + "\n</style>",
)

# 2) inline each script in its original order
for src in ["assets/echarts.min.js", "data/site_data.js", "assets/labels.js", "assets/app.js"]:
    html = html.replace(
        '<script src="%s"></script>' % src,
        "<script>\n" + safe_js(src) + "\n</script>",
    )

out = os.path.join(root, "Siren_Capital_Call_Value_Group03.html")
with open(out, "w", encoding="utf-8") as f:
    f.write(html)

leftover = re.findall(r'(?:src|href)="(?:assets/|data/)[^"]+"', html)
print("wrote", out, "(%d KB)" % round(os.path.getsize(out) / 1024))
print("remaining external file refs:", leftover or "none — fully self-contained")
