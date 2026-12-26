import hashlib
import json
import urllib.error

import pytest
import yaml

from ballot_pipeline import watch as w
from ballot_pipeline.http import InecUnavailable

CAL = "https://www.inecnigeria.org/elections/calendar"
PARTIES = "https://www.inecnigeria.org/parties"
QUOTES = ["Presidential / National Assembly Election Nationwide (36 States & FCT) General Election January 16, 2027"]
REGISTER = [{"acronym": "APC", "name": "All Progressives Congress"}, {"acronym": "PDP", "name": "Peoples Democratic Party"}]


def nuxt_page(body: str, build: str = "a1") -> bytes:
    """An INEC page as its Nuxt site serves it: the build id and script names change on every deploy, the text does not."""
    return (f'<html><head><script>window.__NUXT__={{config:{{app:{{buildId:"{build}"}}}}}}</script>'
            f'<link rel="modulepreload" href="/_nuxt/entry.{build}.js"></head><body><main>{body}</main></body></html>').encode()


def calendar(date="January 16, 2027"):
    return ("<h2>Presidential / National Assembly Election</h2><p>Nationwide (36 States &amp; FCT)</p>"
            f"<span>General Election</span> <b>{date}</b>")


def cards(*parties):
    return "".join(f'<a href="/parties/{a.lower()}" class="card"><img src="/_nuxt/{a.lower()}.x1.jpg"><span>{a}</span>'
                   f"<span>{n}</span></a>" for a, n in parties)


def test_quotes_by_source_reads_the_election_day_page():
    q = w.quotes_by_source()
    assert any("January 16, 2027" in s for s in q["inec-calendar"])
    assert any("February 6, 2027" in s for s in q["inec-calendar"])
    assert "Polling units open nationwide at 8:30 AM" in q["inec-voter-education"]


def test_a_new_deploy_alone_is_not_a_change():
    before, after = nuxt_page(calendar(), build="a1"), nuxt_page(calendar(), build="b2")
    assert hashlib.sha256(before).digest() != hashlib.sha256(after).digest()  # what the old byte-for-byte check flagged
    assert w.html_page_changes("inec-calendar", CAL, after, QUOTES, None) == []


def test_a_quoted_statement_that_changed_is_a_change():
    changes = w.html_page_changes("inec-calendar", CAL, nuxt_page(calendar("January 23, 2027")), QUOTES, None)
    assert len(changes) == 1 and "no longer says" in changes[0] and "January 16, 2027" in changes[0]


def test_party_register():
    same = nuxt_page(cards(("PDP", "Peoples Democratic Party"), ("APC", "All Progressives Congress")), build="z9")
    assert w.html_page_changes("inec-parties", PARTIES, same, [], REGISTER) == []
    changed = nuxt_page(cards(("APC", "All Progressives Congress"), ("PDP", "Peoples Democratic Party of Nigeria"),
                              ("NEW", "New Party")))
    assert w.html_page_changes("inec-parties", PARTIES, changed, [], REGISTER) == [
        "inec-parties: party added to INEC's register: NEW (New Party)",
        "inec-parties: party name changed on INEC's register: PDP 'Peoples Democratic Party' -> 'Peoples Democratic Party of Nigeria'",
    ]
    removed = w.html_page_changes("inec-parties", PARTIES, nuxt_page(cards(("APC", "All Progressives Congress"))), [], REGISTER)
    assert removed == ["inec-parties: party removed from INEC's register: PDP (Peoples Democratic Party)"]
    assert "lists no parties" in w.html_page_changes("inec-parties", PARTIES, nuxt_page("<p>Maintenance</p>"), [], REGISTER)[0]
    unreadable = nuxt_page('<a href="/parties/x" class="card"><img src="/_nuxt/x.jpg"><span>lowercase</span><span>X</span></a>')
    assert "can no longer be read" in w.html_page_changes("inec-parties", PARTIES, unreadable, [], REGISTER)[0]


@pytest.fixture
def fake_inec(tmp_path, monkeypatch):
    """A registry with one press page (one PDF), one PDF document and two web pages; INEC answers from `pages`."""
    pdf, doc = b"%PDF-1.4 list", b"%PDF-1.4 notice"
    press = "https://www.inecnigeria.org/press/list"
    pdf_url = "https://www.inecnigeria.org/documents/uploads/final-list-lagos-governorship.pdf"
    doc_url = "https://www.inecnigeria.org/documents/press/notice.pdf"
    reg = {"index_page": "https://www.inecnigeria.org/2027", "press_pages": [{"id": "governorship", "url": press}],
           "documents": [{"id": "notice", "url": doc_url}, {"id": "inec-calendar", "kind": "html", "url": CAL},
                         {"id": "inec-parties", "kind": "html", "url": PARTIES}]}
    recorded = [{"source_id": "governor-lagos", "file_url": pdf_url, "page_url": press, "sha256": hashlib.sha256(pdf).hexdigest()},
                {"source_id": "notice", "file_url": doc_url, "sha256": hashlib.sha256(doc).hexdigest()},
                {"source_id": "inec-calendar", "file_url": CAL, "sha256": "0" * 64},
                {"source_id": "inec-parties", "file_url": PARTIES, "sha256": "0" * 64}]
    (tmp_path / "sources.yaml").write_text(yaml.safe_dump(reg))
    (tmp_path / "sources.json").write_text(json.dumps(recorded))
    (tmp_path / "parties.json").write_text(json.dumps(REGISTER))
    pages = {reg["index_page"]: b"<p>2027</p>", press: b'<a href="/documents/uploads/final-list-lagos-governorship.pdf">',
             pdf_url: pdf, doc_url: doc, CAL: nuxt_page(calendar(), build="new"),
             PARTIES: nuxt_page(cards(("APC", "All Progressives Congress"), ("PDP", "Peoples Democratic Party")), build="new")}
    reads: list[str] = []

    def get(url, *a, **k):
        reads.append(url)
        answer = pages[url]
        answer = answer.pop(0) if isinstance(answer, list) else answer
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(w, "SOURCES_YAML", tmp_path / "sources.yaml")
    monkeypatch.setattr(w, "GENERATED_DIR", tmp_path)
    monkeypatch.setattr(w, "get", get)
    monkeypatch.setattr(w, "quotes_by_source", lambda: {"inec-calendar": QUOTES})
    monkeypatch.setattr(w.time, "sleep", lambda s: None)
    return pages, reads, doc_url, tmp_path


def test_watch_is_quiet_when_only_inec_markup_changed(fake_inec):
    _, reads, _, tmp = fake_inec
    assert w.watch(str(tmp / "summary.md")) == 0
    assert "No changes." in (tmp / "summary.md").read_text()
    assert reads.count(CAL) == 1  # an unchanged page is read once


def test_watch_still_compares_pdfs_byte_for_byte(fake_inec):
    pages, _, doc_url, tmp = fake_inec
    pages[doc_url] = b"%PDF-1.4 notice, corrected"
    assert w.watch(str(tmp / "summary.md")) == 3
    assert f"notice: changed at {doc_url}" in (tmp / "summary.md").read_text()


def test_a_web_page_change_must_be_seen_twice(fake_inec):
    pages, reads, _, tmp = fake_inec
    pages[CAL] = [nuxt_page("<p>Service temporarily unavailable</p>"), nuxt_page(calendar())]  # one bad read, then the page
    assert w.watch(str(tmp / "summary.md")) == 0
    assert reads.count(CAL) == 2
    pages[CAL] = [nuxt_page(calendar("January 23, 2027"))] * 2
    assert w.watch(str(tmp / "summary.md")) == 3
    assert "no longer says" in (tmp / "summary.md").read_text()


TIMED_OUT = urllib.error.URLError(TimeoutError("timed out"))
LIBRARY = "https://nigeriareposit.nln.gov.ng/server/api/core/bitstreams/b62fb209/content"


def add_document(pages, tmp, doc_id, url, body):
    """One more registered document, recorded as `body`."""
    reg = yaml.safe_load((tmp / "sources.yaml").read_text())
    recorded = json.loads((tmp / "sources.json").read_text())
    reg["documents"].insert(0, {"id": doc_id, "kind": "reference", "url": url})
    recorded.append({"source_id": doc_id, "file_url": url, "sha256": hashlib.sha256(body).hexdigest()})
    (tmp / "sources.yaml").write_text(yaml.safe_dump(reg))
    (tmp / "sources.json").write_text(json.dumps(recorded))
    pages[url] = body


def test_another_site_that_does_not_answer_does_not_stop_the_check(fake_inec):
    """19, 20 and 23 Dec 2026: the National Library's copy of the Constitution timed out after INEC had answered everything."""
    pages, reads, _, tmp = fake_inec
    add_document(pages, tmp, "constitution-1999", LIBRARY, b"%PDF-1.4 constitution")
    pages[LIBRARY] = TIMED_OUT
    assert w.watch(str(tmp / "summary.md")) == 0
    summary = (tmp / "summary.md").read_text()
    assert "No changes." in summary and "content on nigeriareposit.nln.gov.ng (timed out)" in summary
    assert set(pages) == set(reads)  # everything INEC serves was still read


def test_a_change_on_another_site_is_still_reported(fake_inec):
    pages, _, _, tmp = fake_inec
    add_document(pages, tmp, "constitution-1999", LIBRARY, b"%PDF-1.4 constitution")
    pages[LIBRARY] = b"%PDF-1.4 constitution, amended"
    assert w.watch(str(tmp / "summary.md")) == 3
    assert f"constitution-1999: changed at {LIBRARY}" in (tmp / "summary.md").read_text()


def test_only_a_cited_document_on_another_site_can_be_left_out_of_the_checks():
    from ballot_pipeline.fetch import only_cited

    assert only_cited({"id": "constitution-1999", "kind": "reference", "url": LIBRARY})
    assert not only_cited({"id": "workbook", "kind": "workbook", "url": "https://web.archive.org/web/2026id_/https://inecnigeria.org/a.xls"})
    assert not only_cited({"id": "act", "kind": "reference", "url": "https://www.inecnigeria.org/documents/act.pdf"})


def test_one_inec_address_that_does_not_answer_leaves_the_rest_checked(fake_inec):
    pages, reads, doc_url, tmp = fake_inec
    pages[doc_url] = urllib.error.HTTPError(doc_url, 504, "Gateway Time-out", None, None)
    with pytest.raises(InecUnavailable) as e:
        w.watch(str(tmp / "summary.md"))
    assert str(e.value) == "notice.pdf (HTTP 504)"
    assert set(pages) == set(reads)
    pages[PARTIES] = nuxt_page(cards(("APC", "All Progressives Congress")))  # a change found meanwhile is not lost
    assert w.watch(str(tmp / "summary.md")) == 3
    summary = (tmp / "summary.md").read_text()
    assert "party removed from INEC's register: PDP" in summary and "did not answer for 1 address(es)" in summary


def test_the_watcher_stops_when_inec_is_down(fake_inec):
    pages, reads, doc_url, tmp = fake_inec
    index, press, *_ = list(pages)
    pages[index] = TIMED_OUT
    with pytest.raises(InecUnavailable):
        w.watch(str(tmp / "summary.md"))
    assert reads == [index]
    pages[index] = b"<p>2027</p>"
    for url in (press, "https://www.inecnigeria.org/documents/uploads/final-list-lagos-governorship.pdf", doc_url):
        pages[url] = TIMED_OUT
    reads.clear()
    with pytest.raises(InecUnavailable) as e:
        w.watch(str(tmp / "summary.md"))
    assert len(reads) == 4 and CAL not in reads  # after three addresses in a row, no more are asked
    assert str(e.value) == "list (timed out), final-list-lagos-governorship.pdf (timed out) and 1 more"


def test_a_document_inec_took_down_waits_for_the_owner(fake_inec):
    pages, _, doc_url, tmp = fake_inec
    pages[doc_url] = urllib.error.HTTPError(doc_url, 404, "Not Found", None, None)
    with pytest.raises(urllib.error.HTTPError):
        w.watch(str(tmp / "summary.md"))
