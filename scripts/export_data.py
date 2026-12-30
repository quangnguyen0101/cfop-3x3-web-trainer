#!/usr/bin/env python3
"""Export the 119 CFOP cases and all formulas from the Python sources in /tmp/opencode."""
import json, os, re, sys
sys.path.insert(0, "/tmp/opencode")
import build_f2l as bf
import build_oll as bo
import build_pll as bp

SRC = "/tmp/opencode"
OUT = os.path.join(os.path.dirname(__file__), "..", "src", "data", "cases.json")

def load(name):
    return json.load(open(os.path.join(SRC, name), encoding="utf-8"))

def norm(s):
    s = s.replace("X", "x").replace("Y", "y").replace("Z", "z")
    s = s.replace("(", "").replace(")", "").replace("[", "").replace("]", "").replace("{", "").replace("}", "")
    return re.sub(r"\s+", "", s)

def tag_formula(alg, web_norms):
    tags = []
    if norm(alg) in web_norms:
        tags.append("≡WEB")
    return tags

def find_matching_web_formula(formulas, alg):
    n = norm(alg)
    for f in formulas:
        if f["kind"] in ("web-main", "web-alt") and norm(f["alg"]) == n:
            return f
    return None

def attach_cc_formula(formulas, id_prefix, cc, alg, off):
    """Merge a CubingCompass formula into an identical web formula, or add it as a separate entry."""
    match = find_matching_web_formula(formulas, alg)
    if match is not None:
        tag = f"≡CC#{cc:02d}"
        if tag not in match["tags"]:
            match["tags"].append(tag)
        return True
    tags = []
    if off:
        tags.append("AUF")
    formulas.append({
        "id": f"{id_prefix}-cc-{cc}", "kind": "cc", "label": f"CC#{cc:02d}",
        "alg": alg, "tags": tags, "auf": off, "ccNo": cc,
    })
    return False

f2l_cases = load("build_f2l_data.json")["cases"]
f2l_cc_algs = load("cc_algs_fixed.json")
f2l_cc_map = load("cc_map_final.json")
f2l_cc_offs = load("cc_auf_offsets.json")

oll_cases = load("oll_parsed.json")
oll_cc_data = load("cc_oll_data.json")
oll_cc_offs = load("cc_oll_offsets.json")

pll_cases = load("pll_parsed.json")
pll_cc_data = load("cc_pll_data.json")
pll_cc_offs = load("cc_pll_offsets.json")

groups_meta = {g["num"]: g for g in bf.GROUPS}

cases = []

# ---------------- F2L ----------------
f2l_items = []
cc_by_new = {}
for cc_s, new_s in f2l_cc_map.items():
    cc_by_new.setdefault(int(new_s), []).append(int(cc_s))

for n in range(1, 42):
    c = f2l_cases[str(n)]
    lines = c["lines"]
    web = []
    notes = []
    for line in lines:
        if line.startswith("*"):
            txt = line.lstrip("*").strip()
            if txt.lower().startswith("last r' u r"):
                txt = "Lưu ý: có thể bỏ đoạn R' U R cuối nếu slot phía sau trống."
            notes.append(txt)
        else:
            web.append(line)
    main = web[0]
    alts = web[1:]
    web_norms = {norm(a) for a in web}
    formulas = [{"id": f"f2l-{n}-web-main", "kind": "web-main", "label": "Web chính", "alg": main, "tags": []}]
    for i, a in enumerate(alts, 1):
        formulas.append({"id": f"f2l-{n}-web-alt-{i}", "kind": "web-alt", "label": f"Web thay thế {i}", "alg": a, "tags": tag_formula(a, web_norms)})
    merged_cc = 0
    for cc in sorted(cc_by_new.get(n, [])):
        alg = f2l_cc_algs[str(cc)]
        off = int(f2l_cc_offs.get(str(cc), 0))
        if attach_cc_formula(formulas, f"f2l-{n}", cc, alg, off):
            merged_cc += 1
    g = groups_meta[c["group"]]
    item = {
        "id": f"f2l-{n}", "section": "F2L", "num": n, "code": None,
        "group": g["num"], "groupTitle": g["title"], "groupDesc": g["desc"], "groupColor": g["color"],
        "notes": notes, "formulas": formulas,
        "webCount": len(web), "ccCount": len(cc_by_new.get(n, [])), "ccMerged": merged_cc,
    }
    f2l_items.append(item)
cases += f2l_items

# ---------------- OLL ----------------
oll_groups = {}
for g in bo.GROUPS:
    for n in g["cases"]:
        oll_groups[n] = g
oll_cc_by_new = {}
for cc_s, new_s in oll_cc_data["cc2new"].items():
    oll_cc_by_new.setdefault(int(new_s), []).append(int(cc_s))

for n in range(1, 58):
    algs = oll_cases["algs"][str(n)]
    main = algs[0]
    alts = algs[1:]
    web = algs
    web_norms = {norm(a) for a in web}
    formulas = [{"id": f"oll-{n}-web-main", "kind": "web-main", "label": "Web chính", "alg": main, "tags": []}]
    for i, a in enumerate(alts, 1):
        formulas.append({"id": f"oll-{n}-web-alt-{i}", "kind": "web-alt", "label": f"Web thay thế {i}", "alg": a, "tags": tag_formula(a, web_norms)})
    merged_cc = 0
    for cc in sorted(oll_cc_by_new.get(n, [])):
        alg = oll_cc_data["algs"][str(cc)]
        off = int(oll_cc_offs.get(str(cc), 0))
        if attach_cc_formula(formulas, f"oll-{n}", cc, alg, off):
            merged_cc += 1
    g = oll_groups[n]
    item = {
        "id": f"oll-{n}", "section": "OLL", "num": n, "code": oll_cases["names"].get(str(n), ""),
        "group": g["num"], "groupTitle": g["title"], "groupDesc": g["desc"], "groupColor": g["color"],
        "notes": [], "formulas": formulas,
        "webCount": len(web), "ccCount": len(oll_cc_by_new.get(n, [])), "ccMerged": merged_cc,
    }
    cases.append(item)

# ---------------- PLL ----------------
pll_groups = {}
for g in bp.GROUPS:
    for n in g["idxs"]:
        pll_groups[n] = g
pll_cc_by_new = {}
for cc_s, new_s in pll_cc_data["cc2new"].items():
    pll_cc_by_new.setdefault(int(new_s), []).append(int(cc_s))

for n in range(1, 22):
    c = pll_cases[str(n)]
    algs = c["algs"]
    main = algs[0]
    alts = algs[1:]
    web = algs
    web_norms = {norm(a) for a in web}
    formulas = [{"id": f"pll-{n}-web-main", "kind": "web-main", "label": "Web chính", "alg": main, "tags": []}]
    for i, a in enumerate(alts, 1):
        formulas.append({"id": f"pll-{n}-web-alt-{i}", "kind": "web-alt", "label": f"Web thay thế {i}", "alg": a, "tags": tag_formula(a, web_norms)})
    merged_cc = 0
    for cc in sorted(pll_cc_by_new.get(n, [])):
        alg = pll_cc_data["algs"][str(cc)]
        off = int(pll_cc_offs.get(str(cc), 0))
        if attach_cc_formula(formulas, f"pll-{n}", cc, alg, off):
            merged_cc += 1
    g = pll_groups[n]
    item = {
        "id": f"pll-{n}", "section": "PLL", "num": n, "code": c["code"],
        "group": g["num"], "groupTitle": g["title"], "groupDesc": g["desc"], "groupColor": g["color"],
        "notes": [], "formulas": formulas,
        "webCount": len(web), "ccCount": len(pll_cc_by_new.get(n, [])), "ccMerged": merged_cc,
    }
    cases.append(item)

tot_web = sum(c["webCount"] for c in cases)
tot_cc = sum(c["ccCount"] for c in cases)
tot_cc_merged = sum(c.get("ccMerged", 0) for c in cases)
tot_cc_standalone = sum(1 for c in cases for f in c["formulas"] if f["kind"] == "cc")
tot_formulas = sum(len(c["formulas"]) for c in cases)
def section_stats(section):
    rows = [c for c in cases if c["section"] == section]
    return {
        "cases": len(rows),
        "web": sum(c["webCount"] for c in rows),
        "cc": sum(c["ccCount"] for c in rows),
        "ccMerged": sum(c.get("ccMerged", 0) for c in rows),
    }
meta = {
    "title": "CFOP 3×3 · 119 trường hợp",
    "totalCases": len(cases), "totalFormulas": tot_formulas,
    "totalWeb": tot_web, "totalCC": tot_cc,
    "totalCCMerged": tot_cc_merged, "totalCCStandalone": tot_cc_standalone,
    "sections": {s: section_stats(s) for s in ("F2L", "OLL", "PLL")},
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({"meta": meta, "cases": cases}, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
print("Exported", len(cases), "cases,", tot_web, "web +", tot_cc_standalone, "CC standalone +", tot_cc_merged, "CC merged =", tot_formulas, "unique formulas ->", os.path.abspath(OUT))
