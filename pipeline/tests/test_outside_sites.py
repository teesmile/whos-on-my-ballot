"""Documents kept on other sites (the National Library, the Internet Archive) must not hold up an INEC update."""

import hashlib
import json
import urllib.error

import pytest
import yaml

from ballot_pipeline import fetch, ready
from ballot_pipeline.http import InecUnavailable, OutsideUnavailable

BOOK_URL = "https://web.archive.org/web/20260815145133id_/https://inecnigeria.org/book.xls"
BODY = b"workbook"
TIMED_OUT = urllib.error.URLError(TimeoutError("timed out"))
REC = {"source_id": "inec-constituencies-workbook", "title": "INEC workbook", "file_url": "https://inecnigeria.org/book.xls",
       "local_file": "docs/inec-constituencies-workbook.xls", "sha256": hashlib.sha256(BODY).hexdigest(), "bytes": len(BODY),
       "retrieved_at": "2026-11-10T16:46:10+00:00", "kind": "workbook"}


@pytest.fixture
def project(tmp_path, monkeypatch):
    """A registry with one document, kept on the Internet Archive and recorded on 10 November."""
    raw, gen = tmp_path / "raw", tmp_path / "generated"
    gen.mkdir()
    (gen / "sources.json").write_text(json.dumps([REC]))
    (tmp_path / "sources.yaml").write_text(yaml.safe_dump({
        "press_pages": [], "polling_units": {"id": "pu", "title": "PU", "url": "https://cvr.inecnigeria.org/pu"},
        "documents": [{"id": REC["source_id"], "kind": "workbook", "url": BOOK_URL, "cite_url": REC["file_url"], "title": REC["title"]}]}))
    answers: dict[str, object] = {}

    def get(url, **k):
        a = answers[url]
        if isinstance(a, Exception):
            raise a
        return a

    for m in (fetch, ready):
        monkeypatch.setattr(m, "SOURCES_YAML", tmp_path / "sources.yaml")
        monkeypatch.setattr(m, "RAW_DIR", raw)
        monkeypatch.setattr(m, "get", get)
    monkeypatch.setattr(fetch, "GENERATED_DIR", gen)
    monkeypatch.setattr(fetch, "PU_RAW_DIR", raw / "pu")
    return answers, raw, gen


def keep_copy(raw, body=BODY):
    path = raw / REC["local_file"]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)


def test_fetch_keeps_the_record_when_the_other_site_does_not_answer(project):
    answers, raw, gen = project
    answers[BOOK_URL] = TIMED_OUT
    keep_copy(raw)
    log: list[str] = []
    fetch.fetch_all(log.append)
    assert json.loads((gen / "sources.json").read_text()) == [REC]  # not even the date changes: it was not read again
    assert log[0] == "kept inec-constituencies-workbook as recorded on 2026-11-10: web.archive.org did not answer (timed out)"


@pytest.mark.parametrize("copy", [None, b"another file"])
def test_fetch_stops_without_a_copy_it_can_trust(project, copy):
    answers, raw, _ = project
    answers[BOOK_URL] = TIMED_OUT
    if copy:
        keep_copy(raw, copy)
    with pytest.raises(OutsideUnavailable) as e:
        fetch.fetch_all(lambda s: None)
    assert e.value.site == "web.archive.org" and "inec-constituencies-workbook: timed out" in str(e.value)


def test_fetch_reads_it_again_when_the_site_answers(project):
    answers, _, gen = project
    answers[BOOK_URL] = BODY
    fetch.fetch_all(lambda s: None)
    rec, = json.loads((gen / "sources.json").read_text())
    assert rec["sha256"] == REC["sha256"] and rec["retrieved_at"] > REC["retrieved_at"] and rec["fetched_from"] == BOOK_URL


@pytest.fixture
def crawls(monkeypatch, tmp_path):
    ran: list[str] = []
    for mod, attr, name in ((ready.crawl_pu, "PU_RAW_DIR", "pu"), (ready.crawl_irev, "IREV_RAW_DIR", "irev")):
        monkeypatch.setattr(mod, attr, tmp_path / name)
        monkeypatch.setattr(mod, "crawl", lambda log=print, name=name: ran.append(name))
    return ran, tmp_path


def test_keep_ready_keeps_a_copy_and_crawls_what_is_missing(project, crawls):
    answers, raw, _ = project
    ran, tmp = crawls
    answers[BOOK_URL] = BODY
    ready.keep_ready(lambda s: None)
    assert (raw / REC["local_file"]).read_bytes() == BODY and ran == ["irev", "pu"]
    for name in ("pu", "irev"):  # both finished
        (tmp / name).mkdir()
        (tmp / name / "crawl.json").write_text("{}")
    answers.clear()  # nothing is asked for again
    ran.clear()
    ready.keep_ready(lambda s: None)
    assert ran == []


def test_keep_ready_never_keeps_a_different_file(project, crawls):
    answers, raw, _ = project
    answers[BOOK_URL] = b"a new edition"
    ready.keep_ready(lambda s: None)
    assert not (raw / REC["local_file"]).exists()


def test_keep_ready_goes_on_when_a_site_does_not_answer(project, crawls, monkeypatch):
    answers, _, _ = project
    ran, _ = crawls
    answers[BOOK_URL] = TIMED_OUT

    def down(log=print):
        raise InecUnavailable("INEC's locator page has no state list after 3 tries")
    monkeypatch.setattr(ready.crawl_irev, "crawl", down)
    log: list[str] = []
    ready.keep_ready(log.append)
    assert ran == ["pu"]
    assert any("no copy yet, as web.archive.org did not answer" in s for s in log) and any("carries on from here" in s for s in log)
