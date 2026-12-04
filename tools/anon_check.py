#!/usr/bin/env python3
"""Anonymity gate for the RS-Emu page. Exit status 0 only when no FAIL finding remains.

Checks
  1. forbidden words (names, affiliations, hosts, user names, project names, paths, time zone) in every file,
     text and binary (binary files are scanned as Latin-1 bytes)
  2. Hangul characters
  3. IPv4 addresses
  4. time-zone-revealing timestamps (ISO-8601 with a numeric offset; named zones via the terms file)
  5. external URLs: any request-making reference (src/href/url()/@import/fetch/import) or external <a href> is a FAIL;
     XML namespace URIs are allowed; other URL text (e.g. in licence files) is listed as INFO
  6. media metadata: PNG text/time/EXIF chunks, JPEG APP1/APP13/COM, WebP EXIF/XMP, GIF comments/XMP,
     MP4/MOV udta/meta/ilst/XMP, non-zero creation/modification times, handler names, PDF Info/XMP, SVG editor metadata
  7. git history: author/committer identity, commit time-zone offsets, Co-Authored-By / Generated-with trailers,
     forbidden words in commit messages and in every blob reachable from any ref

Usage: python3 tools/anon_check.py [--root DIR] [--report PATH] [--no-history]
Writes the report to anon_report.txt (repository root, git-ignored) unless --report is given.
"""
import argparse
import json
import os
import re
import struct
import subprocess
import sys
import zlib

ANON_NAME = "Anonymous Authors"
ANON_EMAIL = "anonymous@example.invalid"

# Identity terms (names, affiliations, hosts, user names, project names, time zone) are NOT stored in this public
# repository. They are read from a plain-text terms file kept outside it: --terms PATH, $RSEMU_ANON_TERMS, or
# ../rs-emu-src/out/anon_terms.txt next to the site directory. Without that file the check FAILs.
# Generic rules (paths, Hangul, IPv4, time-zone offsets, URLs, metadata, git identity) live here.
GENERIC = [
    # written as concatenations so that this file does not match its own rules
    ("absolute path", "/" + "home/|/" + "root/|/" + "Users/|\\b[A-Z]:\\\\(?:\\\\)?(?:Users|Windows|Program|Documents|Desktop|My Drive|[A-Za-z0-9_. -]{2,}\\\\)", 0),
]
FORBIDDEN = list(GENERIC)
ALIASES = []
DROPS = []
TERMS_LOADED = None


def default_terms_path(root):
    return os.environ.get("RSEMU_ANON_TERMS") or os.path.join(os.path.dirname(root), "rs-emu-src", "out", "anon_terms.txt")


def load_terms(path):
    """Return (forbidden [(label, regex, flags)], aliases [(regex, repl)]) from a terms file."""
    forb, al = [], []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            if line.startswith("drop "):
                DROPS.append(line[5:].strip())
                continue
            if line.startswith("alias "):
                rx, _, rep = line[6:].partition("=>")
                al.append((rx.strip(), rep.strip()))
                continue
            kind, _, rest = line.partition(" ")
            label, _, rx = rest.partition("|")
            rx = rx.strip()
            forb.append((label.strip(), rx, 0 if kind == "term!" else re.I))
    return forb, al


def init_terms(root, path=None):
    global FORBIDDEN, ALIASES, TERMS_LOADED
    p = path or default_terms_path(root)
    if os.path.exists(p):
        forb, ALIASES = load_terms(p)
        FORBIDDEN = list(GENERIC) + forb
        TERMS_LOADED = p
    return TERMS_LOADED


HANGUL = re.compile("[\\u1100-\\u11ff\\u3130-\\u318f\\uac00-\\ud7af]")
IPV4 = re.compile(r"(?<![\d.])((?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3})(?![\d.])")
ISO_TZ = re.compile(r"\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s?[+-]\d{2}:?\d{2}\b")
URL = re.compile(r"(?:\b(?:https?|wss?|ftp):|(?<=[\"'(=]))//[A-Za-z0-9.-]+\.[A-Za-z]{2,}[^\s\"'<>)]*", re.I)
NS_OK = re.compile(r"^(?:https?:)?//(?:www\.)?w3\.org/(?:2000/svg|1999/xlink|1999/xhtml|XML/1998/namespace|1998/Math/MathML|2000/xmlns)", re.I)
REQUEST_CTX = re.compile(
    r"""(?:\b(?:src|href|poster|srcset|action|data|xlink:href)\s*=\s*["']?\s*$|url\(\s*["']?\s*$|@import\s+["']?\s*$|"""
    r"""\b(?:fetch|import|importScripts|XMLHttpRequest|open|Worker|EventSource|WebSocket|sendBeacon)\s*\(\s*["'`]?\s*$)""", re.I)
TEXT_EXT = {".html", ".htm", ".css", ".js", ".mjs", ".json", ".md", ".txt", ".csv", ".svg", ".xml", ".py", ".tex",
            ".yml", ".yaml", ".sh", ".gitignore", ".nojekyll", ".vtt", ".srt", ".webmanifest", ""}
SKIP_DIRS = {".git", "__pycache__"}
SKIP_FILES = {"anon_report.txt"}
SELF = set()
# URL text allowed (listed as INFO) only inside these files (licences, vendor readmes, vendored library sources).
URL_INFO_OK = re.compile(r"^(assets/vendor/.*|assets/fonts/LICENSE[^/]*|.*LICENSE[^/]*|.*README[^/]*\.md)$")


class Report:
    def __init__(self):
        self.fail, self.warn, self.info = [], [], []

    def add(self, level, where, what):
        getattr(self, level).append(f"{where}: {what}")


def line_of(text, pos):
    return text.count("\n", 0, pos) + 1


def scan_text(rel, text, rep, is_text):
    tag = rel
    for label, rx, fl in FORBIDDEN:
        for m in re.finditer(rx, text, fl):
            ctx = text[max(0, m.start() - 30): m.end() + 30].replace("\n", " ")
            rep.add("fail", f"{tag}:{line_of(text, m.start()) if is_text else 'bin'}", f"{label} '{m.group(0)}' … {ctx!r}")
    for m in HANGUL.finditer(text):
        rep.add("fail", f"{tag}:{line_of(text, m.start())}", "Hangul character")
        break
    if is_text:
        for m in IPV4.finditer(text):
            ip = m.group(1)
            before = text[max(0, m.start() - 12): m.start()]
            # version strings such as "v1.2.3.4" or numeric sequences in minified code are not addresses
            if re.search(r"[vV]$|version", before) or rel.startswith("assets/vendor/"):
                rep.add("info", f"{tag}:{line_of(text, m.start())}", f"IPv4-like number {ip} (version/vendor context)")
            else:
                rep.add("fail", f"{tag}:{line_of(text, m.start())}", f"IPv4 address {ip}")
        for m in ISO_TZ.finditer(text):
            rep.add("fail", f"{tag}:{line_of(text, m.start())}", f"timestamp with time zone '{m.group(0)}'")
        scan_urls(rel, text, rep)


def scan_urls(rel, text, rep):
    for m in URL.finditer(text):
        u = m.group(0)
        if NS_OK.match(u):
            continue
        before = text[max(0, m.start() - 40): m.start()]
        where = f"{rel}:{line_of(text, m.start())}"
        if REQUEST_CTX.search(before):
            if rel.startswith("assets/vendor/") and re.search(r"\.js$", rel):
                rep.add("warn", where, f"vendored code references external URL {u} (check it is never requested)")
            else:
                rep.add("fail", where, f"external request/link {u}")
        elif URL_INFO_OK.match(rel):
            rep.add("info", where, f"URL text {u}")
        elif rel.endswith((".html", ".htm", ".md", ".json", ".js", ".css", ".svg")):
            rep.add("fail", where, f"external URL in page content {u}")
        else:
            rep.add("warn", where, f"URL text {u}")


# ------------------------------------------------------------------ media metadata
def check_png(rel, b, rep):
    if b[:8] != b"\x89PNG\r\n\x1a\n":
        rep.add("fail", rel, "not a PNG despite extension")
        return
    i = 8
    while i + 8 <= len(b):
        n, t = struct.unpack(">I4s", b[i:i + 8])
        t = t.decode("latin-1")
        if t in ("tEXt", "iTXt", "zTXt", "eXIf", "tIME"):
            rep.add("fail", rel, f"PNG metadata chunk {t}")
        elif t == "iCCP":
            rep.add("info", rel, "PNG iCCP colour profile")
        i += 12 + n
        if t == "IEND":
            break


def check_jpeg(rel, b, rep):
    if b[:2] != b"\xff\xd8":
        rep.add("fail", rel, "not a JPEG despite extension")
        return
    i = 2
    while i + 4 <= len(b):
        if b[i] != 0xFF:
            break
        mk = b[i + 1]
        if mk in (0xD9, 0xDA):
            break
        ln = struct.unpack(">H", b[i + 2:i + 4])[0]
        seg = b[i + 4:i + 2 + ln]
        if mk == 0xE1:
            rep.add("fail", rel, "JPEG APP1 (Exif/XMP)")
        elif mk == 0xED:
            rep.add("fail", rel, "JPEG APP13 (IPTC)")
        elif mk == 0xFE:
            rep.add("fail", rel, f"JPEG comment {seg[:40]!r}")
        elif 0xE2 <= mk <= 0xEF and not seg.startswith(b"ICC_PROFILE"):
            rep.add("warn", rel, f"JPEG APP{mk - 0xE0} segment {seg[:12]!r}")
        i += 2 + ln


def check_webp(rel, b, rep):
    if b[:4] != b"RIFF" or b[8:12] != b"WEBP":
        rep.add("fail", rel, "not a WebP despite extension")
        return
    i = 12
    while i + 8 <= len(b):
        t = b[i:i + 4]
        n = struct.unpack("<I", b[i + 4:i + 8])[0]
        if t in (b"EXIF", b"XMP "):
            rep.add("fail", rel, f"WebP {t.decode()} chunk")
        i += 8 + n + (n & 1)


def check_gif(rel, b, rep):
    if b"\x21\xfe" in b:
        rep.add("warn", rel, "GIF may contain a comment extension")
    if b"XMP DataXMP" in b:
        rep.add("fail", rel, "GIF XMP application extension")


MP4_CONTAINERS = {b"moov", b"trak", b"mdia", b"minf", b"stbl", b"udta", b"edts", b"dinf", b"meta", b"ilst", b"moof", b"traf", b"mvex"}
HDLR_OK = {"", "VideoHandler", "SoundHandler", "DataHandler", "ISO Media file", "Core Media Video", "Core Media Audio"}


def walk_mp4(rel, b, start, end, rep, depth=0, path=""):
    i = start
    while i + 8 <= end:
        size, typ = struct.unpack(">I4s", b[i:i + 8])
        hdr = 8
        if size == 1:
            size = struct.unpack(">Q", b[i + 8:i + 16])[0]
            hdr = 16
        elif size == 0:
            size = end - i
        if size < hdr or i + size > end:
            break
        p = path + "/" + typ.decode("latin-1")
        body = b[i + hdr:i + size]
        if typ in (b"udta",):
            rep.add("fail", rel, f"MP4 user-data box {p}")
        if typ == b"ilst" or (typ[:1] == b"\xa9"):
            rep.add("fail", rel, f"MP4 metadata item {p}")
        if typ == b"uuid" and b"XMP" in body[:64] or (typ == b"XMP_"):
            rep.add("fail", rel, f"MP4 XMP {p}")
        if typ in (b"mvhd", b"tkhd", b"mdhd") and len(body) >= 12:
            ver = body[0]
            if ver == 1 and len(body) >= 20:
                ct, mt = struct.unpack(">QQ", body[4:20])
            else:
                ct, mt = struct.unpack(">II", body[4:12])
            if ct or mt:
                rep.add("fail", rel, f"MP4 {p} creation/modification time set ({ct}, {mt})")
        if typ == b"hdlr" and len(body) >= 24:
            name = body[24:].split(b"\x00")[0].decode("utf-8", "replace").strip()
            if name not in HDLR_OK:
                rep.add("fail", rel, f"MP4 handler name {name!r}")
        if typ in MP4_CONTAINERS:
            off = i + hdr + (4 if typ == b"meta" else 0)
            walk_mp4(rel, b, off, i + size, rep, depth + 1, p)
        i += size


def check_mp4(rel, b, rep):
    walk_mp4(rel, b, 0, len(b), rep)
    if b"x264 - core" in b:
        rep.add("info", rel, "H.264 encoder settings SEI (x264) present")
    if b"Lavf" in b or b"Lavc" in b:
        rep.add("warn", rel, "encoder tag string (Lavf/Lavc) present in stream")


def check_pdf(rel, path, b, rep):
    for key in (b"/Author", b"/Creator", b"/Producer", b"/Title", b"/Subject", b"/Keywords", b"/CreationDate", b"/ModDate"):
        if key in b:
            rep.add("fail", rel, f"PDF Info key {key.decode()} present")
    if b"<x:xmpmeta" in b or b"<?xpacket" in b:
        rep.add("fail", rel, "PDF XMP metadata")
    for m in re.finditer(rb"stream\r?\n(.*?)endstream", b, re.S):
        try:
            s = zlib.decompress(m.group(1)).decode("latin-1")
        except Exception:  # noqa: BLE001
            continue
        for label, rx, fl in FORBIDDEN:
            if re.search(rx, s, fl):
                rep.add("fail", rel, f"PDF stream contains {label}")


def check_svg(rel, text, rep):
    for rx in (r"<metadata", r"sodipodi:", r"inkscape:export-filename", r"inkscape:version", r"<dc:creator", r"adobe:"):
        if re.search(rx, text, re.I):
            rep.add("fail", rel, f"SVG editor metadata {rx}")


# ------------------------------------------------------------------ git
def git(root, *args):
    return subprocess.run(["git", "-C", root, *args], capture_output=True, text=True, errors="replace").stdout


def check_git(root, rep):
    if not os.path.isdir(os.path.join(root, ".git")) and not os.path.isfile(os.path.join(root, ".git")):
        rep.add("warn", "git", "not a git repository; history not checked")
        return
    out = git(root, "log", "--all", "--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%ai%x1f%ci%x1f%B%x1e")
    n = 0
    for rec in out.split("\x1e"):
        rec = rec.strip("\n")
        if not rec:
            continue
        n += 1
        h, an, ae, cn, ce, ai, ci, body = rec.split("\x1f", 7)
        hs = h[:10]
        if (an, ae) != (ANON_NAME, ANON_EMAIL):
            rep.add("fail", f"git {hs}", f"author {an} <{ae}>")
        if (cn, ce) != (ANON_NAME, ANON_EMAIL):
            rep.add("fail", f"git {hs}", f"committer {cn} <{ce}>")
        for lab, d in (("author date", ai), ("commit date", ci)):
            if not d.endswith("+0000"):
                rep.add("fail", f"git {hs}", f"{lab} carries time-zone offset {d.split()[-1]}")
        if re.search(r"(?im)^\s*(co-authored-by|signed-off-by|generated with|generated-by)\b", body):
            rep.add("fail", f"git {hs}", "commit message trailer (Co-Authored-By / Signed-off-by / Generated with)")
        if re.search(r"(?i)claude\.com|anthropic|noreply@", body):
            rep.add("fail", f"git {hs}", "commit message mentions a tool vendor address")
        tmp = Report()
        scan_text(f"git {hs} message", body, tmp, True)
        rep.fail += tmp.fail
    rep.add("info", "git", f"{n} commits checked on all refs")
    # every blob reachable from any ref (catches content that was removed later)
    objs = git(root, "rev-list", "--all", "--objects").split("\n")
    seen = set()
    for line in objs:
        parts = line.split(" ", 1)
        if len(parts) != 2 or parts[0] in seen:
            continue
        sha, p = parts
        seen.add(sha)
        typ = git(root, "cat-file", "-t", sha).strip()
        if typ != "blob":
            continue
        data = subprocess.run(["git", "-C", root, "cat-file", "blob", sha], capture_output=True).stdout
        tmp = Report()
        ext = os.path.splitext(p)[1].lower()
        if ext in TEXT_EXT:
            txt = data.decode("utf-8", "replace")
            if HANGUL.search(txt):
                tmp.add("fail", f"git blob {sha[:10]} ({p})", "history contains Hangul")
        else:
            txt = "\n".join(r.decode("ascii") for r in re.findall(rb"[\x20-\x7e]{6,}", data))
        for label, rx, fl in FORBIDDEN:
            if re.search(rx, txt, fl):
                tmp.add("fail", f"git blob {sha[:10]} ({p})", f"history contains {label}")
        rep.fail += tmp.fail


# ------------------------------------------------------------------ main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument("--report", default=None)
    ap.add_argument("--no-history", action="store_true")
    ap.add_argument("--terms", default=None, help="terms file kept outside the repository")
    a = ap.parse_args()
    root = os.path.abspath(a.root)
    rep = Report()
    if not init_terms(root, a.terms):
        rep.add("fail", "terms", "identity terms file not found (use --terms or $RSEMU_ANON_TERMS); names/hosts not checked")
    else:
        rep.add("info", "terms", f"{len(FORBIDDEN) - len(GENERIC)} identity term rules loaded from the external terms file")
    files = 0
    total = 0
    for d, dirs, fs in os.walk(root):
        dirs[:] = [x for x in dirs if x not in SKIP_DIRS]
        for fn in fs:
            if fn in SKIP_FILES:
                continue
            full = os.path.join(d, fn)
            rel = os.path.relpath(full, root).replace(os.sep, "/")
            if rel in SELF:
                continue
            files += 1
            b = open(full, "rb").read()
            total += len(b)
            ext = os.path.splitext(fn)[1].lower()
            if ext in TEXT_EXT or fn in (".nojekyll", ".gitignore", "robots.txt"):
                try:
                    text = b.decode("utf-8")
                except UnicodeDecodeError:
                    text = b.decode("latin-1")
                    rep.add("warn", rel, "text file is not valid UTF-8")
                scan_text(rel, text, rep, True)
                if ext == ".svg":
                    check_svg(rel, text, rep)
            else:
                runs = "\n".join(r.decode("ascii") for r in re.findall(rb"[\x20-\x7e]{6,}", b))
                scan_text(rel, runs, rep, False)
                if ext == ".png":
                    check_png(rel, b, rep)
                elif ext in (".jpg", ".jpeg"):
                    check_jpeg(rel, b, rep)
                elif ext == ".webp":
                    check_webp(rel, b, rep)
                elif ext == ".gif":
                    check_gif(rel, b, rep)
                elif ext in (".mp4", ".m4v", ".mov", ".webm"):
                    if ext != ".webm":
                        check_mp4(rel, b, rep)
                    else:
                        rep.add("warn", rel, "WebM metadata not parsed; scanned as bytes only")
                elif ext == ".pdf":
                    check_pdf(rel, full, b, rep)
                elif ext in (".woff2", ".woff", ".ttf", ".otf"):
                    pass
                elif ext in (".zip", ".bundle", ".gz", ".tar"):
                    rep.add("fail", rel, "archive file inside the site")
            if len(b) > 10 * 1024 * 1024:
                rep.add("fail", rel, f"file larger than 10 MB ({len(b) / 1e6:.1f} MB)")
    # generated public data: no manuscript comments, internal paths, commit ids, or review markers
    DATA_BAD = re.compile(r"newcommand|\\[A-Za-z]{3,}\{|_notes|Operations/|PaperKit|final engine|\bpending\b|provisional|"
                          r"/old/|removed\d{3,}|paper engine|engine[_ ]commit|\bgit [0-9a-f]{7}|(?<![0-9a-f])(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,12}(?![0-9a-f])")
    def walk_json(v, key, rel):
        if isinstance(v, dict):
            for k, x in v.items():
                walk_json(x, k, rel)
        elif isinstance(v, list):
            for x in v:
                walk_json(x, key, rel)
        elif isinstance(v, str) and "sha256" not in str(key).lower() and str(key) not in ("source_run_id", "native_source_run_id", "id", "file", "poster", "src") and not str(key).endswith(("_ids", "_id")):
            m = DATA_BAD.search(v)
            if m:
                rep.add("fail", rel, f"generated data field '{key}' contains '{m.group(0)}'")
    for d in ("data", "media"):
        for dp, _, fns in os.walk(os.path.join(root, d)):
            for fn in sorted(fns):
                if not fn.endswith(".json"):
                    continue
                relj = os.path.relpath(os.path.join(dp, fn), root).replace(os.sep, "/")
                try:
                    walk_json(json.load(open(os.path.join(dp, fn), encoding="utf-8")), "", relj)
                except Exception as ex:  # noqa: BLE001
                    rep.add("fail", relj, f"unreadable JSON: {ex}")
    if not a.no_history:
        check_git(root, rep)
    out = a.report or os.path.join(root, "anon_report.txt")
    lines = ["RS-Emu anonymity check", f"files scanned: {files} ({total / 1e6:.1f} MB)",
             f"FAIL: {len(rep.fail)}  WARN: {len(rep.warn)}  INFO: {len(rep.info)}", ""]
    for lvl, items in (("FAIL", rep.fail), ("WARN", rep.warn), ("INFO", rep.info)):
        lines.append(f"== {lvl} ({len(items)})")
        lines += [f"  {x}" for x in items]
        lines.append("")
    lines.append("RESULT: " + ("PASS" if not rep.fail else "FAIL"))
    with open(out, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("\n".join(lines[:4]))
    for x in rep.fail[:40]:
        print("  FAIL", x)
    if len(rep.fail) > 40:
        print(f"  ... {len(rep.fail) - 40} more in {out}")
    print("RESULT:", "PASS" if not rep.fail else "FAIL", "->", out)
    return 1 if rep.fail else 0


if __name__ == "__main__":
    sys.exit(main())
