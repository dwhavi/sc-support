#!/usr/bin/env python3
"""구매처(상점) 스냅샷 생성: UEX Corp + Cornerstone UIF + SC Wiki -> public/shops.json

출처 1: https://api.uexcorp.uk/2.0        (items, items_prices; 커뮤니티 제보 기반 가격/재고)
출처 2: https://finder.cstone.space       (Universal Item Finder; 커뮤니티 제보 기반 상점 목록)
출처 3: https://api.star-citizen.wiki     (Star Citizen Wiki API; 획득 경로 메타데이터 — 제작/전리품)
  - 3.20 이후 게임 파일에 상점 인벤토리가 없어 상점 데이터는 모두 제보 기반임.
  - 상점 출처(1·2)를 합쳐 커버리지를 높이고, 둘 다 없으면 획득 경로(3)로 "왜 없는지"를 표시한다.
  - 상점 위치를 지어내지 않는다. 제보가 없으면 없는대로 두고 이유만 붙인다.
매칭: db.json 부품 이름(정규화) + 사이즈. Cornerstone 는 품목 페이지의 SIZE 로 변종 구분.
실행: python3 fetch_shops.py   (표준 라이브러리만 사용)
"""
import json, re, sys, time, urllib.request, urllib.parse, datetime, os, html
from concurrent.futures import ThreadPoolExecutor

API = "https://api.uexcorp.uk/2.0"
CSTONE = "https://finder.cstone.space"
WIKI = "https://api.star-citizen.wiki/api"
UA = {"User-Agent": "sc-fitting-sim/1.0"}
UA_HTML = {"User-Agent": "Mozilla/5.0 (compatible; sc-fitting-sim/1.0)"}
# db.json 풀 이름 -> UEX 카테고리 id
CATS = {"coolers": 19, "powerplants": 21, "qds": 22, "shields": 23,
        "weapons": 32, "racks": 33, "missiles": 34, "turrets": 35, "radars": 83}
# db.json 풀 이름 -> SC Wiki 분류 (class_name 대조용)
WIKI_CLASS = {"coolers": "Ship.Cooler", "powerplants": "Ship.PowerPlant.Power", "qds": "Ship.QuantumDrive",
              "shields": "Ship.Shield", "weapons": "Ship.Weapon.Gun", "racks": "Ship.MissileLauncher.MissileRack",
              "missiles": "Ship.Missile", "turrets": "Ship.Turret", "radars": "Ship.Radar"}
# Cornerstone 품목 페이지 경로 접두어 (2026-12 사이트 개편: /ShipCoolers1/, /Radars1/ …)
# 예전에는 모두 /Ship... 이었는데 레이더가 /Radars1/ 로 빠지면서 레이더 구매처가 통째로 누락됐다.
CSTONE_PATH = {"coolers": "ShipCoolers", "powerplants": "ShipPowerPlants", "qds": "ShipQuantumDrives",
               "shields": "ShipShields", "weapons": "ShipWeapons", "racks": "ShipMissileRacks",
               "missiles": "ShipMissiles", "turrets": "ShipTurrets", "radars": "Radars"}
HERE = os.path.dirname(os.path.abspath(__file__))


def get(path):
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(API + path, headers=UA), timeout=60) as r:
                return json.load(r)["data"]
        except Exception as e:
            print("retry", path, e, file=sys.stderr); time.sleep(2)
    raise SystemExit("UEX fetch failed: " + path)


CACHE = "/tmp/cstone_cache"
os.makedirs(CACHE, exist_ok=True)


def get_html(url):
    key = os.path.join(CACHE, re.sub(r"[^A-Za-z0-9]", "_", url)[-150:] + ".html")
    if os.path.exists(key):
        h = open(key, encoding="utf-8").read()
        final = h.split("\n", 1)[0][9:]
        return final, h.split("\n", 1)[1]
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA_HTML), timeout=60) as r:
                final, body = r.url, r.read().decode("utf-8", "replace")
            open(key, "w", encoding="utf-8").write("<!--URL: " + final + "\n" + body)
            return final, body
        except Exception as e:
            print("retry", url, e, file=sys.stderr); time.sleep(2)
    return None, None


def wiki_get(path):
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(WIKI + path, headers=UA), timeout=60) as r:
                return json.load(r)
        except Exception as e:
            print("retry", path, e, file=sys.stderr); time.sleep(2)
    return None


def norm(s): return re.sub(r"[^a-z0-9]", "", (s or "").lower())
def strip_paren(s): return re.sub(r"\([^)]*\)", "", s or "").strip()

# 같은 이름·사이즈의 변종 class(마운트형/NPC/AA/스킨 등)는 상점 품목이 아니다 -> 대표 1개에만 구매처 연결
VARIANT = re.compile(r"_Mounted|FakeHologram|fps_balance|_ATLS|_PDC|AAgun|_TE$|_SM_|Piercing|Template|Unmanned|_CC_|Ground", re.I)
# 상점에서 살 수 없는 구조물/내부 부품 이름: Cornerstone 매칭에서 제외
GENERIC = re.compile(r"^(turret|manned turret|remote turret|radar|fuel tank|data drive|power relay|cooling units|mount|tractor beam|tail cap|missile rack)$", re.I)


def canon_classes(db):
    """pool -> (canonical class 목록, class -> 부품 dict)"""
    out = {}
    for pool in CATS:
        groups = {}
        for c in db[pool]:
            if "PLACEHOLDER" in (c.get("name") or ""): continue
            groups.setdefault((norm(strip_paren(c["name"])), str(c.get("size"))), []).append(c)
        canon = {}
        for lst in groups.values():
            best = min(lst, key=lambda c: (bool(VARIANT.search(c["class"])), len(c["class"])))
            canon[best["class"]] = best
        out[pool] = canon
    return out


def sibling_sizes(canon_pool):
    """정규화 이름 -> db 에 존재하는 사이즈 집합 (이름은 같고 사이즈만 다른 부품 판별용)"""
    out = {}
    for c in canon_pool.values():
        out.setdefault(norm(strip_paren(c["name"])), set()).add(str(c.get("size")))
    return out


def pick_uex(cands, part, paid, siblings):
    """이름 후보 중 db 부품에 맞는 UEX 품목 하나를 고른다.

    - 사이즈가 일치하는 후보가 있으면 그중 가격 제보가 있는 것 우선.
    - 사이즈 일치 후보가 없을 때는 UEX size 필드 오류가 잦으므로(예: SNSR7 size '')
      이름이 유일하고, 같은 이름의 다른 사이즈 부품이 db 에 없을 때만 채택한다.
      (Revenant Gatling 처럼 db 에 S3/S4/S6 이 다 있으면 다른 사이즈로 넘어가지 않는다.)
    """
    if not cands: return None
    sized = [x for x in cands if str(x.get("size")) == str(part.get("size"))]
    if sized:
        priced = [x for x in sized if x["id"] in paid]
        return (priced or sized)[0]
    priced = [x for x in cands if x["id"] in paid]
    if len(priced) == 1 and str(priced[0].get("size")) not in siblings:
        return priced[0]
    if len(cands) == 1 and str(cands[0].get("size")) not in siblings:
        return cands[0]
    return None


# ---------- UEX ----------
def fetch_uex(db, canon, terms, tidx, uuid_by_class):
    """UEX 품목 -> db 부품. uuid(=게임 엔티티 id) 일치를 먼저 쓰고, 이름+사이즈는 보조.

    SC Wiki 의 class_name->uuid 표로 UEX 품목을 db class 에 정확히 붙일 수 있다.
    UEX 의 size 필드는 일부 품목에서 틀리므로(예: Charger S1 을 3으로 표기) 이름만 믿지 않는다.
    """
    out, versions, newest, matched = {}, {}, 0, {}
    for pool, cid in CATS.items():
        items = get(f"/items?id_category={cid}")
        prices = get(f"/items_prices?id_category={cid}")
        by_name = {}
        for it in items: by_name.setdefault(norm(it["name"]), []).append(it)
        rows = {}
        for p in prices:
            if not (p.get("price_buy") or 0) > 0 or p.get("terminal_is_player_owned"): continue
            rows.setdefault(p["id_item"], []).append(p)
            versions[p.get("game_version")] = versions.get(p.get("game_version"), 0) + 1
            newest = max(newest, p.get("date_modified") or 0)
        cls_by_uuid = {u: cls for cls, u in uuid_by_class.items() if u and cls in canon[pool]}
        matched[pool] = 0

        def add(cls, item_id):
            lst = out.setdefault(cls, [])
            for p in rows[item_id]:
                key = ("U", p["id_terminal"])
                if key not in tidx:
                    place = p.get("city_name") or p.get("space_station_name") or p.get("outpost_name") or p.get("orbit_name") or ""
                    body = p.get("planet_name") or p.get("moon_name") or ""
                    tidx[key] = len(terms)
                    terms.append({"n": p.get("terminal_name"), "sys": p.get("star_system_name"),
                                  "loc": " / ".join(x for x in dict.fromkeys([body, place]) if x), "src": "U"})
                lst.append([tidx[key], p["price_buy"], "U"])

        # 1) uuid 일치 (정확)
        for it in items:
            cls = cls_by_uuid.get(it.get("uuid"))
            if cls and it["id"] in rows:
                add(cls, it["id"])
                matched[pool] += 1

        # 2) 이름+사이즈 (uuid 표에 없는 품목 보완)
        siblings = sibling_sizes(canon[pool])
        for c in canon[pool].values():
            cls = c["class"]
            if cls in out: continue
            cand = by_name.get(norm(c["name"]), [])
            it = pick_uex(cand, c, rows, siblings.get(norm(strip_paren(c["name"])), set()) - {str(c.get("size"))})
            if not it or it["id"] not in rows: continue
            add(cls, it["id"])
            matched[pool] += 1
    meta = {"versions": versions,
            "newest": datetime.datetime.utcfromtimestamp(newest).strftime("%Y-%m-%d") if newest else "?"}
    return out, matched, meta


# ---------- Cornerstone UIF ----------
SIZE_RE = re.compile(r">\s*SIZE\s*</td>\s*<td[^>]*>\s*(\d+)\s*</td>", re.I)
ROW_RE = re.compile(r'<tr>\s*<td[^>]*>\s*<a[^>]*href="/Location1/([^"]+)"[^>]*>(.*?)</a>\s*</td>\s*<td[^>]*>\s*([\d\s,.]+)\s*</td>', re.S)
SYS_OK = {"Stanton", "Pyro", "Nyx"}


def cstone_path_ok(seg, pool):
    """품목 페이지 첫 경로 조각이 그 풀의 카테고리인지 확인 (예: ShipCoolers1, Radars1)"""
    base = CSTONE_PATH.get(pool)
    return bool(base) and bool(seg) and seg.startswith(base)


def parse_cstone_page(final_url, page_html, pool):
    """Cornerstone 품목 페이지 -> (size, [(sys, shop, loc, price), ...]) / 다른 카테고리면 None"""
    path = re.sub(r"https?://[^/]+", "", final_url or "")
    seg = path.strip("/").split("/")[0]
    if not cstone_path_ok(seg, pool): return None
    m = SIZE_RE.search(page_html or "")
    size = int(m.group(1)) if m else None
    rows = []
    for loc_url, loc_txt, price in ROW_RE.findall(page_html or ""):
        parts = [html.unescape(x).strip() for x in html.unescape(loc_txt).split(" - ")]
        parts = [p for p in parts if p]
        if len(parts) < 2 or parts[0] not in SYS_OK: continue
        pr = re.sub(r"[^\d]", "", price)
        if not pr: continue
        rows.append((parts[0], parts[-1], " / ".join(parts[1:-1]), int(pr)))
    return (size, rows)


def cstone_page(entry, pool):
    url, h = get_html(CSTONE + "/Search/" + entry["id"])
    if not h or not url: return None
    return parse_cstone_page(url, h, pool)


def fetch_cstone(db, canon, terms, tidx, uuid_by_class):
    url, h = get_html(CSTONE + "/GetSearch")
    index = json.loads(h)
    by_name = {}
    for e in index: by_name.setdefault(norm(e["name"]), []).append(e)
    by_name_sp = {}
    for e in index: by_name_sp.setdefault(norm(strip_paren(e["name"])), []).append(e)
    by_uuid = {}
    for e in index:
        if e.get("id"): by_uuid[e["id"].casefold()] = e

    # 풀별로 페이지를 가져올 (class, 부품, 후보 목록) 수집 — uuid 일치 우선, 이름은 보조
    jobs = {}
    for pool in CATS:
        for c in canon[pool].values():
            cls = c["class"]
            uuid = uuid_by_class.get(cls)
            exact = by_uuid.get(uuid.casefold()) if uuid else None
            if exact:
                jobs[cls] = (pool, c, [exact])
                continue
            if GENERIC.match(strip_paren(c["name"] or "")): continue
            cand = by_name.get(norm(c["name"])) or by_name_sp.get(norm(strip_paren(c["name"]))) or []
            if cand: jobs[cls] = (pool, c, cand)

    results = {}

    def work(cls_pool_c_cand):
        cls, (pool, c, cand) = cls_pool_c_cand
        got = []
        for e in cand[:4]:
            pg = cstone_page(e, pool)
            time.sleep(0.05)
            if not pg: continue
            size, rows = pg
            if size is not None and str(size) != str(c.get("size")): continue
            got.append((e, rows))
        return cls, got

    with ThreadPoolExecutor(max_workers=8) as ex:
        for cls, got in ex.map(work, jobs.items()):
            results[cls] = got

    out, matched, sold_flag = {}, {}, {}
    for pool in CATS:
        matched[pool] = 0
        for c in canon[pool].values():
            cls = c["class"]
            if cls in jobs: sold_flag[cls] = any(e.get("Sold") for e, _ in results.get(cls, [])) or any(e.get("Sold") for e in (by_name.get(norm(c["name"])) or []))
            lst = []
            for e, rows in results.get(cls, []):
                for sys_, shop, loc, price in rows:
                    key = ("C", sys_, shop, loc)
                    if key not in tidx:
                        tidx[key] = len(terms)
                        terms.append({"n": shop, "sys": sys_, "loc": loc, "src": "C"})
                    lst.append([tidx[key], price, "C"])
            if lst:
                out[cls] = lst
                matched[pool] += 1
    return out, matched, sold_flag


# ---------- SC Wiki: 획득 경로 (제작/전리품) + uuid 표 ----------
def fetch_wiki():
    """(acq, uuid_by_class)

    acq: class -> {'craft': bool, 'loot': bool, 'bp': 청사진 이름|None}
      상점 제보가 없는 부품이 "판매 여부 미확인"인지 "제작 전용"인지 "전리품 전용"인지
      구분하기 위한 메타데이터.
    uuid_by_class: class -> 게임 엔티티 uuid (UEX/Cornerstone 품목을 db 부품에 정확히 붙이는 열쇠)
    실패해도 파이프라인은 계속되고, 이 경우 비어 있는 dict.
    """
    acq, uuid_by_class, pages_ok = {}, {}, 0
    for pool, cl in WIKI_CLASS.items():
        page = 1
        while True:
            d = wiki_get("/items?filter%5Bclassification%5D=" + urllib.parse.quote(cl)
                         + f"&page%5Bsize%5D=200&page%5Bnumber%5D={page}")
            if not d: break
            pages_ok += 1
            for it in d.get("data", []):
                cls = it.get("class_name")
                if not cls: continue
                bp = (it.get("blueprint") or [{}])[0].get("name") if it.get("blueprint") else None
                acq[cls] = {"craft": bool(it.get("is_craftable")), "loot": bool(it.get("is_lootable")), "bp": bp}
                if it.get("uuid"): uuid_by_class[cls] = it["uuid"]
            if page >= (d.get("meta", {}).get("last_page") or 1): break
            page += 1
    print("Wiki classes:", len(acq), "pages ok:", pages_ok, file=sys.stderr)
    return acq, uuid_by_class


def merge_offers(*groups):
    """여러 출처의 제안을 하나로 합친다 (같은 판매처·같은 가격은 한 번만, 가격 오름차순)."""
    seen, out = set(), []
    for o in sorted([o for g in groups for o in g], key=lambda x: x[1]):
        k = (o[0], o[1])
        if k in seen: continue
        seen.add(k); out.append(o)
    return out


def main():
    db = json.load(open(os.path.join(HERE, "public/db.json")))
    canon = canon_classes(db)
    terms, tidx = [], {}

    acq, uuid_by_class = fetch_wiki()

    uex, uex_matched, uex_meta = fetch_uex(db, canon, terms, tidx, uuid_by_class)
    print("UEX matched:", json.dumps(uex_matched), file=sys.stderr)

    cstone, cs_matched, sold_flag = fetch_cstone(db, canon, terms, tidx, uuid_by_class)
    print("Cornerstone matched:", json.dumps(cs_matched), file=sys.stderr)

    # 병합: 같은 class 의 제안을 합치고 가격순 정렬
    items, matched, total = {}, {}, {}
    not_sold = []
    coverage = {}
    for pool in CATS:
        matched[pool] = total[pool] = 0
        for cls, c in canon[pool].items():
            total[pool] += 1
            offers = merge_offers(uex.get(cls, []), cstone.get(cls, []))
            if offers:
                items[cls] = offers
                matched[pool] += 1
            elif cls in sold_flag and not sold_flag[cls]:
                not_sold.append(cls)
        coverage[pool] = {"parts": total[pool], "withShop": matched[pool]}

    # 획득 경로 집계: 상점 제보가 없는 부품이 왜 없는지
    acq_counts = {"shop": 0, "craftOnly": 0, "lootOnly": 0, "craftLoot": 0, "noRoute": 0, "unknown": 0}
    for pool in CATS:
        for cls in canon[pool]:
            a = acq.get(cls)
            if cls in items: acq_counts["shop"] += 1
            elif not a: acq_counts["unknown"] += 1
            elif a["craft"] and a["loot"]: acq_counts["craftLoot"] += 1
            elif a["craft"]: acq_counts["craftOnly"] += 1
            elif a["loot"]: acq_counts["lootOnly"] += 1
            else: acq_counts["noRoute"] += 1

    meta = {"source": "UEX Corp + Cornerstone UIF (커뮤니티 제보 기반) + SC Wiki (획득 경로)",
            "fetched": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%MZ"),
            "newestReport": uex_meta["newest"],
            "reportVersions": uex_meta["versions"],
            "matched": matched, "total": total,
            "matchedUEX": uex_matched, "matchedCStone": cs_matched,
            "notSold": len(not_sold),
            "coverage": {"parts": sum(total.values()), "withShop": sum(matched.values()), "byPool": coverage},
            "acq": acq_counts,
            "wikiClasses": len(acq)}
    json.dump({"meta": meta, "terms": terms, "items": items, "notSold": not_sold, "acq": acq},
              open(os.path.join(HERE, "public/shops.json"), "w"),
              ensure_ascii=False, separators=(",", ":"))
    print(json.dumps(meta, ensure_ascii=False))


if __name__ == "__main__": main()
