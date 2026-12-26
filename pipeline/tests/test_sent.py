"""Photos people send us (owner, 25 Dec 2026): what is looked at, what is kept, and that nothing else on the site moves."""

import hashlib
import json
import shutil
import zipfile

import pytest
import yaml
from PIL import Image

from ballot_pipeline import faces, logos, photos, sent
from ballot_pipeline.paths import DATA_DIR

GOVERNOR = "feb-2027-governor-abia-sdp"  # in the first five: its photo joins the image the ballot page loads first
ASSEMBLY = "feb-2027-sha-abia-ikwuano-sdp"


@pytest.fixture
def site(tmp_path, monkeypatch):
    """A copy of the data the photo steps read and write, so a test never touches the real files."""
    generated, overrides = tmp_path / "generated", tmp_path / "overrides"
    for part in ("races", "logos", "photos"):
        shutil.copytree(DATA_DIR / "generated" / part, generated / part)
    for f in ("photos.json", "logos.json", "sprite.json"):
        shutil.copy(DATA_DIR / "generated" / f, generated / f)
    overrides.mkdir()
    shutil.copy(DATA_DIR / "overrides" / "photos.yaml", overrides)
    if (DATA_DIR / "overrides" / "photos-kept").exists():
        shutil.copytree(DATA_DIR / "overrides" / "photos-kept", overrides / "photos-kept")
    places = {"GENERATED_DIR": generated, "RACES_DIR": generated / "races", "PHOTO_DIR": generated / "photos", "PHOTOS_JSON": generated / "photos.json",
              "PHOTOS_YAML": overrides / "photos.yaml", "KEPT_DIR": overrides / "photos-kept", "LOGO_DIR": generated / "logos",
              "MANIFEST": generated / "logos.json", "SPRITE": generated / "sprite.json"}
    for module in (photos, logos, sent):
        for name, place in places.items():
            if hasattr(module, name):
                monkeypatch.setattr(module, name, place)
    # Two people of the lists with no photo, whatever has been added since this was written.
    text = (overrides / "photos.yaml").read_text()
    for cid in (GOVERNOR, ASSEMBLY):
        text = sent.without(text, cid)
        (overrides / "photos-kept" / f"{cid}.webp").unlink(missing_ok=True)
    (overrides / "photos.yaml").write_text(text)
    photos.update_photos(log=lambda *_: None)
    return tmp_path


def _files(root):
    return {str(f.relative_to(root)): hashlib.sha256(f.read_bytes()).hexdigest() for f in sorted(root.rglob("*")) if f.is_file()}


def _problems():
    groups = photos.race_groups_from_disk()
    offices = {c["id"]: r["office"] for f in photos.RACES_DIR.glob("*.json") for r in json.loads(f.read_text())
               for c in r["candidates"] if c["candidate"].get("name")}
    return photos.check_photos(offices, groups) + logos.check_logos({p for g in groups.values() for _, _, p in g})


def _inbox(tmp_path):
    box = tmp_path / "inbox"
    box.mkdir()
    Image.effect_noise((900, 1200), 90).convert("RGB").save(box / f"{GOVERNOR}.jpg")
    Image.linear_gradient("L").resize((700, 700)).convert("RGB").save(box / f"{ASSEMBLY}.png")
    Image.radial_gradient("L").resize((700, 700)).convert("RGB").save(box / "feb-2027-governor-nowhere-xyz.jpg")
    (box / "sources.csv").write_text(f"file_name,page,date\n{GOVERNOR}.jpg,https://punchng.com/a-story/,2026-12-24\n")
    return box


def test_an_approved_photo_goes_up_and_nothing_else_moves(site, tmp_path, monkeypatch):
    monkeypatch.setattr(sent, "find_faces", lambda im: [(300, 300, 500, 540)])
    box, before = _inbox(tmp_path), _files(site)
    done = sent.review(box, log=lambda *_: None)
    assert _files(site).items() >= before.items(), "looking at photos changes nothing on the site"
    assert done["feb-2027-governor-nowhere-xyz"]["stop"] == ["no candidate has this ID in INEC's lists"]
    assert done[ASSEMBLY]["look"] == ["no page that names them"]
    assert (box / "_review" / "sheet-1.jpg").exists()

    with pytest.raises(ValueError, match="can't be added"):
        sent.add(box, "all,feb-2027-governor-nowhere-xyz", "", "2026-12-26", log=lambda *_: None)
    assert sent.add(box, "all", "", "2026-12-26", log=lambda *_: None) == {GOVERNOR, ASSEMBLY}
    people = json.loads(photos.PHOTOS_JSON.read_text())["people"]
    assert (people[GOVERNOR]["source"], people[GOVERNOR]["file_page"], people[GOVERNOR]["retrieved"]) == ("Punch (punchng.com)", "https://punchng.com/a-story/", "2026-12-24")
    assert (people[ASSEMBLY]["source"], people[ASSEMBLY]["file_page"]) == ("Photo sent to this site", f"https://whosonmyballot.ng/c/{ASSEMBLY}/")
    assert "card" in people[ASSEMBLY] and "card" not in people[GOVERNOR]
    sheet = json.loads(logos.SPRITE.read_text())["sheets"]["feb-2027-governor-abia"]
    assert GOVERNOR in sheet["photos"] and list(sheet["photos"]) == sorted(sheet["photos"])
    assert _problems() == []
    after = _files(site)
    lists = {"generated/photos.json", "generated/sprite.json", "overrides/photos.yaml"}
    moved = {f for f in before if f not in lists and after.get(f) != before[f]}
    assert all(f.startswith("generated/logos/sheet-") for f in moved) and len(moved) <= 1, "only Abia's own image is replaced"

    # taken off again: everything is as it was, except Abia's image, which was drawn again
    text = sent.without(sent.without(photos.PHOTOS_YAML.read_text(), GOVERNOR), ASSEMBLY)
    photos.PHOTOS_YAML.write_text(text)
    for cid in (GOVERNOR, ASSEMBLY):
        (photos.KEPT_DIR / f"{cid}.webp").unlink()
    assert photos.update_photos(log=lambda *_: None) == {GOVERNOR, ASSEMBLY}
    assert _problems() == []
    back = _files(site)
    assert {f for f in before if back.get(f) != before[f]} <= {"generated/sprite.json", *moved}


def test_a_better_photo_replaces_the_one_before(site, tmp_path, monkeypatch):
    monkeypatch.setattr(sent, "find_faces", lambda im: [(200, 200, 400, 440)])
    box = _inbox(tmp_path)
    sent.review(box, log=lambda *_: None)
    sent.add(box, ASSEMBLY, "", "2026-12-26", log=lambda *_: None)
    first = json.loads(photos.PHOTOS_JSON.read_text())["people"][ASSEMBLY]
    Image.radial_gradient("L").resize((800, 800)).convert("RGB").save(box / f"{ASSEMBLY}.png")
    done = sent.review(box, log=lambda *_: None)
    assert "already has a photo: this one would replace it" in done[ASSEMBLY]["look"]
    sent.add(box, ASSEMBLY, "", "2026-12-27", log=lambda *_: None)
    second = json.loads(photos.PHOTOS_JSON.read_text())["people"][ASSEMBLY]
    assert first["page_sha256"] != second["page_sha256"] and second["approved"] == "2026-12-27"
    assert photos.PHOTOS_YAML.read_text().count(f"candidate_id: {ASSEMBLY}\n") == 1
    assert _problems() == []


def test_a_sent_photo_needs_the_owner_and_a_plain_file_name(tmp_path, monkeypatch):
    entry = {"candidate_id": GOVERNOR, "source": "Photo sent to this site", "file_page": f"https://whosonmyballot.ng/c/{GOVERNOR}/",
             "file_url": f"kept:{GOVERNOR}.webp", "sha256": "0" * 64, "retrieved": "2026-12-26", "crop": [0, 0, 480, 480]}
    assert photos.approval_date(entry) is None
    assert photos.approval_date({**entry, "owner_approved": "2026-12-26"}) == "2026-12-26"
    f = tmp_path / "photos.yaml"
    monkeypatch.setattr(photos, "PHOTOS_YAML", f)
    for bad in ({**entry, "news_checked": "2026-12-26"}, {**entry, "official_checked": "2026-12-26"}, {**entry, "file_url": "kept:../../secrets.webp"}):
        f.write_text(yaml.safe_dump({"people": [bad]}))
        with pytest.raises(ValueError):
            photos.load()


def test_the_credit_never_borrows_another_accounts_name():
    listed = [{"source": "Candidate's own X account (@somebody)", "file_page": "https://x.com/somebody/status/1", "file_url": "https://pbs.twimg.com/a.jpg"},
              {"source": "Daily Trust (dailytrust.com)", "file_page": "https://dailytrust.com/a", "file_url": "https://dailytrust.com/a.jpg"}]
    assert sent.source_of("https://x.com/AnotherPerson/status/2", listed) == "X account @AnotherPerson"
    assert sent.source_of("https://www.facebook.com/photo.php?fbid=1", listed) == "Facebook post"
    assert sent.source_of("https://www.dailytrust.com/b", listed) == "Daily Trust (dailytrust.com)"
    assert sent.source_of("https://punchng.com/c", listed) == "Punch (punchng.com)"
    assert sent.source_of("https://campaign.example.ng/", listed) == "campaign.example.ng"
    assert sent.source_of("", listed) == "Photo sent to this site"


def test_an_entry_reads_back_as_written_and_leaves_the_rest_of_the_list_alone():
    before = photos.PHOTOS_YAML.read_text()
    p = {"candidate_id": "feb-2027-sha-x-y-z", "source": 'The "Sun" paper', "file_page": "https://a.ng/?q=1#x: y", "file_url": "kept:feb-2027-sha-x-y-z.webp",
         "sha256": "a" * 64, "retrieved": "2026-12-26", "crop": [0, 0, 480, 480], "owner_approved": "2026-12-26", "note": "sent in"}
    text = before + sent.entry_text(p)
    assert yaml.safe_load(text)["people"][-1] == {k: v for k, v in p.items() if k != "note"}
    assert sent.without(text, p["candidate_id"]) == before


def test_every_crop_puts_the_face_at_the_same_size_and_height():
    for size, face in (((1000, 1500), (400, 500, 600, 750)), ((4000, 3000), (1800, 900, 2200, 1400)), ((640, 640), (250, 200, 390, 370))):
        x, y, side = faces.square_around(face, size)
        assert abs((face[3] - face[1]) / side - faces.FACE) < 0.01
        assert abs(((face[1] + face[3]) / 2 - y) / side - faces.MIDDLE) < 0.01
        assert 0 <= x and 0 <= y and x + side <= size[0] and y + side <= size[1]
    x, y, side = faces.square_around((100, 5, 300, 255), (400, 400))  # a tight picture: the whole width, not past the edges
    assert (x, y, side) == (0, 0, 400)
    assert faces.square_around((10, 20, 180, 230), (190, 250))[2] == round(210 / 0.8)  # nothing but a face: a margin is added


def test_a_zip_gives_pictures_and_sources_by_their_bare_names_only(tmp_path):
    z = tmp_path / "photos-ready-1.zip"
    with zipfile.ZipFile(z, "w") as f:
        for name in ("a/b/one.jpg", "../../two.png", "sources.csv", "run.sh", "__MACOSX/._one.jpg", ".hidden.jpg"):
            f.writestr(name, b"x")
    out = sent.folder_of(z)
    assert out == tmp_path / "photos-ready-1"
    assert sorted(p.name for p in out.iterdir()) == ["one.jpg", "sources.csv", "two.png"]
    assert sorted(p.name for p in tmp_path.iterdir()) == ["photos-ready-1", "photos-ready-1.zip"]
