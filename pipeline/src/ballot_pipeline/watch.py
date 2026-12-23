"""Check INEC for changes to anything the site depends on. Never publishes: it reports (exit 3) and the GitHub Action
decides what happens next (D-102)."""

from __future__ import annotations

import hashlib
import json
import re
import time
import urllib.parse

import yaml

from .election_day import FILE as ELECTION_DAY_YAML
from .fetch import DOC_LINK
from .http import InecUnavailable, get, no_answer, on_inec, reason
from .parties import parse_parties
from .paths import GENERATED_DIR, SOURCES_YAML
from .quotes import page_text, quote_on_page

PRESS_LINK = re.compile(r'href="(/press/[^"#?]+)"')
ANY_DOC_LINK = re.compile(r'href="(/documents/[^"]+\.pdf)"', re.I)  # some INEC files sit outside /documents/uploads/
CONFIRM_PAUSE_S = 30  # INEC sometimes serves an incomplete page: a web page's change counts only if a second read shows it too
# How long one address gets. INEC answers each of these in under a second when it is up, so the pipeline's usual five tries of
# two minutes only keep a dead address waiting: ten minutes on 19, 20 and 23 Dec 2026.
INEC_TRIES, INEC_TIMEOUT_S = 3, 60
OUTSIDE_TRIES, OUTSIDE_TIMEOUT_S = 2, 30  # a document kept on another site: nothing waits for it
GIVE_UP_AFTER = 3  # INEC addresses in a row without an answer: INEC is down, and the rest would only time out too


class Addresses:
    """Reads the watcher's addresses, and carries on past one that does not answer.

    One address that times out says nothing about the others. On 19, 20 and 23 Dec 2026 INEC answered all 110 requests
    before the National Library's copy of the 1999 Constitution timed out, and the whole check was thrown away as "INEC did
    not answer"."""

    def __init__(self) -> None:
        self.unread: list[str] = []   # INEC addresses that did not answer: without them the check is not finished
        self.outside: list[str] = []  # documents on other sites that did not answer: noted, and tried again next time
        self._in_a_row = 0

    def read(self, url: str) -> bytes | None:
        """What the address serves, or None if it did not answer."""
        inec = on_inec(url)
        tries, timeout = (INEC_TRIES, INEC_TIMEOUT_S) if inec else (OUTSIDE_TRIES, OUTSIDE_TIMEOUT_S)
        try:
            body = get(url, retries=tries, timeout=timeout)
        except Exception as e:
            if inec and not no_answer(e):
                raise  # a document INEC took down is a change for the owner, not an outage
            line = f"{_name(url)} ({reason(e)})"
        else:
            if inec:
                self._in_a_row = 0
            return body
        if not inec:
            self.outside.append(line)
            return None
        self.unread.append(line)
        self._in_a_row += 1
        if self._in_a_row >= GIVE_UP_AFTER:
            raise InecUnavailable(self.problem())
        return None

    def need(self, url: str) -> bytes:
        """What the address serves; without it there is nothing to check."""
        body = self.read(url)
        if body is None:
            raise InecUnavailable(self.problem())
        return body

    def problem(self) -> str:
        more = f" and {len(self.unread) - 2} more" if len(self.unread) > 2 else ""
        return ", ".join(self.unread[:2]) + more


def _name(url: str) -> str:
    """An address in a message: the file or page name INEC gives it, with its site when that is not INEC's website."""
    parts = urllib.parse.urlsplit(url)
    name = urllib.parse.unquote(parts.path.rstrip("/").rsplit("/", 1)[-1]) or parts.netloc
    return name if parts.hostname == "www.inecnigeria.org" else f"{name} on {parts.hostname}"


def quotes_by_source() -> dict[str, list[str]]:
    """Every INEC statement the /election-day/ page quotes, keyed by the source it is quoted from (election-day.yaml)."""
    data = yaml.safe_load(ELECTION_DAY_YAML.read_text())
    out: dict[str, set[str]] = {}
    for e in data["elections"]:
        out.setdefault(e["source_id"], set()).update(e["quotes"])
    out.setdefault(data["hours"]["source_id"], set()).update(data["hours"]["quotes"])
    for s in data["steps"]:
        out.setdefault(data["steps_source_id"], set()).update(s.get("quotes") or [])
    return {k: sorted(v) for k, v in out.items()}


def html_page_changes(source_id: str, url: str, body: bytes, quotes: list[str], parties: list[dict] | None) -> list[str]:
    """What changed on an INEC web page, judged by what the site takes from it: the statements it quotes (dates, times) and,
    for /parties, the register of parties. Never the page's bytes: INEC's site rebuilds its markup on every deploy (a build
    id, script names), which flagged all three web pages as changed on every run from 12 Nov to 8 Dec 2026 although
    nothing the site shows had changed. PDFs are still compared byte for byte."""
    changes = []
    text = page_text(body)
    for q in quotes:
        if not quote_on_page(q, text):
            changes.append(f"{source_id}: INEC's page no longer says {q!r} ({url})")
    if parties is not None:
        try:
            live = {p["acronym"]: p["name"] for p in parse_parties(body.decode("utf-8", errors="replace"))}
        except ValueError as e:
            return changes + [f"{source_id}: the party register on INEC's page can no longer be read ({e}) ({url})"]
        if not live:
            return changes + [f"{source_id}: INEC's page lists no parties ({url})"]
        old = {p["acronym"]: p["name"] for p in parties}
        changes += [f"{source_id}: party added to INEC's register: {a} ({live[a]})" for a in sorted(live.keys() - old.keys())]
        changes += [f"{source_id}: party removed from INEC's register: {a} ({old[a]})" for a in sorted(old.keys() - live.keys())]
        changes += [f"{source_id}: party name changed on INEC's register: {a} {old[a]!r} -> {live[a]!r}"
                    for a in sorted(old.keys() & live.keys()) if old[a] != live[a]]
    return changes


def _web_page_changes(doc: dict, quotes: dict[str, list[str]], asked: Addresses) -> list[str]:
    parties = json.loads((GENERATED_DIR / "parties.json").read_text()) if doc["id"] == "inec-parties" else None

    def read() -> list[str]:
        body = asked.read(doc["url"])
        return [] if body is None else html_page_changes(doc["id"], doc["url"], body, quotes.get(doc["id"], []), parties)

    changes = read()
    if changes:
        time.sleep(CONFIRM_PAUSE_S)
        changes = read()  # a second read INEC does not answer confirms nothing: the next check looks again
    return changes


def _changed(url: str, sha256: str, asked: Addresses) -> bool:
    body = asked.read(url)
    return body is not None and hashlib.sha256(body).hexdigest() != sha256


def _compare(reg: dict, recorded: list[dict], asked: Addresses, changes: list[str]) -> None:
    """Every address against what we have on record. Adds to `changes` as it goes, so what it found is kept even if INEC
    stops answering halfway."""
    by_url = {s["file_url"]: s for s in recorded if "sha256" in s}

    index = asked.need(reg["index_page"]).decode("utf-8", errors="replace")
    doc_pages = sorted({d["page_url"] for d in reg["documents"] if d.get("page_url", "").startswith("https://www.inecnigeria.org/press/")})
    known_pages = {p["url"].split("inecnigeria.org", 1)[1] for p in reg["press_pages"]} | {u.split("inecnigeria.org", 1)[1] for u in doc_pages}
    for href in sorted(set(PRESS_LINK.findall(index)) - known_pages):
        changes.append(f"New statutory publication on INEC's 2027 page: https://www.inecnigeria.org{href}")
    if re.search(r"ballot\s*(paper|order|specimen)", index, re.I):
        changes.append("INEC's 2027 page mentions the ballot paper: check for a 2027 ballot order (D-011)")

    for page in reg["press_pages"]:
        html = asked.read(page["url"])
        recorded_links = {u for u, s in by_url.items() if s.get("page_url") == page["url"]}
        links = recorded_links  # if the page does not answer, the documents we know from it are still compared
        if html is not None:
            links = {"https://www.inecnigeria.org" + urllib.parse.quote(h) for h in DOC_LINK.findall(html.decode("utf-8", errors="replace"))}
        for u in sorted(links - recorded_links):
            changes.append(f"{page['id']}: new document {u}")
        for u in sorted(recorded_links - links):
            changes.append(f"{page['id']}: document withdrawn {u}")
        for u in sorted(links & recorded_links):
            if _changed(u, by_url[u]["sha256"], asked):
                changes.append(f"{page['id']}: document changed {u}")

    # a press page that holds one recorded document (State Assembly list): any other document posted there is new (OI-11, Borno)
    for page_url in doc_pages:
        html = (asked.read(page_url) or b"").decode("utf-8", errors="replace")
        if not html:
            continue
        links = {"https://www.inecnigeria.org" + urllib.parse.quote(h, safe="/()") for h in ANY_DOC_LINK.findall(html)}
        mine = {d["url"] for d in reg["documents"] if d.get("page_url") == page_url}
        for u in sorted(links - mine):
            changes.append(f"{page_url}: new document {u}")
        for u in sorted(mine - links):
            changes.append(f"{page_url}: document no longer linked {u}")

    quotes = quotes_by_source()
    for doc in reg["documents"]:
        rec = next((s for s in recorded if s["source_id"] == doc["id"]), None)
        if not rec:
            continue
        if doc.get("kind") == "html":
            changes += _web_page_changes(doc, quotes, asked)
        elif _changed(doc["url"], rec["sha256"], asked):
            changes.append(f"{doc['id']}: changed at {doc['url']}")


def watch(summary_path: str | None = "watch-summary.md") -> int:
    reg = yaml.safe_load(SOURCES_YAML.read_text())
    recorded = json.loads((GENERATED_DIR / "sources.json").read_text())
    asked, changes, down = Addresses(), [], None
    try:
        _compare(reg, recorded, asked, changes)
    except InecUnavailable as e:
        down = e

    text = "\n".join(f"- {c}" for c in changes) or "No changes."
    if asked.unread:
        text += f"\n\nINEC did not answer for {len(asked.unread)} address(es) this time: " + "; ".join(asked.unread)
    if asked.outside:
        text += "\n\nNot compared this time, as another site did not answer: " + "; ".join(asked.outside)
    print(text)
    if summary_path:
        with open(summary_path, "w") as f:
            f.write("INEC sources changed since the last committed fetch:\n\n" + text +
                    "\n\nRun `make fetch build verify`, review `data/generated` diffs, and follow the phase routine.\n")
    if changes:  # reported now, whatever did not answer: the next check reads the rest
        return 3
    if asked.unread:
        raise InecUnavailable(asked.problem()) from down
    return 0
