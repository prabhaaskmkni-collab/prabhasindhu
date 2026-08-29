# Scrapey — Point-and-Click Web Scraper

A Chrome/Edge/Brave extension (Manifest V3) that lets you grab data from any
page — tables, links, images, contact leads, page metadata, or anything matched by a CSS
selector — and export it as CSV or JSON. No page is touched until you click
the toolbar icon and hit "Scrape."

## Install it (unpacked, for now)

1. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`).
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder (`scrapey-extension`).
4. Pin the "Scrapey" icon to your toolbar for quick access.

That's it — no build step, no dependencies.

## How to use it

1. Go to any regular web page and click the Scrapey icon.
2. **Sign In or Create an Account**:
   - On first launch, sign in with your email/password, switch to **Create Account** to register a new account, or click **⚡ Quick Demo Login** for instant 1-click access (`demo@scrapey.io` / `password123`).
   - **Real-Time SMTP / MX & Spam Verification**: During sign-up, Scrapey performs live DNS MX record lookups (via Google DoH), disposable/burner email domain filtering, and gibberish/keyboard-smash detection to ensure only valid, active, and genuine emails can create accounts.
   - Your session persists across browser popup closes. Click **Sign out** in the top header anytime to log out.
3. Pick a mode:
   - **Tables** — grabs every `<table>` on the page. If there's more than
     one, a dropdown lets you switch between them.
   - **Links** — every `<a href>`, with text, absolute URL, and whether it's
     external (with protocol handlers like `mailto:` / `tel:` clean).
   - **Images** — every `<img>`, with lazy-load (`data-src`, `srcset`) fallbacks,
     alt text, and computed/natural dimensions.
   - **Page info** — title, meta description, emails, phones, addresses, social links, canonical URL.
   - **Leads** — extracts all contact profiles (**Name**, **Current Position/Role**, **Phone Number**, **Email**, **Address**)
     from microdata (JSON-LD), cards, profile containers, and page contact signatures with contextual role inference and smart phone/address validation.
   - **Custom** — type (or point-and-click pick) any CSS selector, or search by **Keyword / Designation** (e.g. `graphic designing`, `CEO`, `pricing`), choose
     whether to grab text, inner HTML, or a specific attribute (like `href`
     or `src`), and it'll return every matching element powered by intelligent NLP stemming and fuzzy matching.
3. *(Optional)* Check **Auto-scroll page first** to automatically scroll down and trigger lazy-loaded images or dynamic feed items before scraping.
4. Click **Scrape this page**. Results preview in a table (first 300 rows —
   exports include everything).
5. **Live Search / Filter Bar**: Type in the search bar above the preview table to instantly filter matching rows in real-time.
6. Export as **CSV**, **JSON**, or **Copy JSON** (exports will automatically reflect your filtered view if active).

### Point-and-click selector picking

In Custom mode, click **Pick on page**, then hover the page — a teal outline
follows your cursor. Click the element you want and Scrapey fills in a CSS
selector for it automatically (press `Esc` to cancel).

## Powerful Extraction Features

- **Shadow DOM Traversal**: Recursively inspects open shadow roots (`shadowRoot`) so modern Web Components and custom elements are fully extracted.
- **Multi-Frame (`<iframe>`) Support**: Aggregates and deduplicates data across main windows and embedded iframes.
- **Smart Phone & Address Validation**: Filters out phone false positives and utilizes a multi-layered geographic analyzer (recognizing door numbers, street types, city/areas, states/provinces, postal codes, and countries) to confirm and extract physical locations.
- **Lazy-Loaded Images & Dimensions**: Resolves images using `data-src`, `data-lazy-src`, `data-original`, and `srcset` if placeholders are present, with fallback bounding-box dimensions.
- **Proactive Page Restriction Detection**: Intelligently identifies non-scriptable pages (e.g. `chrome://` settings, Chrome Web Store, Edge Add-ons, and PDF viewers) up-front before injection, displaying clear status guidance.
- **Scoped & Privacy-Focused**: Injected on demand per-click only — no continuous background monitoring or elevated broad host permissions required.

## File map

```
manifest.json      Extension config (Manifest V3)
background.js      Minimal service worker (install setup, pick relay)
content.js         Injected on demand: extraction logic + element picker + shadow DOM helper
popup.html/css/js  The toolbar popup UI, multi-frame aggregator, and controller
icons/             16/48/128px icons
```

## Extending it

All extraction logic lives in `content.js` under `window.ScrapeyContent`.
Add a new method there (e.g. `extractEmails()`), add a mode button in
`popup.html`, and branch on it in `scrape()` inside `popup.js`.

