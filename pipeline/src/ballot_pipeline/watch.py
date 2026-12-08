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
from .http import get
from .parties import parse_parties
from .paths import GENERATED_DIR, SOURCES_YAML
from .quotes import page_text, quote_on_page

PRESS_LINK = re.compile(r'href="(/press/[^"#?]+)"')
ANY_DOC_LINK = re.compile(r'href="(/documents/[^"]+\.pdf)"', re.I)  # some INEC files sit outside /documents/uploads/
CONFIRM_PAUSE_S = 30  # INEC sometimes serves an incomplete page: a web page's change counts only if a second read shows it too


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


def _web_page_changes(doc: dict, quotes: dict[str, list[str]]) -> list[str]:
    parties = json.loads((GENERATED_DIR / "parties.json").read_text()) if doc["id"] == "inec-parties" else None

    def read() -> list[str]:
        return html_page_changes(doc["id"], doc["url"], get(doc["url"]), quotes.get(doc["id"], []), parties)

    changes = read()
    if changes:
        time.sleep(CONFIRM_PAUSE_S)
        changes = read()
    return changes


def watch(summary_path: str | None = "watch-summary.md") -> int:
    reg = yaml.safe_load(SOURCES_YAML.read_text())
    recorded = json.loads((GENERATED_DIR / "sources.json").read_text())
    by_url = {s["file_url"]: s for s in recorded if "sha256" in s}
    changes: list[str] = []

    index = get(reg["index_page"]).decode("utf-8", errors="replace")
    doc_pages = sorted({d["page_url"] for d in reg["documents"] if d.get("page_url", "").startswith("https://www.inecnigeria.org/press/")})
    known_pages = {p["url"].split("inecnigeria.org", 1)[1] for p in reg["press_pages"]} | {u.split("inecnigeria.org", 1)[1] for u in doc_pages}
    for href in sorted(set(PRESS_LINK.findall(index)) - known_pages):
        changes.append(f"New statutory publication on INEC's 2027 page: https://www.inecnigeria.org{href}")
    if re.search(r"ballot\s*(paper|order|specimen)", index, re.I):
        changes.append("INEC's 2027 page mentions the ballot paper: check for a 2027 ballot order (D-011)")

    for page in reg["press_pages"]:
        html = get(page["url"]).decode("utf-8", errors="replace")
        links = {"https://www.inecnigeria.org" + urllib.parse.quote(h) for h in DOC_LINK.findall(html)}
        recorded_links = {u for u, s in by_url.items() if s.get("page_url") == page["url"]}
        for u in sorted(links - recorded_links):
            changes.append(f"{page['id']}: new document {u}")
        for u in sorted(recorded_links - links):
            changes.append(f"{page['id']}: document withdrawn {u}")
        for u in sorted(links & recorded_links):
            if hashlib.sha256(get(u)).hexdigest() != by_url[u]["sha256"]:
                changes.append(f"{page['id']}: document changed {u}")

    # a press page that holds one recorded document (State Assembly list): any other document posted there is new (OI-11, Borno)
    for page_url in doc_pages:
        html = get(page_url).decode("utf-8", errors="replace")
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
            changes += _web_page_changes(doc, quotes)
        elif hashlib.sha256(get(doc["url"])).hexdigest() != rec["sha256"]:
            changes.append(f"{doc['id']}: changed at {doc['url']}")

    text = "\n".join(f"- {c}" for c in changes) or "No changes."
    print(text)
    if summary_path:
        with open(summary_path, "w") as f:
            f.write("INEC sources changed since the last committed fetch:\n\n" + text +
                    "\n\nRun `make fetch build verify`, review `data/generated` diffs, and follow the phase routine.\n")
    return 3 if changes else 0
