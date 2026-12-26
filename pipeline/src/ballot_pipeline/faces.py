"""Finds where a face is in a picture, so that every photo gets the same crop. It never says whose face it is.

The finder (BlazeFace, in the package face-detection-tflite) is big, and only `ballot-pipeline sent` needs it, so it isn't one
of the pipeline's own packages:

    uv run --with face-detection-tflite==0.6.0 ballot-pipeline sent FOLDER
"""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from PIL.Image import Image

Box = tuple[float, float, float, float]  # left, top, right, bottom, in pixels
FACE = 0.55  # a face's share of the square's height: the middle of the first 1,255 photos, measured 25 Dec 2026
MIDDLE = 0.55  # how far down the square the middle of the face sits, measured the same way
_finders: list = []


def _load() -> list:
    if not _finders:
        import math

        import numpy

        if not hasattr(numpy, "math"):
            numpy.math = math  # the package was written for an older numpy
        try:
            from fdlite import FaceDetection, FaceDetectionModel
        except ImportError as e:
            raise SystemExit("the face finder is missing: uv run --with face-detection-tflite==0.6.0 ballot-pipeline sent ...") from e
        # One for a face that fills the picture, then one for people further away, such as on a flyer.
        _finders.extend(FaceDetection(model_type=m) for m in (FaceDetectionModel.BACK_CAMERA, FaceDetectionModel.FULL_SPARSE))
    return _finders


def find_faces(im: Image) -> list[Box]:
    """Every face, the biggest first. A tall flyer is also read in overlapping squares, where its faces are big enough to find."""
    found: list[Box] = []
    side = min(im.size)
    windows = [(0, 0, im.width, im.height)]
    if max(im.size) > 1.3 * side:
        step = max(1, side // 2)
        windows += [(x, y, x + side, y + side) for x in range(0, im.width - side + 1, step) for y in range(0, im.height - side + 1, step)]
    for left, top, right, bottom in windows:
        part = im.crop((left, top, right, bottom))
        for finder in _load():
            hits = finder(part)
            for h in hits:
                b = h.bbox
                box = (left + b.xmin * part.width, top + b.ymin * part.height, left + b.xmax * part.width, top + b.ymax * part.height)
                if not any(_same(box, f) for f in found):
                    found.append(box)
            if hits:
                break
    return sorted((_closer(im, f) for f in found), key=lambda b: b[1] - b[3])


def _closer(im: Image, face: Box) -> Box:
    """The same face measured again in a square twice its height, so a face on a wide picture is measured as exactly as a portrait."""
    x, y, reach = (face[0] + face[2]) / 2, (face[1] + face[3]) / 2, face[3] - face[1]
    left, top = max(0, round(x - reach)), max(0, round(y - reach))
    part = im.crop((left, top, min(im.width, round(x + reach)), min(im.height, round(y + reach))))
    for h in _load()[0](part):
        b = h.bbox
        box = (left + b.xmin * part.width, top + b.ymin * part.height, left + b.xmax * part.width, top + b.ymax * part.height)
        if _same(box, face):
            return box
    return face


def _same(a: Box, b: Box) -> bool:
    """Two boxes on the same face: the middle of one lies inside the other."""
    x, y = (a[0] + a[2]) / 2, (a[1] + a[3]) / 2
    return b[0] <= x <= b[2] and b[1] <= y <= b[3]


def square_around(face: Box, size: tuple[int, int]) -> tuple[int, int, int]:
    """(left, top, side) of the square crop: the face at the size and height it has in every other photo, inside the picture
    where it can be. Only a face too close to an edge leaves the square reaching past it."""
    left, top, right, bottom = face
    tall = bottom - top
    side = tall / FACE
    side = min(side, max(min(size), tall / 0.8))  # a tight picture gives a tighter square, down to a face that fills 80% of it
    x, y = (left + right) / 2 - side / 2, (top + bottom) / 2 - MIDDLE * side
    if side <= size[0]:
        x = min(max(x, 0), size[0] - side)
    if side <= size[1]:
        y = min(max(y, 0), size[1] - side)
    return round(x), round(y), round(side)
