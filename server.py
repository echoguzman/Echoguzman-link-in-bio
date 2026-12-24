#!/usr/bin/env python3
"""
Local server & static thumbnail sync utility for Echo's link-in-bio page.

Features:
- Live-scans the "Profile photos" folder on every request to /api/photos
  supporting .jpg, .jpeg, .png, and .webp formats.
- Generates fast, EXIF-corrected WebP thumbnails cached on disk (using Pillow)
  so large camera RAW/JPEG exports (e.g. 18MB+) load instantaneously.
- Supports `--sync-static` to pre-generate static thumbnails and `photos.json`
  for opening `index.html` directly or deploying to static hosting.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import os
import posixpath
import sys
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

try:
    from PIL import Image, ImageOps
    HAS_PILLOW = True
except ImportError:
    HAS_PILLOW = False

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_PHOTOS_DIR = Path("/Users/echoguzman/Desktop/Profile photos")
CACHE_DIR = BASE_DIR / ".thumb_cache"
STATIC_THUMBS_DIR = BASE_DIR / "assets" / "thumbs"
ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
PREFERRED_AVATAR = "KV101353copy.jpg"


def scan_photos(photos_dir: Path) -> list[Path]:
    """Return all supported image files in photos_dir with preferred avatar first."""
    if not photos_dir.exists() or not photos_dir.is_dir():
        return []

    found = [
        p
        for p in photos_dir.iterdir()
        if p.is_file()
        and not p.name.startswith(".")
        and p.suffix.lower() in ALLOWED_EXTENSIONS
    ]

    # Sort newest/preferred consistently: keep preferred avatar first, then alphabetical
    found.sort(key=lambda p: (0 if p.name == PREFERRED_AVATAR else 1, p.name.lower()))
    return found


def ensure_thumbnail(source_path: Path, max_width: int, dest_path: Path, quality: int = 84) -> Path:
    """Create (or reuse cached) EXIF-oriented WebP thumbnail."""
    dest_path.parent.mkdir(parents=True, exist_ok=True)

    if dest_path.exists() and dest_path.stat().st_mtime >= source_path.stat().st_mtime:
        return dest_path

    if not HAS_PILLOW:
        return source_path

    with Image.open(source_path) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode not in ("RGB", "RGBA"):
            im = im.convert("RGB")
        if im.width > max_width:
            ratio = max_width / float(im.width)
            new_height = max(1, int(im.height * ratio))
            im = im.resize((max_width, new_height), Image.Resampling.LANCZOS)
        im.save(dest_path, format="WEBP", quality=quality, method=5)

    return dest_path


def get_cached_thumb(source_path: Path, width: int) -> Path:
    """Return path to cached thumbnail for (source_path, width)."""
    stat = source_path.stat()
    key = hashlib.sha1(f"{source_path.name}:{stat.st_size}:{stat.st_mtime_ns}:{width}".encode()).hexdigest()[:16]
    dest = CACHE_DIR / f"{key}.webp"
    return ensure_thumbnail(source_path, max_width=width, dest_path=dest)


def sync_static_assets(photos_dir: Path) -> None:
    """Pre-generate static thumbnails and photos.json for direct file/static hosting."""
    photos = scan_photos(photos_dir)
    STATIC_THUMBS_DIR.mkdir(parents=True, exist_ok=True)

    manifest_entries = []
    avatar_entry = None

    for idx, photo in enumerate(photos):
        stem = photo.stem
        thumb_file = STATIC_THUMBS_DIR / f"{stem}.webp"
        lightbox_file = STATIC_THUMBS_DIR / f"{stem}_lg.webp"

        ensure_thumbnail(photo, max_width=560, dest_path=thumb_file, quality=82)
        ensure_thumbnail(photo, max_width=1600, dest_path=lightbox_file, quality=86)

        encoded_name = quote(photo.name)
        encoded_stem = quote(stem)

        entry = {
            "name": photo.name,
            "thumb": f"assets/thumbs/{encoded_stem}.webp",
            "lightbox": f"assets/thumbs/{encoded_stem}_lg.webp",
            "full": f"../Profile photos/{encoded_name}",
            "fallbackSrc": f"../Profile photos/{encoded_name}",
        }
        manifest_entries.append(entry)

        if idx == 0:
            avatar_dest = STATIC_THUMBS_DIR / "avatar.webp"
            ensure_thumbnail(photo, max_width=480, dest_path=avatar_dest, quality=86)
            avatar_entry = {
                "name": photo.name,
                "avatar": "assets/thumbs/avatar.webp",
                "thumb": f"assets/thumbs/{encoded_stem}.webp",
                "full": f"../Profile photos/{encoded_name}",
                "fallbackSrc": f"../Profile photos/{encoded_name}",
            }

    manifest = {
        "source": str(photos_dir),
        "count": len(manifest_entries),
        "avatar": avatar_entry,
        "photos": manifest_entries,
    }
    (BASE_DIR / "photos.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Synced {len(manifest_entries)} photos from {photos_dir}")


def make_handler(photos_dir: Path):
    class EchoLinkBioHandler(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(BASE_DIR), **kwargs)

        def log_message(self, format: str, *args) -> None:
            sys.stdout.write(f"[echo-bio] {self.address_string()} - {format % args}\n")

        def send_json(self, payload: dict, status: int = HTTPStatus.OK) -> None:
            body = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def serve_file(self, file_path: Path, cache_control: str = "public, max-age=3600") -> None:
            if not file_path.exists() or not file_path.is_file():
                self.send_error(HTTPStatus.NOT_FOUND, "Image not found")
                return
            content_type, _ = mimetypes.guess_type(str(file_path))
            if file_path.suffix.lower() == ".webp":
                content_type = "image/webp"
            data = file_path.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", content_type or "application/octet-stream")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", cache_control)
            self.end_headers()
            self.wfile.write(data)

        def resolve_photo(self, raw_name: str) -> Path | None:
            filename = posixpath.basename(unquote(raw_name))
            if not filename or filename.startswith("."):
                return None
            candidate = (photos_dir / filename).resolve()
            try:
                candidate.relative_to(photos_dir.resolve())
            except ValueError:
                return None
            if candidate.suffix.lower() not in ALLOWED_EXTENSIONS or not candidate.is_file():
                return None
            return candidate

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            if path == "/api/photos":
                photos = scan_photos(photos_dir)
                entries = []
                for photo in photos:
                    encoded = quote(photo.name)
                    entries.append(
                        {
                            "name": photo.name,
                            "thumb": f"/thumbs/{encoded}?w=560",
                            "lightbox": f"/thumbs/{encoded}?w=1600",
                            "full": f"/photos/{encoded}",
                            "fallbackSrc": f"/photos/{encoded}",
                        }
                    )

                avatar = None
                if photos:
                    first = photos[0]
                    encoded_first = quote(first.name)
                    avatar = {
                        "name": first.name,
                        "avatar": f"/thumbs/{encoded_first}?w=480",
                        "thumb": f"/thumbs/{encoded_first}?w=560",
                        "full": f"/photos/{encoded_first}",
                        "fallbackSrc": f"/photos/{encoded_first}",
                    }

                self.send_json({"count": len(entries), "avatar": avatar, "photos": entries})
                return

            if path.startswith("/photos/"):
                photo_path = self.resolve_photo(path[len("/photos/"):])
                if not photo_path:
                    self.send_error(HTTPStatus.NOT_FOUND, "Photo not found")
                    return
                self.serve_file(photo_path)
                return

            if path.startswith("/thumbs/"):
                photo_path = self.resolve_photo(path[len("/thumbs/"):])
                if not photo_path:
                    self.send_error(HTTPStatus.NOT_FOUND, "Photo not found")
                    return
                qs = parse_qs(parsed.query)
                try:
                    width = int(qs.get("w", ["560"])[0])
                except ValueError:
                    width = 560
                width = max(160, min(width, 2000))
                thumb_path = get_cached_thumb(photo_path, width)
                self.serve_file(thumb_path, cache_control="public, max-age=86400")
                return

            super().do_GET()

    return EchoLinkBioHandler


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve Echo's link-in-bio page with live photo scanning.")
    parser.add_argument("--host", default="127.0.0.1", help="Host interface (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8080, help="Port number (default: 8080)")
    parser.add_argument(
        "--photos-dir",
        type=Path,
        default=DEFAULT_PHOTOS_DIR,
        help="Path to the Profile photos directory",
    )
    parser.add_argument(
        "--sync-static",
        action="store_true",
        help="Pre-generate static thumbnails and photos.json, then exit",
    )
    args = parser.parse_args()

    if args.sync_static:
        sync_static_assets(args.photos_dir)
        return

    server = ThreadingHTTPServer((args.host, args.port), make_handler(args.photos_dir))
    print(f"Serving Echo link-in-bio at http://{args.host}:{args.port}")
    print(f"Auto-scanning photos from: {args.photos_dir}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
        server.server_close()


if __name__ == "__main__":
    main()
