"""Keep what a rebuild needs at hand while INEC changes nothing (D-102).

When INEC changes a list, the rebuild needs INEC's polling-unit locator (about 9,600 requests, up to two hours from nothing),
IReV's ward lists and two documents kept on other sites. The Action caches them, but GitHub deletes a cache no run has read
for 7 days: after a quiet fortnight the next change would first wait for the whole crawl, with INEC answering all the way.
So the Action restores the cache before every check, and after a check that found nothing it runs this to finish the rest."""

from __future__ import annotations

import hashlib
import urllib.parse

import yaml

from . import crawl_irev, crawl_pu
from .fetch import copy_on_record, recorded_sources
from .http import get, no_answer, on_inec, reason
from .paths import RAW_DIR, SOURCES_YAML


def keep_ready(log=print) -> None:
    """The quick ones first: the Action stops this after a while, and the next run carries on from there."""
    for what, work in (("the documents on other sites", copies_from_other_sites), ("IReV's ward lists", _irev),
                       ("the polling-unit crawl", _polling_units)):
        try:
            work(log)
        except Exception as e:
            if not no_answer(e):
                raise
            log(f"{what}: not finished, as the site did not answer ({reason(e)}); the next run carries on from here")


def copies_from_other_sites(log=print) -> None:
    """The documents `fetch` falls back on when the National Library or the Internet Archive does not answer."""
    on_record = recorded_sources()
    for doc in yaml.safe_load(SOURCES_YAML.read_text())["documents"]:
        rec = on_record.get(doc["id"])
        if on_inec(doc["url"]) or rec is None or copy_on_record(rec) is not None:
            continue
        site = urllib.parse.urlsplit(doc["url"]).hostname
        try:
            body = get(doc["url"], retries=3, timeout=60)
        except Exception as e:
            if not no_answer(e):
                raise
            log(f"{doc['id']}: no copy yet, as {site} did not answer ({reason(e)})")
            continue
        if hashlib.sha256(body).hexdigest() != rec["sha256"]:
            log(f"{doc['id']}: {site} now serves something else, which the watcher reports as a change")
            continue
        path = RAW_DIR / rec["local_file"]
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        log(f"{doc['id']}: kept a copy, {len(body):,} bytes")


def _irev(log=print) -> None:
    if not (crawl_irev.IREV_RAW_DIR / "crawl.json").exists():
        crawl_irev.crawl(log)


def _polling_units(log=print) -> None:
    if not (crawl_pu.PU_RAW_DIR / "crawl.json").exists():
        crawl_pu.crawl(log)
