"""One polite HTTP client for every INEC request: honest User-Agent, ≤ 2 requests a second, retries with backoff."""

from __future__ import annotations

import http.client
import time
import urllib.error
import urllib.parse
import urllib.request

from .paths import USER_AGENT

MIN_INTERVAL_S = 0.5
_last_request = 0.0


class InecUnavailable(Exception):
    """INEC (or IReV) answered with something other than what it serves when it is up, such as an error page sent as a
    normal page. Like a timeout or a 5xx after every retry, it means: try again later (`ballot-pipeline` exits 75)."""

    site = "INEC"


class OutsideUnavailable(InecUnavailable):
    """A site other than INEC that a rebuild needs did not answer: the National Library or the Internet Archive."""

    def __init__(self, site: str, why: str) -> None:
        super().__init__(why)
        self.site = site


def on_inec(url: str) -> bool:
    """Whether INEC serves this address: inecnigeria.org or one of its subdomains, such as the polling-unit locator."""
    host = urllib.parse.urlsplit(url).hostname or ""
    return host == "inecnigeria.org" or host.endswith(".inecnigeria.org")


def no_answer(e: BaseException) -> bool:
    """Whether an error from `get` means the site did not answer: a timeout, a dropped connection, a 5xx after every retry,
    or an error page sent as a normal one. A 404 is an answer: the document is gone."""
    if isinstance(e, urllib.error.HTTPError):
        return e.code >= 500
    return isinstance(e, (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException, InecUnavailable))


def reason(e: BaseException) -> str:
    """The error in a few words, for a message: "timed out", "HTTP 503"."""
    if isinstance(e, urllib.error.HTTPError):
        return f"HTTP {e.code}"
    return str(getattr(e, "reason", None) or e) or type(e).__name__


def get(url: str, retries: int = 5, timeout: int = 120) -> bytes:
    global _last_request
    # Percent-encode any non-ASCII characters (e.g. a typographic apostrophe in a news URL) without touching the rest.
    url = urllib.parse.quote(url, safe=":/?#[]@!$&'()*+,;=%~")
    for attempt in range(retries):
        wait = MIN_INTERVAL_S - (time.monotonic() - _last_request)
        if wait > 0:
            time.sleep(wait)
        _last_request = time.monotonic()
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as e:
            if e.code < 500 or attempt == retries - 1:
                raise
        except OSError:
            if attempt == retries - 1:
                raise
        time.sleep(2 ** (attempt + 1))
    raise AssertionError("unreachable")
