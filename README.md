# Echo (`@echoguzman`) — Artist Link-in-Bio

A dark minimalist, mobile-first artist link-in-bio page with automatic photo gallery scanning and a click-to-enlarge lightbox.

## Quick Start (Live Auto-Scanning)

Run the lightweight Python server to automatically scan `/Users/echoguzman/Desktop/Profile photos` for `.jpg`, `.jpeg`, `.png`, and `.webp` images and serve fast, cached WebP thumbnails:

```bash
cd "/Users/echoguzman/Desktop/echo-link-in-bio"
python3 server.py --port 8080
```

Then open `http://127.0.0.1:8080` in your browser. Any new `.jpg`, `.png`, or `.webp` photo you drop into `Profile photos` will automatically appear in the gallery on refresh.

## Static Sync (for Static Hosting or Opening `index.html` Directly)

If you add new photos and want to deploy the folder as a static site (Netlify, Vercel, GitHub Pages, etc.) without running `server.py`:

```bash
python3 server.py --sync-static
```

This refreshes `photos.json` and the optimized WebP thumbnails in `assets/thumbs/`.

## Easy Customizations

- **Profile Photo**: Change `PREFERRED_AVATAR` in `server.py` and `app.js` to any filename in `Profile photos`.
- **Featured YouTube Video**: Update the `src` video ID on `#featuredVideoFrame` and title in `index.html`.
- **Official Website / Store**: Replace the `#storePlaceholderBtn` `<button>` in `index.html` with an `<a>` tag once your store URL is live.
- **Booking Email**: Update `booking@echoguzman.com` in the footer of `index.html`.
