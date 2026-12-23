import http.client
import urllib.error

import pytest

from ballot_pipeline import cli, crawl_pu, fetch
from ballot_pipeline.http import InecUnavailable, OutsideUnavailable, on_inec


def fails_with(monkeypatch, exc):
    def boom(*a, **k):
        raise exc
    monkeypatch.setattr(crawl_pu, "crawl", boom)
    monkeypatch.setattr(fetch, "fetch_all", boom)


@pytest.mark.parametrize("exc", [
    urllib.error.HTTPError("https://cvr.inecnigeria.org/pu", 503, "Service Unavailable", None, None),
    urllib.error.URLError(TimeoutError("timed out")),
    TimeoutError("The read operation timed out"),
    ConnectionResetError(104, "Connection reset by peer"),
    http.client.IncompleteRead(b"partial"),
    InecUnavailable("INEC's locator page has no state list after 3 tries"),
])
def test_inec_not_answering_exits_75_so_the_action_tries_again(monkeypatch, exc):
    fails_with(monkeypatch, exc)
    assert cli.main(["crawl-pu"]) == cli.INEC_DID_NOT_ANSWER == 75


def test_a_real_problem_still_fails_for_the_owner(monkeypatch):
    fails_with(monkeypatch, urllib.error.HTTPError("https://www.inecnigeria.org/x.pdf", 404, "Not Found", None, None))
    with pytest.raises(urllib.error.HTTPError):  # a document that is gone is a change, not an outage
        cli.main(["fetch"])
    fails_with(monkeypatch, SystemExit("senate: expected 37 documents, INEC page lists 38"))
    with pytest.raises(SystemExit) as e:
        cli.main(["fetch"])
    assert e.value.code != 75
    fails_with(monkeypatch, ValueError("unexpected locator payload shape: {}"))
    with pytest.raises(ValueError):
        cli.main(["crawl-pu"])


def test_the_last_line_names_who_did_not_answer(monkeypatch, capsys):
    """The Action puts this line in the owner's message."""
    fails_with(monkeypatch, OutsideUnavailable("web.archive.org", "inec-constituencies-workbook: timed out"))
    assert cli.main(["fetch"]) == 75
    assert capsys.readouterr().err.splitlines()[-1] == (
        "web.archive.org did not answer (inec-constituencies-workbook: timed out): exit 75, try again later")
    fails_with(monkeypatch, urllib.error.URLError(TimeoutError("timed out")))
    cli.main(["fetch"])
    assert capsys.readouterr().err.splitlines()[-1].startswith("INEC did not answer (")


def test_on_inec():
    assert on_inec("https://www.inecnigeria.org/parties") and on_inec("https://cvr.inecnigeria.org/pu")
    assert on_inec("https://inecnigeria.org/x.xls")
    assert not on_inec("https://web.archive.org/web/2026/https://inecnigeria.org/x.xls")
    assert not on_inec("https://inecnigeria.org.example.com/x")
