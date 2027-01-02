"""구매처 파이프라인 단위 시험 — 네트워크 없이 파싱·매칭 규칙만 검증한다."""
import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("fetch_shops", ROOT / "fetch_shops.py")
fs = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fs)


def cstone_page_html(rows, size=None):
    """Cornerstone 품목 페이지의 판매처 표를 흉내낸 HTML."""
    size_row = (f'<tr><td style="text-align:right">SIZE</td><td style="text-align:left">{size}</td></tr>'
                if size is not None else '')
    trs = ''.join(
        f'<tr><td style="font-size: 13px;"><a style="color: #dddddd;" href="/Location1/{loc}">{loc}</a></td>'
        f'<td style="font-size: 13px;">{price}</td><td>2956-05-26</td></tr>'
        for loc, price in rows)
    return ('<table><tbody>' + size_row + '</tbody></table>'
            '<table id="table"><tbody>' + trs + '</tbody></table>')


class CornerstoneParseTests(unittest.TestCase):
    def test_radar_page_parses_under_new_path(self):
        # 2026-12 사이트 개편 뒤 Cornerstone 은 레이더를 /Radars1/ 아래에 둔다.
        page = cstone_page_html([("Stanton - microTech - New Babbage - The Commons - Plaza - Omega Pro", "44 000")])
        got = fs.parse_cstone_page("https://finder.cstone.space/Radars1/c91b0d85", page, "radars")
        self.assertIsNotNone(got)
        size, rows = got
        self.assertIsNone(size)
        self.assertEqual(rows, [("Stanton", "Omega Pro", "microTech / New Babbage / The Commons / Plaza", 44000)])

    def test_page_from_another_category_is_rejected(self):
        page = cstone_page_html([("Stanton - ArcCorp - Area18 - CenterMass", "15 461")])
        self.assertIsNone(fs.parse_cstone_page("https://finder.cstone.space/ShipWeapons1/abc", page, "coolers"))
        # 함선 부품이 아닌 품목(해킹칩)은 터렛으로 오인하지 않는다
        self.assertIsNone(fs.parse_cstone_page("https://finder.cstone.space/HackingChips1/abc", page, "turrets"))
        # 미사일과 미사일 랙은 경로가 다르다
        self.assertIsNone(fs.parse_cstone_page("https://finder.cstone.space/ShipMissileRacks1/abc", page, "missiles"))

    def test_ship_prefixed_pages_still_parse(self):
        page = cstone_page_html([("Pyro - Bloom - Orbituary - Ship Parts", "120 000")], size=2)
        size, rows = fs.parse_cstone_page("https://finder.cstone.space/ShipCoolers1/abc", page, "coolers")
        self.assertEqual(size, 2)
        self.assertEqual(rows, [("Pyro", "Ship Parts", "Bloom / Orbituary", 120000)])

    def test_unsold_and_non_system_rows_are_ignored(self):
        page = cstone_page_html([("Not Sold directly or at all", ""),
                                 ("Olisar - Unknown place", "10 000"),
                                 ("Stanton - Crusader - Orison - Cousin Crow's", "38 400")])
        size, rows = fs.parse_cstone_page("https://finder.cstone.space/ShipCoolers1/x", page, "coolers")
        self.assertEqual(rows, [("Stanton", "Cousin Crow's", "Crusader / Orison", 38400)])


class UexMatchTests(unittest.TestCase):
    def test_size_match_prefers_priced_item(self):
        cands = [{"id": 1, "name": "Glacier", "size": "1"}, {"id": 2, "name": "Glacier", "size": "1"}]
        self.assertEqual(fs.pick_uex(cands, {"name": "Glacier", "size": 1}, {2: [1]}, set()), cands[1])

    def test_size_field_error_uses_unique_name_candidate(self):
        # UEX 는 SNSR7 사이즈를 '' 로, 같은 이름의 다른 변종을 '2' 로 갖고 있다. db 부품은 S1.
        cands = [{"id": 1, "name": "SNSR7", "size": "2"}, {"id": 2, "name": "SNSR7", "size": ""}]
        self.assertEqual(fs.pick_uex(cands, {"name": "SNSR7", "size": 1}, {2: [1]}, set()), cands[1])

    def test_other_size_is_not_borrowed_when_db_has_that_size(self):
        # db 에 Revenant Gatling S3/S4/S6 이 다 있으면 S4 품목을 S6 부품에 붙이지 않는다.
        cands = [{"id": 1, "name": "Revenant Gatling", "size": "4"}]
        self.assertIsNone(fs.pick_uex(cands, {"name": "Revenant Gatling", "size": 6}, {1: [1]}, {"3", "4"}))

    def test_single_candidate_without_prices_is_still_usable(self):
        cands = [{"id": 1, "name": "Helios IP-20", "size": "2"}]
        self.assertEqual(fs.pick_uex(cands, {"name": "Helios IP-20", "size": 2}, {}, set()), cands[0])

    def test_no_candidates(self):
        self.assertIsNone(fs.pick_uex([], {"name": "X", "size": 1}, {}, set()))


class MergeTests(unittest.TestCase):
    def test_duplicate_offers_collapse_and_sort_by_price(self):
        uex = [[3, 500, "U"], [1, 100, "U"]]
        cstone = [[1, 100, "C"], [2, 300, "C"], [3, 500, "C"]]
        self.assertEqual(fs.merge_offers(uex, cstone), [[1, 100, "U"], [2, 300, "C"], [3, 500, "U"]])


class WikiAcqTests(unittest.TestCase):
    def test_class_flags_and_uuid_map(self):
        pages = {
            "Ship.Cooler": {"data": [
                {"class_name": "COOL_AEGS_S01_Glacier_SCItem", "uuid": "u-1", "is_craftable": True,
                 "is_lootable": False, "blueprint": [{"name": "Glacier"}]},
                {"class_name": "COOL_X_NoBlueprint", "uuid": "u-2", "is_craftable": False,
                 "is_lootable": True, "blueprint": []}],
                "meta": {"last_page": 1}},
        }
        orig_get, orig_classes = fs.wiki_get, fs.WIKI_CLASS
        fs.WIKI_CLASS = {"coolers": "Ship.Cooler"}
        fs.wiki_get = lambda path: pages.get(fs.WIKI_CLASS["coolers"]) if "Ship.Cooler" in path else None
        try:
            acq, uuid_by_class = fs.fetch_wiki()
        finally:
            fs.wiki_get, fs.WIKI_CLASS = orig_get, orig_classes
        self.assertEqual(acq["COOL_AEGS_S01_Glacier_SCItem"], {"craft": True, "loot": False, "bp": "Glacier"})
        self.assertEqual(acq["COOL_X_NoBlueprint"], {"craft": False, "loot": True, "bp": None})
        self.assertEqual(uuid_by_class["COOL_AEGS_S01_Glacier_SCItem"], "u-1")

    def test_wiki_failure_yields_empty_maps(self):
        orig_get = fs.wiki_get
        fs.wiki_get = lambda path: None
        try:
            acq, uuid_by_class = fs.fetch_wiki()
        finally:
            fs.wiki_get = orig_get
        self.assertEqual((acq, uuid_by_class), ({}, {}))


class CanonTests(unittest.TestCase):
    def test_variant_classes_collapse_to_one_representative(self):
        db = {p: [] for p in fs.CATS}
        db["coolers"] = [
            {"class": "COOL_AEGS_S01_Glacier_SCItem", "name": "Glacier", "size": 1},
            {"class": "COOL_AEGS_S01_Glacier_SCItem_Mounted", "name": "Glacier", "size": 1},
            {"class": "COOL_ACOM_S02_AbsoluteZero_SCItem", "name": "AbsoluteZero", "size": 2},
        ]
        canon = fs.canon_classes(db)["coolers"]
        self.assertIn("COOL_AEGS_S01_Glacier_SCItem", canon)
        self.assertNotIn("COOL_AEGS_S01_Glacier_SCItem_Mounted", canon)
        self.assertEqual(fs.sibling_sizes(canon)["glacier"], {"1"})


if __name__ == "__main__":
    unittest.main()
