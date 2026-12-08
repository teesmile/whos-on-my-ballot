import json
import urllib.parse

import pytest

from ballot_pipeline import crawl_pu as c
from ballot_pipeline.http import InecUnavailable

EMPTY = b'[{"0": "--SELECT--", "selected": "0"}]'


def locator(states=37, title="Polling Unit Locator"):
    opts = "".join(f'<option value="{i}">{i:02d} - STATE {i}</option>' for i in range(1, states + 1))
    return (f'<html><head><title>{title}</title></head><body><select name="data[Search][state_id]" class="x">'
            f'<option value="">SELECT STATE</option>{opts}</select></body></html>').encode()


def api(answers: dict[str, list]):
    """INEC's three PublicApi endpoints: state 1 has one LGA (101) with one ward (1001) of two polling units; other states none.
    `answers` overrides a request: {"<kind>:<id>": [response, ...]} served in order (bytes, or an exception to raise)."""
    defaults = {"lgas:1": b'[{"0": "--SELECT--", "selected": "0", "101": "01 - ONE"}]',
                "wards:101": b'[{"0": "--SELECT--", "selected": "0", "1001": "01 - WARD ONE"}]',
                "pus:1001": b'[{"0": "--SELECT--", "selected": "0", "9": "001 - SCHOOL", "10": "002 - MARKET"}]'}
    calls = []

    def get(url, retries=5, timeout=120):
        calls.append((url, retries))
        if url == c.LOCATOR_URL:
            key = "locator"
        else:
            kind = url.split("/PublicApi/", 1)[1].split("/", 1)[0]
            key = f"{kind}:{urllib.parse.parse_qs(urllib.parse.urlsplit(url).query).popitem()[1][0]}"
        if answers.get(key):
            r = answers[key].pop(0)
        else:
            r = locator() if key == "locator" else defaults.get(key, EMPTY)
        if isinstance(r, Exception):
            raise r
        return r

    return get, calls


@pytest.fixture
def raw(tmp_path, monkeypatch):
    monkeypatch.setattr(c, "PU_RAW_DIR", tmp_path / "pu")
    monkeypatch.setattr(c.time, "sleep", lambda s: None)
    return tmp_path / "pu"


def test_a_locator_page_without_the_state_list_is_never_cached(raw, monkeypatch):
    get, calls = api({"locator": [b"<html><title>Service Unavailable</title><p>Try later</p></html>"] * 3})
    monkeypatch.setattr(c, "_get", get)
    with pytest.raises(InecUnavailable, match="has no state list after 3 tries .*'Service Unavailable'.*next run tries again"):
        c.crawl(log=lambda *_: None)
    assert len(calls) == c.LOCATOR_TRIES and not (raw / "locator.html").exists()


def test_a_short_state_list_is_not_cached_either(raw, monkeypatch):
    get, _ = api({"locator": [locator(states=5)] * 3})
    monkeypatch.setattr(c, "_get", get)
    with pytest.raises(InecUnavailable, match="lists 5 states, not 37"):
        c.crawl(log=lambda *_: None)
    assert not (raw / "locator.html").exists()


def test_the_locator_page_is_read_again_and_the_crawl_completes(raw, monkeypatch):
    get, calls = api({"locator": [b"<html><p>busy</p></html>"]})
    monkeypatch.setattr(c, "_get", get)
    meta = c.crawl(log=lambda *_: None)
    assert meta["counts"] == {"states": 37, "lgas": 1, "wards": 1, "pus": 2}
    assert (raw / "locator.html").read_bytes() == locator()
    assert json.loads((raw / "crawl.json").read_text())["counts"]["pus"] == 2
    assert not list(raw.rglob("*.part"))
    assert {r for u, r in calls if "/PublicApi/" in u} == {c.CRAWL_RETRIES}  # the long crawl waits out INEC's outages


def test_junk_is_not_cached_and_the_next_run_resumes(raw, monkeypatch):
    get, _ = api({"wards:101": [b"<html>Gateway Time-out</html>"]})
    monkeypatch.setattr(c, "_get", get)
    with pytest.raises(InecUnavailable, match="not JSON"):
        c.crawl(log=lambda *_: None)
    assert (raw / "lgas" / "1.json").exists() and not (raw / "wards" / "101.json").exists()
    assert not (raw / "crawl.json").exists()  # an unfinished crawl has no crawl.json
    get, calls = api({})
    monkeypatch.setattr(c, "_get", get)
    assert c.crawl(log=lambda *_: None)["counts"]["pus"] == 2
    fetched = [u for u, _ in calls]
    state_1_lgas = f"{c.BASE}/PublicApi/lgas/1/Search?" + urllib.parse.urlencode({"data[Search][state_id]": "1"})
    assert state_1_lgas not in fetched and c.LOCATOR_URL not in fetched  # both came from the cache
    assert any("local_government_id" in u for u in fetched)  # the ward list that failed is fetched again


def test_a_wrongly_shaped_answer_is_not_cached(raw, monkeypatch):
    get, _ = api({"pus:1001": [b'{"error": "rate limited"}']})
    monkeypatch.setattr(c, "_get", get)
    with pytest.raises(ValueError, match="unexpected locator payload shape"):
        c.crawl(log=lambda *_: None)
    assert not (raw / "pus" / "1001.json").exists()
