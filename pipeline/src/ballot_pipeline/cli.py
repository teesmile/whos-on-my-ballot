"""Command-line entry point: ``uv run ballot-pipeline <step>``."""

from __future__ import annotations

import argparse
import sys
import traceback

from .http import no_answer

# Exit status when INEC (or IReV, or another site a rebuild needs) did not answer: a timeout, a dropped connection, a 5xx
# after every retry, or an error page sent as a normal page. The GitHub Action tries again on its next run (sysexits.h
# EX_TEMPFAIL). Anything else exits 1 and waits for the owner: for example `fetch` stopping because INEC now lists more
# documents than sources.yaml expects.
INEC_DID_NOT_ANSWER = 75


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="ballot-pipeline")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("fetch", help="download every registered INEC source into raw/ and hash it")
    sub.add_parser("crawl-pu", help="crawl INEC's polling-unit locator (polite, resumable)")
    sub.add_parser("crawl-irev", help="cache IReV's 2023 State Assembly ward lists (polite, resumable; network)")
    sub.add_parser("build", help="extract, map, order and write data/generated/ (offline)")
    sub.add_parser("verify", help="build, then run every Phase 1 check; non-zero on any failure (offline)")
    sub.add_parser("check-quotes", help="re-fetch every background citation and confirm its quote is on the page (network)")
    sub.add_parser("logos", help="download each party's logo from INEC's /parties page and write the optimised files (network)")
    sub.add_parser("photos", help="download the candidate photos listed in data/overrides/photos.yaml and check their hashes (network)")
    sub.add_parser("assets", help="build the logo sprite and photo crops from stored originals (offline)")
    sub.add_parser("photos-update", help="build the sent-in photos that are new, take off the ones no longer listed, leave the rest as they are (offline)")
    t = sub.add_parser("sent", help="look at photos people sent us: crops, notes and contact sheets; with --add, put the approved ones on the site (offline)")
    t.add_argument("folder", help="a folder or a zip of pictures named after candidate IDs, with sources.csv if there is one")
    t.add_argument("--add", metavar="WHICH", help='"all", or sheet numbers or IDs, such as 1-12,15')
    t.add_argument("--except", dest="leave", default="", metavar="WHICH", help="numbers or IDs to leave out of --add")
    t.add_argument("--approved", metavar="DATE", help="the day the owner approved the faces, needed with --add")
    sub.add_parser("watch", help="re-read INEC's pages; exit 3 if anything the site uses changed, 75 if INEC did not answer")
    sub.add_parser("keep-ready", help="finish the crawls and copies a rebuild needs before INEC changes anything (polite, resumable; network)")
    d = sub.add_parser("inec-diff", help="compare a previous copy of data/generated/races with the current one; write the summary and decision (offline)")
    d.add_argument("--old", required=True, help="folder holding the previous jan-2027.json and feb-2027.json")
    d.add_argument("--out", default="inec-diff.json", help="where to write {publish, reasons, summary}")
    args = parser.parse_args(argv)
    try:
        return _run(args)
    except Exception as e:
        if not no_answer(e):
            raise
        return _did_not_answer(e)


def _did_not_answer(e: BaseException) -> int:
    traceback.print_exc()
    # The Action puts this line in the owner's message, so it names the site: on 19, 20 and 23 Dec 2026 the owner was told
    # INEC had not answered, when it was the National Library's site.
    print(f"{getattr(e, 'site', 'INEC')} did not answer ({e}): exit {INEC_DID_NOT_ANSWER}, try again later", file=sys.stderr)
    return INEC_DID_NOT_ANSWER


def _run(args: argparse.Namespace) -> int:
    if args.cmd == "fetch":
        from .fetch import fetch_all

        fetch_all()
    elif args.cmd == "crawl-pu":
        from .crawl_pu import crawl

        crawl()
    elif args.cmd == "crawl-irev":
        from .crawl_irev import crawl as crawl_irev

        crawl_irev()
    elif args.cmd == "build":
        from .build import build

        build()
    elif args.cmd == "verify":
        from .build import build
        from .verify import verify

        return verify(build())
    elif args.cmd == "check-quotes":
        import json

        import yaml

        from .background import FILE
        from .quotes import check

        raw = yaml.safe_load(FILE.read_text()) if FILE.exists() else {}
        pairs = []
        for p in raw.get("people") or []:
            cites = ([p["identity"]] if p.get("identity") else []) + [c for f in ("public_offices", "party_history")
                                                                     for e in p.get(f) or [] for c in e["citations"]]
            pairs += [(c["url"], c["quote"]) for c in cites]
        results = check(pairs)
        from datetime import UTC, datetime

        from .background import QUOTE_CHECK

        QUOTE_CHECK.write_text(json.dumps({"checked_at": datetime.now(UTC).isoformat(timespec="seconds"),
                                           "results": {f"{u}\n{q}": {"result": v} for (u, q), v in sorted(results.items())}},
                                          indent=1, ensure_ascii=False) + "\n")
        bad = {k: v for k, v in results.items() if v != "ok"}
        for (url, quote), v in bad.items():
            print(f"{v}: {url} :: {quote[:80]}")
        print(f"{len(results) - len(bad)} of {len(results)} quotes found on their pages")
        return 1 if bad else 0
    elif args.cmd == "logos":
        import json

        from .logos import fetch_and_build
        from .paths import GENERATED_DIR, RAW_DIR

        rec = next(s for s in json.loads((GENERATED_DIR / "sources.json").read_text()) if s["source_id"] == "inec-parties")
        fetch_and_build(RAW_DIR / rec["local_file"], rec)
        _assets()
    elif args.cmd == "photos":
        from .photos import fetch

        fetch()
    elif args.cmd == "assets":
        _assets()
    elif args.cmd == "photos-update":
        from .photos import update_photos

        update_photos()
    elif args.cmd == "sent":
        from pathlib import Path

        from .sent import add, folder_of, review

        folder = folder_of(Path(args.folder).expanduser())
        if not args.add:
            review(folder)
        elif not args.approved:
            raise SystemExit("--add needs --approved: the day the owner approved the faces")
        else:
            add(folder, args.add, args.leave, args.approved)
    elif args.cmd == "inec-diff":
        import json
        from pathlib import Path

        from .inec_diff import compare
        from .paths import GENERATED_DIR

        diff = compare(Path(args.old), GENERATED_DIR / "races")
        reasons = diff.reasons_to_wait()
        result = {"publish": not reasons, "reasons": reasons, "changed": diff.changed_candidates, "summary": diff.summary()}
        Path(args.out).write_text(json.dumps(result, indent=1) + "\n")
        print(diff.summary())
        print("decision: " + ("publish" if not reasons else "wait for the owner: " + "; ".join(reasons)))
    elif args.cmd == "watch":
        from .watch import watch

        return watch()
    elif args.cmd == "keep-ready":
        from .ready import keep_ready

        keep_ready()
    return 0


def _assets() -> None:
    """Offline: the files every page and the share picture use, rebuilt from the stored originals."""
    import json

    from .logos import LOGO_RAW_DIR, MANIFEST, build_logo_files, build_sprite
    from .photos import build_photos, cleanup_cells

    records = {}
    for acronym, m in json.loads(MANIFEST.read_text()).items():
        raw = m.get("raw") or next(p.name for p in LOGO_RAW_DIR.glob(f"{acronym}.*"))
        records[acronym] = {"raw": raw, **{k: m[k] for k in ("source_id", "source_url", "source_sha256", "retrieved_at")}}
    build_logo_files(records)
    cells = build_photos()
    build_sprite(cells)
    cleanup_cells(cells)


if __name__ == "__main__":
    sys.exit(main())
