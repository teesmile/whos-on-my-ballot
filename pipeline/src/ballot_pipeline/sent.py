"""Photos people send us (owner, 25 Dec 2026): from the photo page, by email, or in a zip from someone helping.

`ballot-pipeline sent FOLDER` (a folder or a zip) reads every picture named after a candidate's ID, finds the face, proposes the
same square crop as every other photo and writes numbered contact sheets to FOLDER/_review/, with INEC's printed name, party,
race, gender and age under each face, and a list of what needs a second look. It adds nothing.
`ballot-pipeline sent FOLDER --add all --except 4,17 --approved 2026-12-26`, once the owner has approved the faces, keeps a
square of each one in data/overrides/photos-kept/, lists it in photos.yaml and builds the new files.

FOLDER/sources.csv (file_name,page,date) gives the page that names the person. A crop can be corrected by hand in
FOLDER/_review/crops.json, with "by_hand": true, and the sheets made again.

Nothing here says whose face it is. That comes from the page, from the picture's own words (a flyer), or from the sender, and a
person looks at every face before it is added.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import shutil
import zipfile
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image, ImageCms, ImageDraw, ImageFont, ImageOps

from .faces import find_faces, square_around
from .paths import GENERATED_DIR
from .photos import KEPT, KEPT_DIR, PHOTOS_JSON, PHOTOS_YAML, RACES_DIR, load, update_photos

PICTURES = (".jpg", ".jpeg", ".png", ".webp", ".avif", ".bmp", ".gif", ".tif", ".tiff")
KEEP = 480  # pixels: the square kept for a photo. The site draws 320 at most.
SMALL, TOO_SMALL = 200, 120  # the crop's own pixels: below the first it looks soft on the page, below the second it isn't used
LARGEST = 40_000_000  # bytes in one file of a zip
SITE = "https://whosonmyballot.ng"
SENT = "Photo sent to this site"
OFFICE = {"president": "President", "governor": "Governor", "senate": "Senate", "house": "House of Reps", "state_assembly": "State Assembly"}
ACCOUNTS = {"x.com": "X", "twitter.com": "X", "facebook.com": "Facebook", "instagram.com": "Instagram", "tiktok.com": "TikTok",
            "threads.net": "Threads", "threads.com": "Threads", "linkedin.com": "LinkedIn", "youtube.com": "YouTube"}

# The first part of an address on those sites that is a kind of page, not somebody's name.
NOT_A_NAME = {"p", "reel", "reels", "watch", "share", "photo", "photo.php", "photos", "groups", "permalink.php", "story.php", "profile.php",
              "in", "i", "company", "posts", "events", "pages", "media", "stories", "explore", "hashtag", "search", "shorts", "channel"}
# News sites this site hasn't used before, by the names they go by.
PAPERS = {"punchng.com": "Punch", "vanguardngr.com": "Vanguard", "channelstv.com": "Channels Television", "saharareporters.com": "Sahara Reporters",
          "thecable.ng": "TheCable", "thenationonlineng.net": "The Nation", "sunnewsonline.com": "The Sun", "independent.ng": "Independent",
          "legit.ng": "Legit", "pmnewsnigeria.com": "PM News", "tvcnews.tv": "TVC News", "solacebase.com": "SolaceBase",
          "dailynigerian.com": "Daily Nigerian", "peoplesgazette.com": "Peoples Gazette", "gazettengr.com": "Peoples Gazette"}
AGENCY_SITES = ("gettyimages", "shutterstock", "alamy", "istockphoto", "depositphotos", "dreamstime", "123rf", "stock.adobe", "reuters",
                "apimages", "apnews", "afp.com", "afpforum", "epaimages", "bloomberg", "nannews.ng", "xinhua")


def _host(url: str) -> str:
    return re.sub(r"^(www|m|web|mobile)\.", "", urlsplit(url).netloc.lower())


def candidates() -> dict[str, dict]:
    """Every named candidate: what INEC printed, for the sheet."""
    out = {}
    for f in sorted(RACES_DIR.glob("*.json")):
        for r in json.loads(f.read_text()):
            for c in r["candidates"]:
                if c["candidate"].get("name"):
                    where = "" if r["office"] in ("president", "governor") else r["name"]
                    out[c["id"]] = {"name": c["candidate"]["name"], "party": c["party"], "office": OFFICE[r["office"]], "where": where,
                                    "state": r.get("state") or "", "gender": c["candidate"].get("gender") or "?",
                                    "age": c["candidate"].get("age") or "age not printed"}
    return out


def source_of(page: str | None, listed: list[dict]) -> str:
    """The credit's words for a page: the ones already used for that site, an account's name, or the site's address."""
    if not page:
        return SENT
    host = _host(page)
    if host in ACCOUNTS:  # never the words used for another account on the same site
        first = urlsplit(page).path.strip("/").split("/")[0].lstrip("@")
        return f"{ACCOUNTS[host]} account @{first}" if re.fullmatch(r"[A-Za-z0-9_.]{2,50}", first) and first.lower() not in NOT_A_NAME else f"{ACCOUNTS[host]} post"
    used = Counter(p["source"] for p in listed if _host(p["file_page"]) == host and not p["file_url"].startswith((KEPT, "owner-supplied:")))
    if used:
        return used.most_common(1)[0][0]
    return f"{PAPERS[host]} ({host})" if host in PAPERS else host


def opened(path: Path) -> Image.Image:
    """The picture as people see it: turned the way the phone held it, in plain sRGB, a cut-out on white."""
    with Image.open(path) as im:
        profile = im.info.get("icc_profile")
        im = ImageOps.exif_transpose(im)
        if im.mode in ("RGBA", "LA", "PA") or "transparency" in im.info:
            im = im.convert("RGBA")
            im = Image.alpha_composite(Image.new("RGBA", im.size, "white"), im)
        elif profile and im.mode in ("RGB", "CMYK", "L"):
            try:
                im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(profile)), ImageCms.createProfile("sRGB"), outputMode="RGB")
            except ImageCms.PyCMSError:
                pass  # a broken profile: the plain pixels are close enough
        return im.convert("RGB")


def cropped(im: Image.Image, crop: list[int]) -> Image.Image:
    """The square, padded with the colour of the picture's top-left corner where it reaches past an edge, as in photos.py."""
    x, y, side = crop
    out = Image.new("RGB", (side, side), im.getpixel((0, 0)))
    out.paste(im, (-x, -y))
    return out


def _print(im: Image.Image) -> int:
    """A 64-bit print of a picture that survives resizing and saving again, to notice one picture used for two people."""
    small = list(im.convert("L").resize((9, 8), Image.LANCZOS).tobytes())
    return sum((small[r * 9 + c] > small[r * 9 + c + 1]) << (r * 8 + c) for r in range(8) for c in range(8))


def folder_of(where: Path) -> Path:
    """The folder itself, or a zip unpacked beside it: pictures and sources.csv only, by their bare names."""
    if where.is_dir():
        return where
    out = where.with_suffix("")
    out.mkdir(exist_ok=True)
    with zipfile.ZipFile(where) as z:
        for i in z.infolist():
            name = Path(i.filename.replace("\\", "/")).name
            if i.is_dir() or name.startswith((".", "_")) or not (name.lower().endswith(PICTURES) or name == "sources.csv"):
                continue
            if i.file_size > LARGEST:
                raise ValueError(f"{name} in the zip is {i.file_size:,} bytes, more than a photo should be")
            with z.open(i) as src, open(out / name, "wb") as dst:
                shutil.copyfileobj(src, dst)
    return out


def pages_in(folder: Path) -> dict[str, dict]:
    f = folder / "sources.csv"
    if not f.exists():
        return {}
    with open(f, newline="", encoding="utf-8-sig") as h:
        return {Path((r.get("file_name") or "").strip()).stem: {"page": (r.get("page") or "").strip(), "date": (r.get("date") or "").strip()}
                for r in csv.DictReader(h)}


def review(folder: Path, log=print) -> dict[str, dict]:
    """Crops, notes and contact sheets for every picture in the folder. Returns what crops.json holds."""
    out = folder / "_review"
    out.mkdir(exist_ok=True)
    before = json.loads((out / "crops.json").read_text()) if (out / "crops.json").exists() else {}
    people, listed, pages = candidates(), load()["people"], pages_in(folder)
    shown = json.loads(PHOTOS_JSON.read_text())["people"]
    seen = {}
    for cid, p in shown.items():
        with Image.open(GENERATED_DIR / p["page"]) as im:
            seen[cid] = _print(im)
    done: dict[str, dict] = {}
    faces: dict[str, Image.Image] = {}
    files = sorted(f for f in folder.iterdir() if f.is_file() and f.suffix.lower() in PICTURES)
    for f in files:
        cid = f.stem
        page = pages.get(cid, {}).get("page", "")
        item = {"file": f.name, "page": page, "source": source_of(page, listed), "stop": [], "look": []}
        done[cid] = item
        if cid not in people:
            item["stop"].append("no candidate has this ID in INEC's lists")
            continue
        try:
            im = opened(f)
        except (OSError, ValueError, Image.DecompressionBombError) as e:
            item["stop"].append(f"can't be opened as a picture ({type(e).__name__})")
            continue
        found = find_faces(im)
        old = before.get(cid, {})
        if old.get("by_hand"):
            item |= {"crop": old["crop"], "by_hand": True}
        elif found:
            item["crop"] = list(square_around(found[0], im.size))
        else:
            item["stop"].append("no face found")
            continue
        item["faces"] = len(found)
        side = item["crop"][2]
        if side < TOO_SMALL:
            item["stop"].append(f"the face is too small ({side} pixels across the crop)")
        elif side < SMALL:
            item["look"].append(f"small: {side} pixels across the crop")
        if len(found) > 1:
            item["look"].append(f"{len(found)} faces in the picture")
        if cid in shown:
            item["look"].append("already has a photo: this one would replace it")
        if page and any(a in _host(page) for a in AGENCY_SITES):
            item["stop"].append("the page belongs to a picture agency")
        if page and _host(page).endswith("wikimedia.org"):
            item["stop"].append("Wikimedia Commons needs its author and licence in the credit: add it by hand")
        if not page:
            item["look"].append("no page that names them")
        faces[cid] = cropped(im, item["crop"])
        mark = _print(faces[cid])
        twin = next((o for o, h in seen.items() if o != cid and (h ^ mark).bit_count() <= 4), None)
        if twin:
            item["look"].append(f"looks like the same picture as {twin}")
        seen[cid] = mark
    for n, cid in enumerate(sorted(done), 1):
        done[cid]["number"] = n
    (out / "crops.json").write_text(json.dumps(done, indent=1, ensure_ascii=False) + "\n")
    for old_sheet in out.glob("sheet-*.jpg"):
        old_sheet.unlink()
    good = [cid for cid in sorted(faces) if not done[cid]["stop"]]
    sheets(good, faces, done, people, out)
    for cid in sorted(done, key=lambda c: done[c]["number"]):
        i = done[cid]
        if i["stop"] or i["look"]:
            log(f"{i['number']:>4}  {'LEFT OUT' if i['stop'] else 'look'}  {i['file']}: {'; '.join(i['stop'] + i['look'])}")
    log(f"{len(files)} pictures: {len(good)} can go up, {len(files) - len(good)} left out. Sheets: {out}")
    return done


ACROSS, DOWN, CELL, GAP, LINE = 4, 4, 300, 24, 27


def sheets(good: list[str], faces: dict[str, Image.Image], done: dict[str, dict], people: dict[str, dict], out: Path) -> None:
    """Contact sheets of 16 faces, each cropped as it would be on the site, with its number and INEC's words under it."""
    big, small = ImageFont.load_default(23), ImageFont.load_default(19)

    def wrapped(d: ImageDraw.ImageDraw, text: str, font, most: int) -> list[str]:
        lines = [""]
        for word in text.split():
            longer = f"{lines[-1]} {word}".strip()
            if not lines[-1] or d.textlength(longer, font=font) <= CELL:
                lines[-1] = longer
            else:
                lines.append(word)
        return lines if len(lines) <= most else [*lines[:most - 1], f"{lines[most - 1]} ..."]

    height = CELL + 12 + 6 * LINE + GAP  # the name on up to two lines, the race on up to three, then the source
    for s in range(0, len(good), ACROSS * DOWN):
        part = good[s:s + ACROSS * DOWN]
        sheet = Image.new("RGB", (GAP + ACROSS * (CELL + GAP), GAP + -(-len(part) // ACROSS) * height), "white")
        d = ImageDraw.Draw(sheet)
        for i, cid in enumerate(part):
            x, y = GAP + (i % ACROSS) * (CELL + GAP), GAP + (i // ACROSS) * height
            sheet.paste(faces[cid].resize((CELL, CELL), Image.LANCZOS), (x, y))
            p, item = people[cid], done[cid]
            place = ", ".join(v for v in (p["where"], p["state"]) if v)
            lines = [(t, big, "black") for t in wrapped(d, f"{item['number']}. {p['name']}", big, 2)]
            lines += [(t, small, "#333") for t in wrapped(d, f"{p['party']}, {p['office']}, {place}", small, 2)]
            lines += [(f"{p['gender']}, {p['age']}", small, "#333")]
            lines += [(t, small, "#666") for t in wrapped(d, item["source"], small, 1)]
            for k, (text, font, colour) in enumerate(lines):
                d.text((x, y + CELL + 10 + k * LINE), text, font=font, fill=colour)
        sheet.save(out / f"sheet-{s // (ACROSS * DOWN) + 1}.jpg", quality=88)


def entry_text(p: dict) -> str:
    """One photos.yaml entry, written the way the others are."""
    def quoted(v: str) -> str:
        return '"' + v.replace("\\", "\\\\").replace('"', '\\"') + '"'

    lines = [f"  - candidate_id: {p['candidate_id']}", f"    source: {quoted(p['source'])}", f"    file_page: {quoted(p['file_page'])}",
             f"    file_url: {p['file_url']}", f"    sha256: {p['sha256']}", f"    retrieved: '{p['retrieved']}'",
             f"    crop: [{', '.join(map(str, p['crop']))}]", f"    owner_approved: '{p['owner_approved']}'  # {p['note']}"]
    return "\n".join(lines) + "\n"


def without(text: str, cid: str) -> str:
    """photos.yaml's text with one candidate's entry taken out; every other line, comments included, stays as it is."""
    return re.sub(rf"^  - candidate_id: {re.escape(cid)}\n(?:    .*\n)*", "", text, flags=re.M)


def add(folder: Path, which: str, leave: str, approved: str, log=print) -> set[str]:
    """Keeps, lists and builds the approved photos. `which` is "all" or numbers or IDs; `leave` takes some back out."""
    date.fromisoformat(approved)
    done = json.loads((folder / "_review" / "crops.json").read_text())
    by_number = {str(i["number"]): cid for cid, i in done.items()}

    def ids(words: str) -> set[str]:
        out = set()
        for w in filter(None, re.split(r"[\s,]+", words or "")):
            a, dash, b = w.partition("-")
            if a.isdigit() and dash and b.isdigit():
                out |= {by_number[str(n)] for n in range(int(a), int(b) + 1)}
            else:
                out.add(by_number.get(w, w))
        return out

    usable = {cid for cid, i in done.items() if not i["stop"]}
    chosen = (usable if which == "all" else ids(which)) - ids(leave)
    if chosen - usable:
        raise ValueError(f"can't be added: {sorted(chosen - usable)}")
    listed, pages = load()["people"], pages_in(folder)
    text = PHOTOS_YAML.read_text()
    KEPT_DIR.mkdir(parents=True, exist_ok=True)
    for cid in sorted(chosen):
        i = done[cid]
        square = cropped(opened(folder / i["file"]), i["crop"])
        if square.width > KEEP:
            square = square.resize((KEEP, KEEP), Image.LANCZOS)
        kept = KEPT_DIR / f"{cid}.webp"
        square.save(kept, "WEBP", quality=86, method=6)
        got = pages.get(cid, {}).get("date", "")
        text = without(text, cid) + entry_text({
            "candidate_id": cid, "source": source_of(i["page"], listed), "file_page": i["page"] or f"{SITE}/c/{cid}/",
            "file_url": f"{KEPT}{kept.name}", "sha256": hashlib.sha256(kept.read_bytes()).hexdigest(),
            "retrieved": got if re.fullmatch(r"20\d\d-\d\d-\d\d", got) else approved, "crop": [0, 0, square.width, square.width],
            "owner_approved": approved, "note": f"sent in, {Path(i['file']).name}" if Path(i["file"]).stem != cid else "sent in"})
    PHOTOS_YAML.write_text(text)
    return update_photos(log)
