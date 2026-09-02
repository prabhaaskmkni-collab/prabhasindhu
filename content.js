// Scrapey content script. Injected on demand via chrome.scripting.executeScript,
// never runs automatically, and does nothing until the popup calls into it.
(function () {
  window.__scrapeyInjected = true;

  function absUrl(u) {
    if (!u) return "";
    try {
      return new URL(u, document.baseURI).href;
    } catch (e) {
      return u;
    }
  }

  function cleanText(el) {
    if (!el) return "";
    return (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  }

  // Traverses document and open shadowRoots recursively
  function querySelectorAllDeep(selector, root = document) {
    const results = [];
    try {
      if (root.querySelectorAll) {
        results.push(...Array.from(root.querySelectorAll(selector)));
      }
    } catch (e) {}

    // Only traverse custom elements / shadow hosts if present
    try {
      if (root.querySelectorAll) {
        const shadowHosts = root.querySelectorAll(":not(:defined)");
        for (const el of shadowHosts) {
          if (el.shadowRoot) {
            results.push(...querySelectorAllDeep(selector, el.shadowRoot));
          }
        }
      }
    } catch (e) {}
    return results;
  }

  // Builds a short, reasonably stable CSS selector for an element.
  function cssPath(el) {
    if (!(el instanceof Element)) return "";
    if (el.id) return "#" + CSS.escape(el.id);

    const parts = [];
    let node = el;
    while (node && node.nodeType === Node.ELEMENT_NODE && parts.length < 6) {
      if (node.id) {
        parts.unshift("#" + CSS.escape(node.id));
        break;
      }
      let selector = node.nodeName.toLowerCase();
      const classes = (node.className || "")
        .toString()
        .split(/\s+/)
        .filter((c) => c && !/^\d/.test(c))
        .slice(0, 2);
      if (classes.length) {
        selector += "." + classes.map((c) => CSS.escape(c)).join(".");
      } else {
        let sib = node,
          nth = 1;
        while ((sib = sib.previousElementSibling)) {
          if (sib.nodeName === node.nodeName) nth++;
        }
        selector += `:nth-of-type(${nth})`;
      }
      parts.unshift(selector);
      node = node.parentElement;
    }
    return parts.join(" > ");
  }

  // ---------- Helpers & Validation ----------

  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
  const phoneCandidateRegex = /(?:\+?\d{1,4}[-.\s]?)?(?:\(?\d{2,5}\)?[-.\s]?)?\d{3,5}[-.\s]?\d{3,5}/g;
  const yearRangeRegex = /^(19|20)\d{2}\s*[-–—/]\s*(19|20)?\d{2}$/;
  const zipPlus4Regex = /^\d{5}[-.\s]\d{4}$/;

  function isValidPhone(p, fullContext = "") {
    if (!p) return false;
    const trimmed = p.trim();
    if (yearRangeRegex.test(trimmed)) return false;
    if (zipPlus4Regex.test(trimmed)) return false;
    if (/^(order|sku|ref|code|zip|room|version|v|id|page|item|copy|©|\(c\)|copyright|table|dimension|width|height|size)[\s#:]/i.test(fullContext.trim())) return false;

    // Filter out image dimensions like 1600x900 or 1920x1080
    if (/\b\d{3,4}\s*x\s*\d{3,4}\b/i.test(fullContext)) return false;

    // Reject social media / URL profile IDs
    if (/facebook\.com|twitter\.com|instagram\.com|linkedin\.com|youtube\.com|pinterest\.com|id=\d+|profile\.php/i.test(fullContext)) return false;

    const digits = trimmed.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) return false;
    if (/^(\d)\1+$/.test(digits)) return false;

    // Reject plain unformatted numbers > 10 digits without '+' prefix or delimiters (e.g. 100064038911882)
    if (!trimmed.startsWith('+') && !/[-.\s()+]/.test(trimmed) && digits.length > 10) {
      return false;
    }

    // Reject plain 8-digit or 9-digit unformatted numbers without any phone delimiters or country codes unless context matches tel
    if (!/[-.\s()+]/.test(trimmed) && digits.length < 10 && !/tel|phone|contact|call|mobile|fax|whatsapp/i.test(fullContext)) {
      return false;
    }

    return true;
  }

  function findEmails(text) {
    if (!text || typeof text !== "string") return [];
    const localEmailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi;
    const matches = text.match(localEmailRegex) || [];
    return Array.from(new Set(matches.map((e) => e.trim()))).filter((e) => {
      if (/\.(png|jpg|jpeg|gif|svg|webp|bmp|ico)$/i.test(e)) return false;
      if (/^(user|name|test|example|someone|demo|dummy|username|yourname|email|info|support)@example\.(com|org|net)$/i.test(e)) return false;
      if (/^(sentry|webpack|git|npm|core-js|polyfill|runtime|bootstrap|jquery)@/i.test(e)) return false;
      return true;
    });
  }

  function findPhones(text) {
    if (!text || typeof text !== "string") return [];
    const localPhoneRegex = /(?:\+?\d{1,4}[-.\s]?)?(?:\(?\d{2,5}\)?[-.\s]?)?\d{3,5}[-.\s]?\d{3,5}/g;
    const matches = text.match(localPhoneRegex) || [];
    const valid = new Set();
    matches.forEach((p) => {
      const idx = text.indexOf(p);
      const ctx = idx !== -1 ? text.slice(Math.max(0, idx - 25), Math.min(text.length, idx + p.length + 25)) : "";
      if (isValidPhone(p, ctx)) {
        valid.add(p.trim());
      }
    });
    return Array.from(valid);
  }

  // ---------- Geographic & Physical Address Recognition ----------

  const KNOWN_COUNTRIES = [
    "united states of america", "united states", "usa", "u.s.a", "u.s.",
    "united kingdom", "uk", "great britain", "england", "scotland", "wales", "northern ireland",
    "india", "canada", "australia", "germany", "france", "italy", "spain", "netherlands",
    "switzerland", "sweden", "norway", "denmark", "finland", "ireland", "singapore",
    "japan", "china", "brazil", "mexico", "united arab emirates", "uae", "dubai", "south africa",
    "new zealand", "philippines", "malaysia", "indonesia", "thailand", "vietnam", "poland",
    "portugal", "belgium", "austria", "greece", "turkey", "israel", "egypt", "saudi arabia"
  ];

  const US_STATES_MAP = {
    "al": "alabama", "ak": "alaska", "az": "arizona", "ar": "arkansas", "ca": "california",
    "co": "colorado", "ct": "connecticut", "de": "delaware", "fl": "florida", "ga": "georgia",
    "hi": "hawaii", "id": "idaho", "il": "illinois", "in": "indiana", "ia": "iowa",
    "ks": "kansas", "ky": "kentucky", "la": "louisiana", "me": "maine", "md": "maryland",
    "ma": "massachusetts", "mi": "michigan", "mn": "minnesota", "ms": "mississippi", "mo": "missouri",
    "mt": "montana", "ne": "nebraska", "nv": "nevada", "nh": "new hampshire", "nj": "new jersey",
    "nm": "new mexico", "ny": "new york", "nc": "north carolina", "nd": "north dakota", "oh": "ohio",
    "ok": "oklahoma", "or": "oregon", "pa": "pennsylvania", "ri": "rhode island", "sc": "south carolina",
    "sd": "south dakota", "tn": "tennessee", "tx": "texas", "ut": "utah", "vt": "vermont",
    "va": "virginia", "wa": "washington", "wv": "west virginia", "wi": "wisconsin", "wy": "wyoming",
    "dc": "district of columbia"
  };

  const OTHER_STATES_PROVINCES = [
    // India
    "tamil nadu", "karnataka", "maharashtra", "delhi", "telangana", "andhra pradesh",
    "kerala", "gujarat", "rajasthan", "uttar pradesh", "west bengal", "madhya pradesh",
    "punjab", "haryana", "bihar", "odisha", "assam", "goa", "jharkhand", "chhattisgarh",
    // Canada
    "ontario", "quebec", "british columbia", "alberta", "manitoba", "saskatchewan",
    "nova scotia", "new brunswick", "newfoundland",
    // Australia
    "new south wales", "nsw", "victoria", "vic", "queensland", "qld", "western australia", "wa",
    "south australia", "sa", "tasmania", "tas",
    // UK
    "greater london", "london", "manchester", "west midlands", "birmingham", "yorkshire",
    "glasgow", "edinburgh", "surrey", "kent", "essex"
  ];

  const STREET_KEYWORDS = [
    "street", "st", "avenue", "ave", "road", "rd", "boulevard", "blvd", "place", "pl",
    "drive", "dr", "lane", "ln", "way", "court", "ct", "circle", "cir", "parkway", "pkwy",
    "highway", "hwy", "square", "sq", "terrace", "ter", "trail", "trl", "plaza", "plz",
    "loop", "suite", "ste", "floor", "fl", "building", "bldg", "tower", "block", "sector",
    "cross", "main", "nagar", "colony", "layout", "marg", "puram", "salai", "arcade",
    "center", "centre", "park", "industrial area", "industrial estate", "phase", "plot",
    "door no", "d.no", "flat", "apt", "apartment", "unit", "po box", "p.o. box"
  ];

  const POSTAL_REGEX = /(?:\b\d{5}(?:-\d{4})?\b|\b[1-9]\d{2}\s?\d{3}\b|\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b|\b[A-Z]\d[A-Z]\s*\d[A-Z]\d\b|\b\d{4,6}\b)/i;

  const ADDRESS_PATTERNS = [
    // US / North America: 55 River Oaks Place, San Jose, CA 95134, USA (or without USA)
    /\b(\d{1,6}[A-Za-z]?(?:\s*[-/]\s*\d+)?\s+[A-Za-z0-9\s.,'#-]+?\b(?:street|st|avenue|ave|road|rd|boulevard|blvd|place|pl|drive|dr|lane|ln|way|court|ct|circle|cir|parkway|pkwy|highway|hwy|square|sq|terrace|ter|trail|trl|plaza|plz|loop|suite|ste|floor|fl|building|bldg)\b[A-Za-z0-9\s.,'#-]*?,\s*[A-Za-z\s.-]+?,\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?(?:,\s*(?:USA|United States|U\.S\.A\.?|U\.S\.))?)\b/i,

    // India: Plot 12 / #45, 2nd Cross Street, Anna Nagar, Chennai, Tamil Nadu 600040, India
    /\b((?:#\s*\d+|\d{1,6}[A-Za-z]?(?:\s*[-/]\s*\d+)?|plot\s*no\.?\s*\d+|d\.no\.?\s*\d+|flat\s*\d+|building\s*[A-Za-z0-9]+)\s*,?\s+[A-Za-z0-9\s.,'#-]+?\b(?:street|st|road|rd|avenue|ave|lane|ln|nagar|colony|layout|marg|puram|salai|sector|phase|cross|main|estate|park)\b[A-Za-z0-9\s.,'#-]*?,\s*[A-Za-z\s.-]+?,\s*[A-Za-z\s.-]+?\s+[1-9]\d{2}\s?\d{3}(?:,\s*India)?)\b/i,

    // UK: 10 Downing Street, London SW1A 2AA, UK
    /\b(\d{1,6}[A-Za-z]?\s+[A-Za-z0-9\s.,'#-]+?\b(?:street|st|road|rd|avenue|ave|lane|ln|court|ct|square|sq|close|gardens|drive|dr|way|hill|park)\b[A-Za-z0-9\s.,'#-]*?,\s*[A-Za-z\s.-]+?,\s*[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}(?:,\s*(?:UK|United Kingdom|England|Scotland|Wales))?)\b/i,

    // Canada: 123 Yonge Street, Toronto, ON M5V 2T6, Canada
    /\b(\d{1,6}[A-Za-z]?\s+[A-Za-z0-9\s.,'#-]+?\b(?:street|st|road|rd|avenue|ave|boulevard|blvd|drive|dr|crescent|cres|way)\b[A-Za-z0-9\s.,'#-]*?,\s*[A-Za-z\s.-]+?,\s*[A-Z]{2}\s+[A-Z]\d[A-Z]\s*\d[A-Z]\d(?:,\s*Canada)?)\b/i,

    // Universal Fallback: Number + Street Keyword + City/State + Postal code + optional Country
    /\b((?:#\s*\d+|\d{1,6}[A-Za-z]?)\s+[A-Za-z0-9\s.,'#-]+?\b(?:street|st|road|rd|avenue|ave|boulevard|blvd|place|pl|drive|dr|lane|ln|way|court|ct|parkway|pkwy|highway|hwy|plaza|plz|nagar|salai|sector|phase)\b(?:,\s*[A-Za-z0-9\s.,'#-]+){2,5}\s+(?:\d{4,6}|[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}|[A-Z]\d[A-Z]\s*\d[A-Z]\d)(?:,\s*[A-Za-z\s]+)?)\b/i
  ];

  function cleanExtractedAddress(str) {
    if (!str) return "";
    let s = str
      .replace(/\s+/g, " ")
      .replace(/^(visit our office at|visit us(?: here)? at|our office is at|office at|located at|headquarters at|address[:\s]+|location[:\s]+)/i, "")
      .replace(/^(visit us(?: here)?|our location|our office|office address|registered office|headquarters|address|contact us|find us|location)[\s:–-]*/i, "")
      .replace(/[.,;:\s]+$/, "")
      .trim();

    // Ensure it starts at the first digit or building identifier (#, Plot, Flat, Suite, etc.)
    const startIdx = s.search(/\b(?:#|\d{1,6}|suite|ste|floor|fl|plot|flat|unit|building)\b/i);
    if (startIdx > 0 && startIdx < 40) {
      s = s.slice(startIdx).trim();
    }
    return s;
  }

  function isValidPhysicalAddress(rawText) {
    if (!rawText) return false;
    const text = cleanExtractedAddress(rawText);
    if (text.length < 12 || text.length > 200) return false;

    // Filter out obvious false positives
    if (/^(email|phone|tel|call|fax|terms|privacy|cookie|copyright|all rights|subscribe|sign in|login|powered by|click here|home about us|navigation)/i.test(text)) return false;
    if (text.includes("@") || text.includes("http://") || text.includes("https://")) return false;
    if (/^(if you have any questions|please don't hesitate|we're here to help|join our team|reach out anytime)/i.test(text)) return false;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return false; // ISO timestamps

    const lower = text.toLowerCase();
    let score = 0;

    // Feature 1: Number / Door / Building / Plot pattern (e.g. 55, #10, Suite 400, Plot 12)
    const hasNumber = /\b(?:#\s*\d+|\d{1,6}[a-z]?|suite\s*\d+|ste\s*\d+|floor\s*\d+|fl\s*\d+|plot\s*no\.?\s*\d+|d\.no\.?\s*\d+|flat\s*\d+|unit\s*\d+)\b/i.test(text);
    if (hasNumber) score += 2;

    // Feature 2: Street / Road / Place / Lane / Avenue keyword
    const words = lower.split(/[^a-z0-9]+/);
    const hasStreetKeyword = STREET_KEYWORDS.some((kw) => {
      if (kw.includes(" ")) return lower.includes(kw);
      return words.includes(kw);
    });
    if (hasStreetKeyword) score += 2;

    // Feature 3: Known Country detection (ensure word boundary or full country name, not false positive substring like "us" in "about us")
    const hasCountry = KNOWN_COUNTRIES.some((c) => {
      if (c === "us" || c === "uk") {
        return new RegExp(`\\b${c}\\b`, "i").test(text) && !/about\s+us|contact\s+us|join\s+us|visit\s+us/i.test(text);
      }
      return lower.includes(c);
    });
    if (hasCountry) score += 2;

    // Feature 4: Known State / Province detection
    let hasState = false;
    if (/,\s*[A-Z]{2}\b|\b[A-Z]{2}\s+\d{5}\b/i.test(text)) {
      const stateMatch = text.match(/,\s*([A-Za-z]{2})\b|\b([A-Za-z]{2})\s+\d{5}\b/);
      const code = (stateMatch ? (stateMatch[1] || stateMatch[2]) : "").toLowerCase();
      if (US_STATES_MAP[code]) hasState = true;
    }
    if (!hasState) {
      for (const st of Object.values(US_STATES_MAP)) {
        if (st.length > 3 && lower.includes(st)) { hasState = true; break; }
      }
    }
    if (!hasState) {
      for (const st of OTHER_STATES_PROVINCES) {
        if (lower.includes(st)) { hasState = true; break; }
      }
    }
    if (hasState) score += 2;

    // Feature 5: Postal Code / PIN / ZIP pattern
    const hasPostal = POSTAL_REGEX.test(text);
    if (hasPostal) score += 2;

    // Feature 6: Comma separated multi-part structure (e.g. Street, City, State ZIP, Country)
    const commas = (text.match(/,/g) || []).length;
    if (commas >= 2) score += 1;
    if (commas >= 3) score += 1;

    // Must have at least 5 points to be accepted (e.g. Door Number + Street Keyword + State + ZIP)
    return score >= 5;
  }

  function extractAddressesFromText(text) {
    if (!text || typeof text !== "string") return [];
    if (text.length < 12) return [];

    // Reject navigation dumps, scripts, pure dates, pure urls
    if (/^\s*(\{|\[|<|https?:\/\/|mailto:|tel:|copyright|privacy|cookie)/i.test(text)) return [];
    if (/Home\s+About\s+us\s+Services/i.test(text)) return [];

    const extracted = [];

    // 1. Try regex pattern extraction on paragraphs/clauses
    for (const pattern of ADDRESS_PATTERNS) {
      const matches = text.matchAll(new RegExp(pattern, "gi"));
      for (const m of matches) {
        const rawAddr = m[1] || m[0];
        const cleaned = cleanExtractedAddress(rawAddr);
        if (isValidPhysicalAddress(cleaned)) {
          extracted.push(cleaned);
        }
      }
    }

    // 2. If no regex match found, but the block itself is a short, concise address element (e.g. 15-120 chars)
    if (extracted.length === 0) {
      const cleaned = cleanExtractedAddress(text);
      if (cleaned.length >= 15 && cleaned.length <= 150 && isValidPhysicalAddress(cleaned)) {
        extracted.push(cleaned);
      }
    }

    return extracted;
  }

  function findAddresses(root = document) {
    const found = new Set();
    const normalizedSeen = new Set();

    function addAddr(candidate) {
      if (!candidate || typeof candidate !== "string") return;
      const extractedList = extractAddressesFromText(candidate);
      extractedList.forEach((cleaned) => {
        const norm = cleaned.toLowerCase().replace(/[^a-z0-9]/g, "");
        if (!normalizedSeen.has(norm)) {
          normalizedSeen.add(norm);
          found.add(cleaned);
        }
      });
    }

    // 1. JSON-LD Microdata
    const scripts = querySelectorAllDeep('script[type="application/ld+json"]', root);
    scripts.forEach((script) => {
      try {
        let json = JSON.parse(script.textContent);
        if (!Array.isArray(json)) json = [json];

        const parseItem = (item) => {
          if (!item || typeof item !== "object") return;
          if (item["@type"] === "PostalAddress" || item.address) {
            const addrObj = item["@type"] === "PostalAddress" ? item : (typeof item.address === "object" ? item.address : null);
            if (addrObj) {
              const parts = [
                addrObj.streetAddress,
                addrObj.addressLocality,
                addrObj.addressRegion ? (addrObj.postalCode ? `${addrObj.addressRegion} ${addrObj.postalCode}` : addrObj.addressRegion) : addrObj.postalCode,
                addrObj.addressCountry ? (typeof addrObj.addressCountry === "object" ? addrObj.addressCountry.name : addrObj.addressCountry) : ""
              ].filter(Boolean);
              if (parts.length >= 2) {
                addAddr(parts.join(", "));
              }
            } else if (typeof item.address === "string") {
              addAddr(item.address);
            }
          }
          if (item["@graph"] && Array.isArray(item["@graph"])) {
            item["@graph"].forEach(parseItem);
          }
        };
        json.forEach(parseItem);
      } catch (e) {}
    });

    // 2. Microdata & Semantic HTML address tags
    querySelectorAllDeep('address, [itemprop="address"], [itemprop="streetAddress"]', root).forEach((el) => {
      addAddr(cleanText(el));
    });

    // 3. Location / Office / Contact containers (e.g. "Visit us here" boxes)
    const containerSelectors = [
      '[class*="contact"]', '[class*="office"]', '[class*="branch"]',
      '[class*="visit"]', '[class*="footer"]',
      '[id*="contact"]', '[id*="address"]', '[id*="location"]',
      '.elementor-widget', '.wp-block'
    ];
    querySelectorAllDeep(containerSelectors.join(","), root).forEach((container) => {
      const blocks = querySelectorAllDeep('p, div, span, li, td, h3, h4, h5, h6', container);
      blocks.forEach((el) => {
        const txt = cleanText(el);
        if (txt.length >= 15 && txt.length <= 400) {
          addAddr(txt);
        }
      });
    });

    // 4. Broad Paragraph & Text Node Search across DOM
    const allTextCandidates = querySelectorAllDeep('p, span, div, li, td', root);
    for (const el of allTextCandidates) {
      const txt = cleanText(el);
      if (txt.length >= 15 && txt.length <= 400) {
        addAddr(txt);
      }
    }

    return Array.from(found);
  }

  function extractTables() {
    const tables = querySelectorAllDeep("table");
    return tables.map((table, i) => {
      const trs = querySelectorAllDeep("tr", table);
      const rows = trs.map((tr) =>
        querySelectorAllDeep("th,td", tr).map((cell) => cleanText(cell))
      );
      return {
        index: i,
        selector: cssPath(table),
        rowCount: rows.length,
        colCount: rows[0] ? rows[0].length : 0,
        rows
      };
    });
  }

  function extractLinks() {
    const anchors = querySelectorAllDeep("a[href]");
    return anchors
      .map((a) => {
        const rawHref = a.getAttribute("href") || "";
        const resolvedHref = absUrl(rawHref);
        let isExternal = false;
        if (/^(mailto:|tel:|javascript:|sms:)/i.test(rawHref)) {
          isExternal = false;
        } else {
          try {
            const urlObj = new URL(resolvedHref);
            isExternal = urlObj.host !== location.host;
          } catch (e) {
            isExternal = false;
          }
        }
        return {
          text: cleanText(a),
          href: resolvedHref,
          external: isExternal
        };
      })
      .filter((l) => l.href && !l.href.startsWith("javascript:"));
  }

  function extractImages() {
    const imgs = querySelectorAllDeep("img");
    return imgs
      .map((img) => {
        let src = img.currentSrc || img.getAttribute("src") || "";

        // Check lazy load fallback attributes if src is missing or placeholder
        if (!src || /^data:image\/(gif|png|jpeg|svg\+xml);base64,/i.test(src) || src.includes("transparent.png") || src.includes("placeholder")) {
          const lazySrc =
            img.getAttribute("data-src") ||
            img.getAttribute("data-lazy-src") ||
            img.getAttribute("data-original") ||
            img.getAttribute("data-src-retina") ||
            img.getAttribute("data-lazy");
          if (lazySrc) {
            src = lazySrc;
          } else if (img.getAttribute("srcset")) {
            const srcsetParts = img.getAttribute("srcset").split(",");
            const lastCandidate = srcsetParts[srcsetParts.length - 1]?.trim().split(/\s+/)[0];
            if (lastCandidate) src = lastCandidate;
          }
        }

        let width = img.naturalWidth;
        if (!width || width === 0) {
          const attrW = img.getAttribute("width");
          width = attrW ? parseInt(attrW, 10) : (img.width || (img.getBoundingClientRect ? Math.round(img.getBoundingClientRect().width) : null));
        }

        let height = img.naturalHeight;
        if (!height || height === 0) {
          const attrH = img.getAttribute("height");
          height = attrH ? parseInt(attrH, 10) : (img.height || (img.getBoundingClientRect ? Math.round(img.getBoundingClientRect().height) : null));
        }

        return {
          src: absUrl(src),
          alt: img.getAttribute("alt") || "",
          width: width && width > 0 ? width : null,
          height: height && height > 0 ? height : null
        };
      })
      .filter((i) => i.src && !i.src.startsWith("javascript:"));
  }

  function extractMeta() {
    const getMeta = (name) => {
      const el =
        document.querySelector(`meta[name="${name}"]`) ||
        document.querySelector(`meta[property="${name}"]`);
      return el ? el.getAttribute("content") : "";
    };

    // Emails
    const emails = new Set();
    querySelectorAllDeep('a[href^="mailto:"]').forEach((a) => {
      const hrefMail = a.getAttribute('href').replace(/^mailto:/i, "").split("?")[0].trim();
      const textMail = cleanText(a);
      const textEmails = findEmails(textMail);
      const bestMail = textEmails[0] || hrefMail;
      if (bestMail && !/\.(png|jpg|jpeg|gif|svg)$/i.test(bestMail)) emails.add(bestMail);
    });
    findEmails(document.body ? document.body.innerText : "").forEach((e) => emails.add(e));

    // Phones
    const phones = new Set();
    querySelectorAllDeep('a[href^="tel:"]').forEach((a) => {
      const hrefTel = a.getAttribute('href').replace(/^tel:/i, "").trim();
      const textTel = cleanText(a);
      const textPhones = findPhones(textTel);
      const bestTextPhone = textPhones[0] || (isValidPhone(textTel) ? textTel : "");
      if (bestTextPhone) phones.add(bestTextPhone);
      if (hrefTel && isValidPhone(hrefTel)) phones.add(hrefTel);
    });
    findPhones(document.body ? document.body.innerText : "").forEach((p) => phones.add(p));

    // Addresses (Deep Geographic & Syntax Validation)
    const addresses = findAddresses();

    // Social Links
    const socialLinks = new Set();
    const socialDomains = ["facebook.com", "linkedin.com", "twitter.com", "x.com", "instagram.com", "youtube.com", "pinterest.com", "github.com"];
    querySelectorAllDeep('a[href]').forEach((a) => {
      const href = absUrl(a.getAttribute('href'));
      if (socialDomains.some((domain) => href.toLowerCase().includes(domain))) {
        socialLinks.add(href);
      }
    });

    const faviconEl = document.querySelector('link[rel*="icon"]');
    const favicon = faviconEl ? absUrl(faviconEl.getAttribute('href')) : "";

    return [
      {
        "Title": document.title || "",
        "URL": location.href,
        "Description": getMeta("description") || getMeta("og:description") || "",
        "Emails": Array.from(emails).join(", ") || "None found",
        "Phone Numbers": Array.from(phones).join(", ") || "None found",
        "Addresses": addresses.length > 0 ? addresses.slice(0, 5).join(" | ") : "None found",
        "Social Links": Array.from(socialLinks).slice(0, 5).join(", ") || "None found",
        "Site Name": getMeta("og:site_name") || location.hostname.replace(/^www\./i, ""),
        "Language": document.documentElement.lang || "Not specified",
        "Canonical URL": document.querySelector('link[rel="canonical"]')?.href || location.href,
        "Favicon": favicon
      }
    ];
  }

  function extractBySelector(selector, field, attrName, keywordFilter = "") {
    let nodes = [];
    const cleanSel = (selector || "").trim();
    const cleanKw = (keywordFilter || "").trim();

    // Collect page-level fallback contact info
    const headerSelector = 'header, nav, [class*="header"]:not(html):not(body), [class*="topbar"]:not(html):not(body), [class*="top-bar"]:not(html):not(body), [class*="top_header"]:not(html):not(body), [class*="contact-info"]:not(html):not(body), [class*="contact_bar"]:not(html):not(body), [id*="header"]:not(html):not(body)';
    const pageEmails = new Set();
    querySelectorAllDeep('a[href^="mailto:"]').forEach((a) => {
      const hrefMail = a.getAttribute("href").replace(/^mailto:/i, "").split("?")[0].trim();
      const textMail = cleanText(a);
      const textEmails = findEmails(textMail);
      const bestMail = textEmails[0] || hrefMail;
      if (bestMail && !/\.(png|jpg|jpeg|gif|svg)$/i.test(bestMail)) pageEmails.add(bestMail);
    });

    const pagePhones = new Set();
    querySelectorAllDeep('a[href^="tel:"]').forEach((a) => {
      const hrefTel = a.getAttribute("href").replace(/^tel:/i, "").trim();
      const textTel = cleanText(a);
      const textPhones = findPhones(textTel);
      const bestTextPhone = textPhones[0] || (isValidPhone(textTel) ? textTel : "");
      if (bestTextPhone) pagePhones.add(bestTextPhone);
      if (hrefTel && isValidPhone(hrefTel)) pagePhones.add(hrefTel);
    });

    const headerElements = querySelectorAllDeep(headerSelector);
    headerElements.forEach((el) => {
      if (/^(script|style|svg|noscript)$/i.test(el.tagName)) return;
      const txt = cleanText(el);
      findEmails(txt).forEach((e) => pageEmails.add(e));
      findPhones(txt).forEach((p) => pagePhones.add(p));
    });

    findEmails(document.body ? document.body.innerText : "").forEach((e) => pageEmails.add(e));
    findPhones(document.body ? document.body.innerText : "").forEach((p) => pagePhones.add(p));

    const pageAddresses = findAddresses();

    const defaultEmail = Array.from(pageEmails)[0] || "";
    const defaultPhone = Array.from(pagePhones)[0] || "";
    const defaultAddress = pageAddresses[0] || "";

    if (cleanSel) {
      try {
        nodes = querySelectorAllDeep(cleanSel);
      } catch (e) {
        return [{ error: "That selector isn't valid CSS: " + e.message }];
      }
    } else if (cleanKw) {
      // If no selector is provided but keyword is given, search across content elements
      const candidateElements = querySelectorAllDeep('h1, h2, h3, h4, h5, h6, p, li, td, th, div, article, section, a, b, strong')
        .filter((el) => {
          const txt = cleanText(el);
          return txt.length > 1 && txt.length < 500 && intelligentTextMatch(cleanKw, txt);
        });

      // Filter out redundant ancestor/container nodes if the leaf node has the exact same matching text
      nodes = candidateElements.filter((el) => {
        const hasMatchingChild = candidateElements.some((child) => child !== el && el.contains(child) && cleanText(child) === cleanText(el));
        return !hasMatchingChild;
      });
    } else {
      return [{ error: "Enter a CSS selector, pick an element, or enter a keyword to search." }];
    }

    const items = [];
    const seenItems = new Set();

    nodes.forEach((el) => {
      let value;
      if (field === "html") value = el.innerHTML.trim();
      else if (field === "attr") value = el.getAttribute(attrName || "href") || "";
      else value = cleanText(el);

      if (cleanKw && cleanSel && !intelligentTextMatch(cleanKw, value)) {
        return;
      }

      // Check local container for contextual contact info
      const container = el.closest('tr, li, .card, .profile, [class*="box"], [class*="widget"], [class*="section"], section, article, div') || el.parentElement;
      const containerText = container ? cleanText(container) : "";

      const localMailto = container ? container.querySelector('a[href^="mailto:"]') : null;
      const localEmail = localMailto ? localMailto.getAttribute("href").replace(/^mailto:/i, "").split("?")[0].trim() : (findEmails(containerText)[0] || defaultEmail);

      const localTel = container ? container.querySelector('a[href^="tel:"]') : null;
      const localPhone = localTel ? localTel.getAttribute("href").replace(/^tel:/i, "").trim() : (findPhones(containerText)[0] || defaultPhone);

      const localAddrs = extractAddressesFromText(containerText);
      const localAddress = localAddrs[0] || defaultAddress;

      const sel = cssPath(el);
      const dedupKey = `${sel}|${value}`;
      if (!seenItems.has(dedupKey)) {
        seenItems.add(dedupKey);
        items.push({
          index: items.length,
          selector: sel,
          value,
          "Phone Number": localPhone,
          "Email": localEmail,
          "Address": localAddress
        });
      }
    });

    // Smart Fallback: If both selector and keyword were provided, but the selector had 0 matches for the keyword,
    // automatically search page-wide for the keyword so the user is never stranded with 0 results.
    if (items.length === 0 && cleanKw && cleanSel) {
      const candidateElements = querySelectorAllDeep('h1, h2, h3, h4, h5, h6, p, li, td, th, div, article, section, a, b, strong')
        .filter((el) => {
          const txt = cleanText(el);
          return txt.length > 1 && txt.length < 500 && intelligentTextMatch(cleanKw, txt);
        });

      const fallbackNodes = candidateElements.filter((el) => {
        const hasMatchingChild = candidateElements.some((child) => child !== el && el.contains(child) && cleanText(child) === cleanText(el));
        return !hasMatchingChild;
      });

      fallbackNodes.forEach((el) => {
        let value;
        if (field === "html") value = el.innerHTML.trim();
        else if (field === "attr") value = el.getAttribute(attrName || "href") || "";
        else value = cleanText(el);

        const container = el.closest('tr, li, .card, .profile, [class*="box"], [class*="widget"], [class*="section"], section, article, div') || el.parentElement;
        const containerText = container ? cleanText(container) : "";

        const localMailto = container ? container.querySelector('a[href^="mailto:"]') : null;
        const localEmail = localMailto ? localMailto.getAttribute("href").replace(/^mailto:/i, "").split("?")[0].trim() : (findEmails(containerText)[0] || defaultEmail);

        const localTel = container ? container.querySelector('a[href^="tel:"]') : null;
        const localPhone = localTel ? localTel.getAttribute("href").replace(/^tel:/i, "").trim() : (findPhones(containerText)[0] || defaultPhone);

        const localAddrs = extractAddressesFromText(containerText);
        const localAddress = localAddrs[0] || defaultAddress;

        const sel = cssPath(el);
        const dedupKey = `${sel}|${value}`;
        if (!seenItems.has(dedupKey)) {
          seenItems.add(dedupKey);
          items.push({
            index: items.length,
            selector: sel,
            value,
            "Phone Number": localPhone,
            "Email": localEmail,
            "Address": localAddress,
            usedFallback: true
          });
        }
      });
    }

    return items;
  }

  // ---------- Intelligent Stemming & Fuzzy Search Helpers ----------

  const SYNONYMS = {
    "ceo": ["chief executive officer", "founder", "co-founder", "president", "director"],
    "cto": ["chief technology officer", "tech lead", "technical director", "engineering lead"],
    "cfo": ["chief financial officer", "finance director", "head of finance"],
    "cmo": ["chief marketing officer", "marketing director", "head of marketing"],
    "coo": ["chief operating officer", "operations director"],
    "vp": ["vice president"],
    "dev": ["developer", "develop", "engineer", "coder", "programmer"],
    "coder": ["developer", "develop", "engineer", "programmer"],
    "programmer": ["developer", "develop", "engineer", "software"],
    "designer": ["design", "designing", "designs", "artwork", "creative", "ui", "ux", "graphics", "graphic"],
    "designing": ["design", "designer", "designs", "artwork", "creative", "ui", "ux", "graphics", "graphic"],
    "design": ["designer", "designing", "designs", "artwork", "creative", "graphics", "graphic"],
    "graphics": ["graphic", "design", "designer", "designing", "visual"],
    "graphic": ["graphics", "design", "designer", "designing", "visual"],
    "marketing": ["marketer", "market", "growth", "advertising", "seo", "sales"],
    "marketer": ["marketing", "market", "advertising", "growth"],
    "dr": ["doctor", "physician", "surgeon", "specialist"],
    "doctor": ["dr", "physician", "surgeon", "specialist", "clinic"],
    "hr": ["human resources", "talent", "recruiter", "recruiting", "people ops"],
    "recruiter": ["recruiting", "recruitment", "talent", "hr", "hiring"],
    "sales": ["salesperson", "seller", "selling", "account executive", "bdr", "sdr", "business development"],
    "digitizing": ["digitize", "digitizer", "digitization", "embroidery", "vector"],
    "digitize": ["digitizing", "digitizer", "digitization", "embroidery", "vector"]
  };

  function editDistance(a, b) {
    if (a === b) return 0;
    if (!a || !b) return Math.max((a || "").length, (b || "").length);
    if (Math.abs(a.length - b.length) > 2) return 99;

    const m = a.length, n = b.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 0; i <= m; i++) dp[i][0] = i;
    for (let j = 0; j <= n; j++) dp[0][j] = j;

    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + cost
        );
      }
    }
    return dp[m][n];
  }

  function stemWord(word) {
    if (!word || typeof word !== "string") return "";
    let w = word.toLowerCase().trim().replace(/[^a-z0-9]/g, "");
    if (w.length <= 2) return w;

    // Suffix rules for inflectional morphology
    w = w.replace(/(ing|ings|ingly)$/i, "");
    w = w.replace(/(ation|ations|ition|itions|tion|tions|sion|sions)$/i, "");
    w = w.replace(/(ers|er|or|ors|ists|ist|ants|ant|ents|ent)$/i, "");
    w = w.replace(/(ment|ments|ness|nesses|ance|ances|ence|ences)$/i, "");
    w = w.replace(/(izes|ize|izing|ization|ised|ise|ising|isation)$/i, "");
    w = w.replace(/(ships|ship|ables|able|ibles|ible|ive|ives|ivity)$/i, "");
    w = w.replace(/(ies)$/i, "y");
    w = w.replace(/(es|s)$/i, "");
    w = w.replace(/(ed)$/i, "");

    return w;
  }

  function getWordVariants(word) {
    const raw = word.toLowerCase().trim().replace(/[^a-z0-9]/g, "");
    if (!raw) return [];
    const variants = new Set([raw]);
    const stem = stemWord(raw);
    if (stem) variants.add(stem);

    if (SYNONYMS[raw]) {
      SYNONYMS[raw].forEach((syn) => {
        variants.add(syn);
        syn.split(/\s+/).forEach((part) => {
          variants.add(part);
          variants.add(stemWord(part));
        });
      });
    }
    if (SYNONYMS[stem]) {
      SYNONYMS[stem].forEach((syn) => {
        variants.add(syn);
        syn.split(/\s+/).forEach((part) => {
          variants.add(part);
          variants.add(stemWord(part));
        });
      });
    }

    return Array.from(variants).filter((v) => v.length > 1);
  }

  function tokenMatchesText(queryToken, docWordsSet, docStemsSet, rawDocText) {
    const qRaw = queryToken.toLowerCase().trim();
    const qStem = stemWord(qRaw);
    const variants = getWordVariants(qRaw);

    // 1. Direct raw or stem containment in raw text
    if (rawDocText.includes(qRaw) || (qStem.length >= 3 && rawDocText.includes(qStem))) {
      return true;
    }

    // 2. Check all query variants
    for (const v of variants) {
      if (rawDocText.includes(v)) return true;
      if (docWordsSet.has(v) || docStemsSet.has(v)) return true;
    }

    // 3. Prefix match
    if (qStem.length >= 3) {
      for (const dw of docWordsSet) {
        if (dw.startsWith(qStem) || qStem.startsWith(dw)) return true;
      }
      for (const ds of docStemsSet) {
        if (ds.startsWith(qStem) || qStem.startsWith(ds)) return true;
      }
    }

    // 4. Typo tolerance / Levenshtein for words >= 4 chars
    if (qRaw.length >= 4) {
      for (const dw of docWordsSet) {
        if (Math.abs(dw.length - qRaw.length) <= 1 && editDistance(dw, qRaw) <= 1) {
          return true;
        }
      }
    }

    return false;
  }

  function intelligentTextMatch(query, targetText) {
    if (!query) return true;
    if (!targetText) return false;

    const cleanQuery = query.toLowerCase().trim();
    const cleanTarget = targetText.toLowerCase().trim();

    if (cleanTarget.includes(cleanQuery)) return true;

    const queryTokens = cleanQuery.split(/[^a-z0-9]+/i).filter((t) => t.length > 1);
    if (queryTokens.length === 0) return true;

    const docWordsArray = cleanTarget.split(/[^a-z0-9]+/i).filter((w) => w.length > 1);
    const docWordsSet = new Set(docWordsArray);
    const docStemsSet = new Set(docWordsArray.map(stemWord));

    let matchCount = 0;
    for (const token of queryTokens) {
      if (tokenMatchesText(token, docWordsSet, docStemsSet, cleanTarget)) {
        matchCount++;
      }
    }

    if (queryTokens.length === 1) {
      return matchCount === 1;
    }
    return matchCount >= Math.ceil(queryTokens.length * 0.5) || matchCount === queryTokens.length;
  }

  // ---------- Leads Extractor ----------

  function formatPersonName(rawName) {
    if (!rawName) return "";
    let clean = rawName.trim().replace(/[_\.]+/g, " ");
    return clean
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" ");
  }

  function inferNameFromEmail(email, siteName = "") {
    if (!email || !email.includes("@")) return siteName;
    const userPart = email.split("@")[0].trim().toLowerCase();

    if (/^(info|contact|support|sales|hello|help|admin|office|general|enquiry|inquiry|mail|team|service|services|billing|press|media)$/i.test(userPart)) {
      return siteName || "Company Inquiries";
    }

    const nameFormatted = formatPersonName(userPart);
    return nameFormatted || siteName;
  }

  function inferRoleFromContext(email, headingOrLabel = "", cardText = "", siteCategory = "") {
    const userPart = (email && email.includes("@")) ? email.split("@")[0].toLowerCase() : "";
    const combined = `${headingOrLabel} ${cardText}`.toLowerCase();

    // 1. Check explicit standard job titles in heading or card text
    const titlePatterns = [
      /\b(chief executive officer|ceo|founder|co-founder|president|owner|proprietor)\b/i,
      /\b(chief technology officer|cto|technical director|tech lead)\b/i,
      /\b(chief marketing officer|cmo|marketing director|head of marketing)\b/i,
      /\b(chief operating officer|coo|operations director|operations manager)\b/i,
      /\b(chief financial officer|cfo|finance manager|accountant)\b/i,
      /\b(vice president|vp|general manager|director|managing director)\b/i,
      /\b(senior|lead|principal|junior|staff)?\s*(software engineer|developer|programmer|coder|full stack developer|backend developer|frontend developer)\b/i,
      /\b(senior|lead|creative|art|graphic|ui\/ux|visual|web)?\s*(designer|design specialist|art director)\b/i,
      /\b(senior|lead)?\s*(embroidery digitizer|digitizing specialist|vector artist|artwork specialist)\b/i,
      /\b(project manager|product manager|scrum master|team lead)\b/i,
      /\b(sales manager|business development manager|account executive|sales representative)\b/i,
      /\b(customer support|support specialist|client relations|support manager|representative)\b/i,
      /\b(human resources|hr manager|talent acquisition|recruiter)\b/i,
      /\b(doctor|physician|surgeon|dentist|consultant|specialist|therapist|nurse)\b/i,
      /\b(lawyer|attorney|legal counsel|advocate|solicitor)\b/i
    ];

    for (const pat of titlePatterns) {
      const match = combined.match(pat);
      if (match) {
        return formatPersonName(match[0]);
      }
    }

    // 2. Check widget headings / contact callouts (e.g. "Pitch Us", "Call Us", "Reach Out Anytime")
    if (/pitch\s+us|sales|partnership|collaborat|quote|inquir|rfp/i.test(combined)) {
      return "Business & Partnership Lead";
    }
    if (/call\s+us|customer\s+care|support|help|reach\s+out|assistance|24\/7/i.test(combined)) {
      return "Customer Support & Inquiries";
    }
    if (/visit\s+us|office|headquarters|location/i.test(combined)) {
      return "Corporate / Office Contact";
    }
    if (/join\s+our\s+team|career|recruitment|job|hiring/i.test(combined)) {
      return "Human Resources & Recruitment";
    }

    // 3. Department / Inbox inference from email username
    if (userPart) {
      if (/^sales/i.test(userPart)) return "Sales & Business Development";
      if (/^support|help|care/i.test(userPart)) return "Customer Support";
      if (/^info|contact|general|hello/i.test(userPart)) return "General Inquiries";
      if (/^hr|careers|jobs|recruitment/i.test(userPart)) return "Human Resources";
      if (/^billing|finance|accounts/i.test(userPart)) return "Finance & Billing";
      if (/^press|media|pr/i.test(userPart)) return "Media & Public Relations";
      if (/^tech|dev|engineering/i.test(userPart)) return "Technical Team";
      if (/^legal|compliance/i.test(userPart)) return "Legal & Compliance";
    }

    // 4. Site-specific domain context (e.g. Embroidery Digitizing, Graphic Design, Legal, etc.)
    if (/embroidery|digitiz/i.test(siteCategory)) {
      return "Digitizing & Customer Specialist";
    }
    if (/design|graphics/i.test(siteCategory)) {
      return "Design Specialist";
    }

    return "Contact Representative";
  }

  function extractLeads(designationFilter = "") {
    const results = [];
    const seen = new Set();
    const targetQuery = (designationFilter || "").trim();

    function matchesQuery(pos, ctx = "") {
      if (!targetQuery) return true;
      const combined = `${pos || ""} ${ctx || ""}`;
      return intelligentTextMatch(targetQuery, combined);
    }

    // Identify clean brand / site name
    const rawSiteName = location.hostname.replace(/^www\./i, "").split(".")[0];
    const ogSiteName = document.querySelector('meta[property="og:site_name"]')?.getAttribute("content");
    const logoEl = document.querySelector('.logo, [class*="logo"], [id*="logo"], .navbar-brand, .site-title');
    const logoAltOrText = logoEl ? (logoEl.getAttribute("alt") || cleanText(logoEl)) : "";
    const siteTitle = (document.title || "").trim();

    const candidateBrand = ogSiteName || logoAltOrText || siteTitle || rawSiteName;
    const cleanBrand = candidateBrand.split(/[-|–•:,]/)[0].trim().replace(/\.(com|site|org|net|io|in|co)$/i, "");
    const formattedSiteName = formatPersonName(cleanBrand || rawSiteName);

    const headerSelector = 'header, nav, [class*="header"]:not(html):not(body), [class*="topbar"]:not(html):not(body), [class*="top-bar"]:not(html):not(body), [class*="top_header"]:not(html):not(body), [class*="contact-info"]:not(html):not(body), [class*="contact_bar"]:not(html):not(body), [id*="header"]:not(html):not(body)';

    // Collect all emails across DOM (prioritizing header / contact areas)
    const pageEmails = new Set();
    const headerEmails = new Set();

    querySelectorAllDeep('a[href^="mailto:"]').forEach((a) => {
      const hrefMail = a.getAttribute("href").replace(/^mailto:/i, "").split("?")[0].trim();
      const textMail = cleanText(a);
      const textEmails = findEmails(textMail);
      const bestMail = textEmails[0] || hrefMail;
      if (bestMail && !/\.(png|jpg|jpeg|gif|svg)$/i.test(bestMail)) {
        const isHeader = a.closest(headerSelector) !== null;
        if (isHeader) headerEmails.add(bestMail);
        pageEmails.add(bestMail);
      }
    });

    // Collect all phones across DOM (prioritizing header / contact areas)
    const pagePhones = new Set();
    const headerPhones = new Set();

    querySelectorAllDeep('a[href^="tel:"]').forEach((a) => {
      const hrefTel = a.getAttribute("href").replace(/^tel:/i, "").split("?")[0].trim();
      const textTel = cleanText(a);
      const textPhones = findPhones(textTel);
      const bestTextPhone = textPhones[0] || (isValidPhone(textTel) ? textTel : "");

      const isHeader = a.closest(headerSelector) !== null;

      // Prioritize visible text phone displayed on screen
      if (bestTextPhone) {
        if (isHeader) headerPhones.add(bestTextPhone);
        pagePhones.add(bestTextPhone);
      }
      if (hrefTel && isValidPhone(hrefTel)) {
        if (isHeader && !bestTextPhone) headerPhones.add(hrefTel);
        pagePhones.add(hrefTel);
      }
    });

    const headerElements = querySelectorAllDeep(headerSelector);
    headerElements.forEach((el) => {
      if (/^(script|style|svg|noscript)$/i.test(el.tagName)) return;
      const txt = cleanText(el);
      findEmails(txt).forEach((e) => {
        headerEmails.add(e);
        pageEmails.add(e);
      });
      findPhones(txt).forEach((p) => {
        headerPhones.add(p);
        pagePhones.add(p);
      });
    });

    findEmails(document.body ? document.body.innerText : "").forEach((e) => pageEmails.add(e));
    if (document.documentElement) {
      findEmails(document.documentElement.outerHTML.replace(/<[^>]+>/g, " ")).forEach((e) => pageEmails.add(e));
    }

    findPhones(document.body ? document.body.innerText : "").forEach((p) => pagePhones.add(p));

    const pageEmailList = Array.from(pageEmails);
    const pagePhoneList = Array.from(pagePhones);
    const headerEmailList = Array.from(headerEmails);
    const headerPhoneList = Array.from(headerPhones);
    const pageAddressList = findAddresses();

    function addLead(name, phone, email, position, contextText = "", address = "") {
      name = (name || "").trim();
      phone = (phone || "").trim();
      email = (email || "").trim();
      position = (position || "").trim();
      address = (address || "").trim();

      // Clean placeholder / generic words
      if (/^(phone|email|contact|address|details|website|directions|share|save|call|open|closed|pitch us|call us|visit us|read more|view more|click here|submit|menu|home)$/i.test(name)) name = "";
      if (/^(phone|tel|call|contact)$/i.test(phone)) phone = "";
      if (/^(email|mailto|mail)$/i.test(email)) email = "";

      // If name is empty or domain name, infer a better name from email or site name
      if (!name || name.toLowerCase().includes(location.hostname.toLowerCase())) {
        if (email) {
          name = inferNameFromEmail(email, formattedSiteName);
        } else {
          name = formattedSiteName;
        }
      }

      // If position is empty, infer from context or email username
      if (!position) {
        position = inferRoleFromContext(email, contextText, contextText, document.title);
      }

      // If address is empty and page has addresses, attach the verified primary address
      if (!address && pageAddressList.length > 0) {
        address = pageAddressList[0];
      }

      // Must have at least a contact method (email or phone)
      if (!email && !phone) return;

      if (targetQuery && !matchesQuery(position, `${name} ${contextText}`)) {
        return;
      }

      // Enrich existing company lead if it already exists rather than duplicating with incomplete info
      if (name.toLowerCase() === formattedSiteName.toLowerCase()) {
        const existingCompany = results.find((r) => r.Name.toLowerCase() === formattedSiteName.toLowerCase());
        if (existingCompany) {
          if (!existingCompany.Email && email) existingCompany.Email = email;
          if (!existingCompany["Phone Number"] && phone) existingCompany["Phone Number"] = phone;
          if (!existingCompany.Address && address) existingCompany.Address = address;
          return;
        }
      }

      const key = `${name.toLowerCase()}|${phone}|${email.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);

      results.push({
        "Name": name,
        "Email": email,
        "Phone Number": phone,
        "Current Position/Role": position,
        "Address": address
      });
    }

    // Step 1: PRIMARY COMPANY LEAD (Top Priority if domain has contact info)
    const primaryEmail = headerEmailList[0] || pageEmailList[0] || "";
    const primaryPhone = headerPhoneList[0] || pagePhoneList[0] || "";
    if ((primaryEmail || primaryPhone) && !targetQuery) {
      const primaryRole = inferRoleFromContext(primaryEmail, document.title, "", document.title);
      addLead(
        formattedSiteName,
        primaryPhone,
        primaryEmail,
        primaryRole || "Company Contact",
        document.title,
        pageAddressList[0] || ""
      );
    }

    // Step 2: Google Maps / Local Search Listings
    if (location.host.includes("google.") && (location.pathname.includes("/maps") || location.href.includes("maps"))) {
      const cards = querySelectorAllDeep('div.Nv2pk, [role="feed"] > div, [role="article"], div[aria-label], a[href*="/maps/place/"]');
      cards.forEach((card) => {
        const fullText = cleanText(card);
        const nameEl = card.querySelector('.qBF1Pd, .fontHeadlineSmall, [aria-label], a[href*="/maps/place/"]');
        const name = nameEl ? (nameEl.getAttribute('aria-label') || cleanText(nameEl)) : "";

        const phones = findPhones(fullText);
        const phone = phones[0] || "";

        const emails = findEmails(fullText);
        const email = emails[0] || "";

        const cardAddrs = extractAddressesFromText(fullText);
        const address = cardAddrs[0] || "";

        let categoryOrTitle = "";
        const lines = fullText.split(/·|\n|•/).map((l) => l.trim()).filter(Boolean);
        for (const line of lines) {
          if (
            /\b(designer|studio|service|agency|store|company|consultant|developer|freelancer|architect|engineer|doctor|clinic|hospital|hotel|restaurant|shop|vendor|supplier)\b/i.test(line) &&
            line !== name &&
            !line.includes("Open") &&
            !line.includes("Closed")
          ) {
            categoryOrTitle = line;
            break;
          }
        }

        let roleStatus = "";
        for (const line of lines) {
          if (/\b(open|close|hours|owner|founder|manager|partner|verified|status)\b/i.test(line)) {
            roleStatus = line;
            break;
          }
        }

        let position = roleStatus;
        if (categoryOrTitle) {
          position = position ? `${position} (${categoryOrTitle})` : categoryOrTitle;
        }

        if (name || phone || email) {
          addLead(name, phone, email, position, fullText, address);
        }
      });

      if (results.length > 0) return results;
    }

    // Step 3: JSON-LD / Schema.org Microdata
    const scripts = querySelectorAllDeep('script[type="application/ld+json"]');
    scripts.forEach((script) => {
      try {
        let json = JSON.parse(script.textContent);
        if (!Array.isArray(json)) json = [json];

        const parseItem = (item) => {
          if (!item || typeof item !== "object") return;
          const type = (item["@type"] || "").toString();

          if (/person|organization|localbusiness|contactpoint|place|store|professionalservice/i.test(type)) {
            const name = item.name || item.legalName || (item.givenName ? `${item.givenName} ${item.familyName || ""}` : "");
            const phone = item.telephone || item.contactPoint?.telephone || "";
            const email = item.email || item.contactPoint?.email || "";
            const title = item.jobTitle || item.title || item.category || "";
            const org = item.worksFor?.name || item.memberOf?.name || item.roleName || item.subOrganization?.name || "";

            let address = "";
            if (item.address) {
              if (typeof item.address === "object") {
                address = [item.address.streetAddress, item.address.addressLocality, item.address.addressRegion, item.address.postalCode, item.address.addressCountry].filter(Boolean).join(", ");
              } else if (typeof item.address === "string") {
                address = item.address;
              }
            }

            let position = title;
            if (org) {
              position = position ? `${position} at ${org}` : org;
            }

            if (email || phone || name) {
              addLead(name, phone, email, position, JSON.stringify(item), address);
            }
          }

          if (item["@graph"] && Array.isArray(item["@graph"])) {
            item["@graph"].forEach(parseItem);
          }
        };

        json.forEach(parseItem);
      } catch (e) {}
    });

    // Step 4: Qualified Team & Person Cards (Strict validation to exclude empty service/blog cards)
    const personCardSelectors = [
      ".team-member", ".team-card", ".member-card", ".person", ".person-card",
      ".author-card", ".speaker-card", ".profile-card", ".employee-card",
      "[class*='team-member']", "[class*='team_member']", "[class*='team-item']",
      "[itemprop='employee']", "[itemprop='author']", "[itemprop='founder']",
      "[class*='author-box']", "[class*='speaker-box']", "[class*='doctor-card']",
      "[class*='agent-card']", "[class*='executive-card']"
    ];

    const personCards = querySelectorAllDeep(personCardSelectors.join(","))
      .filter((el) => {
        const txt = cleanText(el);
        return txt.length > 5 && txt.length < 1500;
      });

    personCards.forEach((card) => {
      const text = cleanText(card);

      const mailtoLink = card.querySelector('a[href^="mailto:"]');
      const email = mailtoLink ? mailtoLink.getAttribute('href').replace(/^mailto:/i, "").split("?")[0] : (findEmails(text)[0] || "");

      const telLink = card.querySelector('a[href^="tel:"]');
      const phone = telLink ? telLink.getAttribute('href').replace(/^tel:/i, "") : (findPhones(text)[0] || "");

      const nameEl = card.querySelector('h1, h2, h3, h4, h5, .name, [class*="name"], [itemprop="name"], b, strong');
      const name = nameEl ? cleanText(nameEl) : "";

      const desigEl = card.querySelector('.designation, .job-title, .title, .subtitle, [class*="designation"], [class*="title"], [class*="position"], [itemprop="jobTitle"]');
      let title = desigEl ? cleanText(desigEl) : "";

      // A person card must have a name AND at least an email or phone
      if (name && (email || phone)) {
        const cardAddrs = extractAddressesFromText(text);
        const address = cardAddrs[0] || pageAddressList[0] || "";
        addLead(name, phone || primaryPhone, email || primaryEmail, title || inferRoleFromContext(email, "", text, document.title), text, address);
      }
    });

    // Step 5: Departmental & Discovered Mailto Contacts
    if (!targetQuery) {
      const mailtoAnchors = querySelectorAllDeep('a[href^="mailto:"]');
      mailtoAnchors.forEach((a) => {
        const mail = a.getAttribute('href').replace(/^mailto:/i, "").split("?")[0].trim();
        if (!mail || /\.(png|jpg|jpeg|gif|svg)$/i.test(mail)) return;

        const container = a.closest('.elementor-widget, .wp-block, [class*="box"], [class*="card"], [class*="col"], [class*="contact"], [class*="widget"], [class*="info"], section, div') || a.parentElement;
        const containerText = container ? cleanText(container) : "";
        const localPhones = findPhones(containerText);
        const localHeadings = container ? querySelectorAllDeep('h1, h2, h3, h4, h5, h6, b, strong, .title', container).map(cleanText) : [];
        const heading = localHeadings.find((h) => h.length > 2 && h.length < 80 && !/^(email|phone|contact|address)$/i.test(h)) || "";
        const localAddrs = extractAddressesFromText(containerText);
        const addr = localAddrs[0] || pageAddressList[0] || "";

        const name = inferNameFromEmail(mail, formattedSiteName);
        const role = inferRoleFromContext(mail, heading, containerText, document.title);
        const phone = localPhones[0] || primaryPhone || "";

        addLead(name, phone, mail, role, containerText, addr);
      });

      // Ensure all collected emails exist in results
      pageEmailList.forEach((e) => {
        const existing = results.find((r) => r.Email && r.Email.toLowerCase() === e.toLowerCase());
        if (!existing) {
          const name = inferNameFromEmail(e, formattedSiteName);
          const role = inferRoleFromContext(e, "", "", document.title);
          addLead(name, primaryPhone, e, role, name, pageAddressList[0] || "");
        }
      });
    }

    // Step 6: Targeted query matches (when user filters by designation)
    if (targetQuery) {
      const candidateElements = querySelectorAllDeep('h1, h2, h3, h4, h5, h6, p, span, div, li, td, b, strong, a')
        .filter((el) => {
          const txt = cleanText(el);
          return txt.length > 2 && txt.length < 150 && matchesQuery(txt);
        });

      candidateElements.forEach((el) => {
        const matchingTitle = cleanText(el);
        const container = el.closest('tr, li, .card, .profile, [class*="member"], [class*="team"], [class*="person"], [class*="user"], article, section, div') || el.parentElement;
        if (!container) return;
        const containerText = cleanText(container);
        if (containerText.length > 3000) return;

        const nameEl = container.querySelector('h1, h2, h3, h4, .name, [class*="name"], strong, b') || el.previousElementSibling;
        const name = nameEl && nameEl !== el ? cleanText(nameEl) : (matchingTitle || formattedSiteName);
        const emails = findEmails(containerText);
        const phones = findPhones(containerText);
        const email = emails[0] || primaryEmail || "";
        const phone = phones[0] || primaryPhone || "";
        const addrs = extractAddressesFromText(containerText);
        const address = addrs[0] || pageAddressList[0] || "";

        if (name || email || phone) {
          addLead(name, phone, email, matchingTitle, containerText, address);
        }
      });
    }

    // Step 7: Sort so Primary Company Lead is first, followed by leads with Email & Phone
    results.sort((a, b) => {
      const aIsPrimary = a.Name.toLowerCase() === formattedSiteName.toLowerCase() && (!primaryEmail || a.Email.toLowerCase() === primaryEmail.toLowerCase());
      const bIsPrimary = b.Name.toLowerCase() === formattedSiteName.toLowerCase() && (!primaryEmail || b.Email.toLowerCase() === primaryEmail.toLowerCase());
      if (aIsPrimary && !bIsPrimary) return -1;
      if (!aIsPrimary && bIsPrimary) return 1;

      const aScore = (a.Email ? 2 : 0) + (a["Phone Number"] ? 1 : 0);
      const bScore = (b.Email ? 2 : 0) + (b["Phone Number"] ? 1 : 0);
      return bScore - aScore;
    });

    return results;
  }

  // ---------- Dynamic Auto-Scroll ----------

  async function autoScroll(maxDurationMs = 1200) {
    return new Promise((resolve) => {
      const distance = 500;
      const delay = 50;
      let totalScrolled = 0;
      const timer = setInterval(() => {
        const scrollHeight = document.body ? document.body.scrollHeight : 0;
        window.scrollBy(0, distance);
        totalScrolled += distance;
        if (totalScrolled >= scrollHeight || totalScrolled >= 6000) {
          clearInterval(timer);
          window.scrollTo(0, 0);
          setTimeout(resolve, 200);
        }
      }, delay);

      setTimeout(() => {
        clearInterval(timer);
        window.scrollTo(0, 0);
        resolve();
      }, maxDurationMs);
    });
  }

  // ---------- Element picker ----------

  let pickerState = null;

  function startPicker() {
    stopPicker();
    const overlay = document.createElement("div");
    overlay.id = "__scrapey_overlay";
    Object.assign(overlay.style, {
      position: "fixed",
      pointerEvents: "none",
      zIndex: 2147483647,
      background: "rgba(94, 234, 212, 0.28)",
      border: "2px solid #5EEAD4",
      borderRadius: "3px",
      transition: "all 60ms ease-out",
      top: "0px",
      left: "0px",
      width: "0px",
      height: "0px"
    });
    document.documentElement.appendChild(overlay);

    function onMove(e) {
      const el = e.target;
      if (!el || el === overlay) return;
      const r = el.getBoundingClientRect();
      overlay.style.top = r.top + "px";
      overlay.style.left = r.left + "px";
      overlay.style.width = r.width + "px";
      overlay.style.height = r.height + "px";
      pickerState.lastEl = el;
    }

    function onClick(e) {
      e.preventDefault();
      e.stopPropagation();
      const el = pickerState?.lastEl || e.target;
      const selector = cssPath(el);
      let matchCount = 0;
      try {
        matchCount = querySelectorAllDeep(selector).length;
      } catch (err) {
        matchCount = 1;
      }
      chrome.runtime.sendMessage({
        type: "ELEMENT_PICKED",
        selector,
        sample: cleanText(el).slice(0, 200),
        matchCount
      });
      stopPicker();
    }

    function onKey(e) {
      if (e.key === "Escape") stopPicker();
    }

    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    pickerState = { overlay, onMove, onClick, onKey, lastEl: null };
    document.body.style.cursor = "crosshair";
  }

  function stopPicker() {
    if (!pickerState) return;
    document.removeEventListener("mousemove", pickerState.onMove, true);
    document.removeEventListener("click", pickerState.onClick, true);
    document.removeEventListener("keydown", pickerState.onKey, true);
    pickerState.overlay.remove();
    document.body.style.cursor = "";
    pickerState = null;
  }

  window.ScrapeyContent = {
    extractTables,
    extractLinks,
    extractImages,
    extractMeta,
    extractBySelector,
    extractLeads,
    autoScroll,
    startPicker,
    stopPicker
  };
})();

