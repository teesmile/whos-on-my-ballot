"""Download every registered source into raw/, hash it, and record provenance in data/generated/sources.json."""

from __future__ import annotations

import hashlib
import json
import os
import re
import urllib.parse
from datetime import UTC, datetime

import yaml

from .http import OutsideUnavailable, get, no_answer, on_inec, reason
from .paths import GENERATED_DIR, PU_RAW_DIR, RAW_DIR, SOURCES_YAML
from .states import state_from_slug

DOC_LINK = re.compile(r'href="(/documents/uploads/[^"]+\.pdf)"')
FILE_NAME = re.compile(r"final-?list-(?P<state>[a-z-]+?)-(?:senatorial-districts?|house-of-representatives|governorship)\.pdf$")
SUFFIXES = {"workbook": ".xls", "html": ".html"}  # by a document's kind; anything else is a PDF


def _sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def _pdf_dates(path) -> dict:
    import pdfplumber

    with pdfplumber.open(path) as pdf:
        meta = pdf.metadata or {}
        return {"pdf_created": meta.get("CreationDate"), "pdf_modified": meta.get("ModDate"), "pages": len(pdf.pages)}


def _record(source_id: str, *, title: str, url: str, body: bytes, suffix: str, **extra) -> dict:
    (RAW_DIR / "docs").mkdir(parents=True, exist_ok=True)
    path = RAW_DIR / "docs" / f"{source_id}{suffix}"
    path.write_bytes(body)
    rec = {
        "source_id": source_id,
        "title": title,
        "file_url": url,
        "local_file": str(path.relative_to(RAW_DIR)),
        "sha256": _sha256(body),
        "bytes": len(body),
        "retrieved_at": datetime.now(UTC).isoformat(timespec="seconds"),
        **extra,
    }
    if suffix == ".pdf":
        rec.update(_pdf_dates(path))
    return rec


def recorded_sources() -> dict[str, dict]:
    """data/generated/sources.json as last committed, by source id."""
    path = GENERATED_DIR / "sources.json"
    return {s["source_id"]: s for s in json.loads(path.read_text())} if path.exists() else {}


def copy_on_record(rec: dict | None) -> bytes | None:
    """The raw file this machine already has for a recorded document, if it is still the recorded one."""
    path = RAW_DIR / rec["local_file"] if rec and "local_file" in rec else None
    body = path.read_bytes() if path and path.exists() else None
    return body if body is not None and _sha256(body) == rec["sha256"] else None


def _outside(doc: dict, rec: dict | None, log) -> bytes | None:
    """A document kept on another site: the National Library's 1999 Constitution, and the Internet Archive's copy of INEC's
    constituency workbook. INEC changes neither, so a site that does not answer must not hold up an INEC update (it did not
    on 3 of 14 checks from 19 to 23 Dec 2026). None means: keep the record and the copy we have."""
    try:
        return get(doc["url"], retries=3, timeout=60)
    except Exception as e:
        if not no_answer(e):
            raise
        site = urllib.parse.urlsplit(doc["url"]).hostname
        if copy_on_record(rec) is None:
            raise OutsideUnavailable(site, f"{doc['id']}: {reason(e)}") from e
        log(f"kept {doc['id']} as recorded on {rec['retrieved_at'][:10]}: {site} did not answer ({reason(e)})")
        return None


def only_cited(doc: dict) -> bool:
    """A document on another site that the site only links to, such as the National Library's 1999 Constitution. Nothing reads
    its file, so GitHub's checks (FOR_TESTS) go on without it: that site didn't answer three of them on 26 Dec 2026."""
    return doc.get("kind") == "reference" and not on_inec(doc["url"])


def fetch_all(log=print) -> list[dict]:
    reg = yaml.safe_load(SOURCES_YAML.read_text())
    on_record = recorded_sources()
    records: list[dict] = []

    for page in reg["press_pages"]:
        html = get(page["url"]).decode("utf-8", errors="replace")
        (RAW_DIR / "pages").mkdir(parents=True, exist_ok=True)
        (RAW_DIR / "pages" / f"{page['id']}.html").write_text(html)
        links = sorted(set(DOC_LINK.findall(html)))
        if len(links) != page["expect_documents"]:
            raise SystemExit(f"{page['id']}: expected {page['expect_documents']} documents, INEC page lists {len(links)}")
        for href in links:
            url = "https://www.inecnigeria.org" + urllib.parse.quote(href)
            name = href.rsplit("/", 1)[1]
            if page["race"] == "president":
                source_id, state = "president", None
            else:
                m = FILE_NAME.search(name)
                if not m:
                    raise SystemExit(f"cannot read state from INEC file name {name!r}")
                state = state_from_slug(m.group("state"))
                source_id = f"{page['race']}-{m.group('state')}"
            records.append(
                _record(source_id, title=page["title"], url=url, body=get(url), suffix=".pdf",
                        page_url=page["url"], race=page["race"], election=page["election"], state=state)
            )
            log(f"fetched {source_id}")

    for doc in reg["documents"]:
        if os.environ.get("FOR_TESTS") and only_cited(doc) and doc["id"] in on_record:
            records.append(on_record[doc["id"]])
            log(f"left out {doc['id']}: no test reads it")
            continue
        body = get(doc["url"]) if on_inec(doc["url"]) else _outside(doc, on_record.get(doc["id"]), log)
        if body is None:
            records.append(on_record[doc["id"]])
            continue
        suffix = SUFFIXES.get(doc.get("kind"), ".pdf")
        extra = {k: doc[k] for k in ("race", "election", "use_states", "kind", "archive_url", "page_url", "sn_per_state") if k in doc}
        rec = _record(doc["id"], title=doc["title"], url=doc.get("cite_url", doc["url"]), body=body, suffix=suffix,
                      fetched_from=doc["url"], **extra)
        records.append(rec)
        log(f"fetched {doc['id']}")

    pu = reg["polling_units"]
    crawl_meta = PU_RAW_DIR / "crawl.json"
    if crawl_meta.exists():
        from .manifest import write_pu_manifest

        meta = json.loads(crawl_meta.read_text())
        manifest = write_pu_manifest()
        records.append({"source_id": pu["id"], "title": pu["title"], "file_url": pu["url"],
                        "retrieved_at": meta.get("finished_at"), "crawl": meta,
                        "manifest": "pu-manifest.json", "files": manifest["files"], "sha256": manifest["digest"]})

    irev = reg.get("irev")
    irev_meta = RAW_DIR / "irev" / "crawl.json"
    if irev and irev_meta.exists():
        from .irev import write_manifest as write_irev_manifest

        meta = json.loads(irev_meta.read_text())
        m = write_irev_manifest()
        records.append({"source_id": irev["id"], "title": irev["title"], "file_url": irev["url"], "retrieved_at": meta.get("finished_at"),
                        "crawl": meta, "manifest": "irev-manifest.json", "files": m["files"], "sha256": m["digest"]})

    GENERATED_DIR.mkdir(parents=True, exist_ok=True)
    (GENERATED_DIR / "sources.json").write_text(json.dumps(records, indent=2, ensure_ascii=False) + "\n")
    log(f"{len(records)} sources recorded")
    return records
