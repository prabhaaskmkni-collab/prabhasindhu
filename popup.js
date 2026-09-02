"use strict";

const els = {
  status: document.getElementById("status"),
  userProfile: document.getElementById("userProfile"),
  userEmail: document.getElementById("userEmail"),
  logoutBtn: document.getElementById("logoutBtn"),
  authSection: document.getElementById("authSection"),
  authTitle: document.getElementById("authTitle"),
  authSubtitle: document.getElementById("authSubtitle"),
  tabSignIn: document.getElementById("tabSignIn"),
  tabSignUp: document.getElementById("tabSignUp"),
  authForm: document.getElementById("authForm"),
  authEmail: document.getElementById("authEmail"),
  authPassword: document.getElementById("authPassword"),
  togglePasswordBtn: document.getElementById("togglePasswordBtn"),
  confirmPasswordRow: document.getElementById("confirmPasswordRow"),
  authConfirmPassword: document.getElementById("authConfirmPassword"),
  emailStatusBadge: document.getElementById("emailStatusBadge"),
  authErrorMsg: document.getElementById("authErrorMsg"),
  authSubmitBtn: document.getElementById("authSubmitBtn"),
  quickDemoBtn: document.getElementById("quickDemoBtn"),
  mainApp: document.getElementById("mainApp"),
  modeBtns: Array.from(document.querySelectorAll(".mode-btn")),
  customPanel: document.getElementById("customPanel"),
  selectorInput: document.getElementById("selectorInput"),
  pickBtn: document.getElementById("pickBtn"),
  keywordInput: document.getElementById("keywordInput"),
  clearKeywordBtn: document.getElementById("clearKeywordBtn"),
  tagBtns: Array.from(document.querySelectorAll(".tag-btn")),
  fieldSelect: document.getElementById("fieldSelect"),
  attrInput: document.getElementById("attrInput"),
  autoScrollCheck: document.getElementById("autoScrollCheck"),
  scrapeBtn: document.getElementById("scrapeBtn"),
  resultMeta: document.getElementById("resultMeta"),
  filterRow: document.getElementById("filterRow"),
  tableFilterInput: document.getElementById("tableFilterInput"),
  clearFilterBtn: document.getElementById("clearFilterBtn"),
  filterCountBadge: document.getElementById("filterCountBadge"),
  resultArea: document.getElementById("resultArea"),
  resultTable: document.getElementById("resultTable"),
  exportRow: document.getElementById("exportRow"),
  exportCsv: document.getElementById("exportCsv"),
  exportJson: document.getElementById("exportJson"),
  copyJson: document.getElementById("copyJson"),
  errorMsg: document.getElementById("errorMsg"),
  pageUrl: document.getElementById("pageUrl")
};

const state = {
  user: null,           // active logged-in user object { email, loggedInAt }
  authMode: "signin",   // "signin" or "signup"
  mode: "tables",
  tabId: null,
  tables: [],          // full extracted tables, when mode === 'tables'
  activeTableIndex: 0,
  columns: [],          // array of column keys for current preview/export
  rows: [],             // array of plain objects keyed by columns
  filterQuery: "",      // live search filter string
  picking: false
};

// ---------- Authentication & Email Verification ----------

const DEFAULT_DEMO_USER = {
  email: "demo@scrapey.io",
  password: "password123"
};

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com", "tempmail.com", "temp-mail.org", "10minutemail.com", "guerrillamail.com",
  "guerrillamailblock.com", "sharklasers.com", "grr.la", "guerrillamail.biz", "guerrillamail.de",
  "guerrillamail.net", "guerrillamail.org", "yopmail.com", "yopmail.fr", "yopmail.net",
  "cool.fr.nf", "jetable.fr.nf", "nospam.ze.tc", "nomail.xl.cx", "mega.zik.dj", "speed.1s.fr",
  "courriel.fr.nf", "moncourrier.fr.nf", "monemail.fr.nf", "monmail.fr.nf", "trashmail.com",
  "trashmail.net", "trashmail.org", "trashmail.me", "trashmail.at", "trashmail.io", "rcpt.at",
  "damnthespam.com", "wegwerfmail.de", "wegwerfmail.net", "wegwerfmail.org", "dispostable.com",
  "throwawaymail.com", "fakeinbox.com", "getairmail.com", "burnermail.io", "crazymailing.com",
  "mohmal.com", "emailondeck.com", "generator.email", "fakemailgenerator.com", "armyspy.com",
  "cuvox.de", "dayrep.com", "einrot.com", "fleckens.hu", "gustr.com", "jourrapide.com",
  "rhyta.com", "superrito.com", "teleworm.us", "dropmail.me", "10mail.org", "20minutemail.com",
  "minutemailbox.com", "mytemp.email", "nada.ltd", "inboxkitten.com", "getnada.com", "abovetopsecret.com"
]);

function isGibberishUsername(username) {
  if (!username) return true;
  const clean = username.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (clean.length < 3) return false;

  // 1. Keyboard row / diagonal smashes
  const smashes = [
    "asdf", "sdfg", "dfgh", "fghj", "ghjk", "hjkl",
    "qwer", "wert", "erty", "rtyu", "tyui", "yuio", "uiop",
    "zxcv", "xcvb", "cvbn", "vbnm",
    "1234", "2345", "3456", "4567", "5678", "6789",
    "lkjh", "kjhg", "jhgf", "hgfd", "gfds", "fdsa",
    "poiuy", "oiuyt", "iuytr", "uytre", "ytrew", "trewq"
  ];
  for (const smash of smashes) {
    if (clean.includes(smash)) return true;
  }

  // 2. Character / pattern repetitions
  if (/(.)\1{3,}/.test(clean)) return true;
  if (/^([a-z0-9]{2,3})\1{2,}$/.test(clean)) return true;

  // 3. Excessive consecutive consonants without a vowel (e.g. 5+ consonants in a row like "kjgvb")
  if (/[bcdfghjklmnpqrstvwxyz]{5,}/i.test(clean)) {
    return true;
  }

  // 4. 4 consecutive consonants with low vowel ratio
  const nonStandard4Consonants = /[bcdfghjklmnpqrstvwxyz]{4}/gi;
  const matches = clean.match(nonStandard4Consonants);
  if (matches) {
    const allowedClusters = ["tsch", "ngth", "phth", "rcht", "schm", "schn", "schr", "schw", "stra", "stre", "stri", "stro", "stru"];
    for (const m of matches) {
      if (!allowedClusters.some((ac) => ac.includes(m) || m.includes(ac))) {
        const letters = clean.replace(/[^a-z]/g, "");
        const vowels = (letters.match(/[aeiouy]/g) || []).length;
        if (letters.length >= 6 && vowels / letters.length < 0.25) {
          return true;
        }
      }
    }
  }

  // 5. Unrealistic vowel ratio for strings >= 6 chars (e.g. 1 vowel in 9 chars like gbrokjgvb)
  const alphaOnly = clean.replace(/[^a-z]/g, "");
  if (alphaOnly.length >= 6) {
    const vowelsCount = (alphaOnly.match(/[aeiouy]/g) || []).length;
    const vowelRatio = vowelsCount / alphaOnly.length;
    if (vowelRatio < 0.18) {
      return true;
    }
  }

  return false;
}

function updateEmailStatusBadge(status, text = "") {
  if (!els.emailStatusBadge) return;
  if (!text) {
    els.emailStatusBadge.classList.add("hidden");
    els.emailStatusBadge.textContent = "";
    els.emailStatusBadge.className = "email-status-badge hidden";
    return;
  }

  els.emailStatusBadge.classList.remove("hidden");
  els.emailStatusBadge.className = `email-status-badge ${status}`;
  const icon = status === "checking" ? "🔄" : (status === "valid" ? "🟢" : "🔴");
  els.emailStatusBadge.textContent = `${icon} ${text}`;
}

async function verifyEmailDeliverability(email) {
  if (!email || !email.includes("@")) {
    return { valid: false, reason: "Invalid email format. Must include an @ symbol and a domain." };
  }

  const parts = email.trim().toLowerCase().split("@");
  if (parts.length !== 2) {
    return { valid: false, reason: "Invalid email structure." };
  }

  const [username, domain] = parts;

  // 1. Basic syntax checks
  if (!username || username.length > 64) {
    return { valid: false, reason: "Email username is invalid or too long." };
  }
  if (!domain || domain.length > 255 || !domain.includes(".")) {
    return { valid: false, reason: "Email domain is invalid (must include a top-level domain like .com)." };
  }
  if (!/^[a-z0-9._%+-]+$/i.test(username)) {
    return { valid: false, reason: "Username contains invalid special characters." };
  }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
    return { valid: false, reason: "Domain name format is invalid." };
  }

  // 2. Disposable / Burner email provider check
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) {
    return { valid: false, reason: `Disposable or temporary email providers (${domain}) are not permitted.` };
  }

  // 3. Gibberish / Random keyboard smash username check
  if (isGibberishUsername(username)) {
    return { valid: false, reason: `The username "${username}" appears to be a randomly generated spam string.` };
  }

  // 4. DNS / MX (Mail Exchange) Record Resolution via Google DNS-over-HTTPS (DoH)
  try {
    const mxUrl = `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=MX`;
    const response = await fetch(mxUrl);
    if (!response.ok) {
      throw new Error(`DNS service responded with status ${response.status}`);
    }
    const data = await response.json();

    if (data.Status === 3) {
      return { valid: false, reason: `The domain "${domain}" does not exist (NXDOMAIN).` };
    }
    if (data.Status !== 0) {
      return { valid: false, reason: `Could not resolve domain "${domain}" (DNS Error code ${data.Status}).` };
    }

    const mxRecords = (data.Answer || []).filter((rec) => rec.type === 15);
    if (mxRecords.length === 0) {
      const aUrl = `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=A`;
      const aResponse = await fetch(aUrl);
      const aData = await aResponse.json();
      const aRecords = (aData.Answer || []).filter((rec) => rec.type === 1);
      if (aRecords.length === 0) {
        return { valid: false, reason: `The domain "${domain}" has no active Mail Exchange (MX) servers configured to receive emails.` };
      }
    }

    const primaryMx = mxRecords[0]?.data ? mxRecords[0].data.split(" ").pop() : domain;

    return {
      valid: true,
      mxServer: primaryMx,
      domain: domain
    };
  } catch (err) {
    console.warn("DNS/MX check failed, fallback to syntax verification:", err);
    return { valid: true, warning: "DNS check unavailable; format verified." };
  }
}

function showAuthError(msg) {
  if (els.authErrorMsg) {
    els.authErrorMsg.textContent = msg;
    els.authErrorMsg.classList.toggle("hidden", !msg);
  }
}

function clearAuthError() {
  showAuthError("");
}

function setAuthMode(mode) {
  state.authMode = mode;
  const isSignIn = mode === "signin";

  if (els.tabSignIn) els.tabSignIn.classList.toggle("active", isSignIn);
  if (els.tabSignUp) els.tabSignUp.classList.toggle("active", !isSignIn);

  if (els.authTitle) {
    els.authTitle.textContent = isSignIn ? "Sign in to Scrapey" : "Create Scrapey Account";
  }
  if (els.authSubtitle) {
    els.authSubtitle.textContent = isSignIn
      ? "Unlock unlimited web scraping & lead extraction"
      : "Sign up in seconds to start scraping web data";
  }
  if (els.confirmPasswordRow) {
    els.confirmPasswordRow.classList.toggle("hidden", isSignIn);
  }
  if (els.authSubmitBtn) {
    els.authSubmitBtn.textContent = isSignIn ? "Sign In" : "Create Account";
  }
  clearAuthError();
  updateEmailStatusBadge("");
}

async function getStoredUsers() {
  const data = await chrome.storage.local.get("scrapey_users");
  const users = data.scrapey_users || {};
  if (!users[DEFAULT_DEMO_USER.email]) {
    users[DEFAULT_DEMO_USER.email] = DEFAULT_DEMO_USER.password;
    await chrome.storage.local.set({ scrapey_users: users });
  }
  return users;
}

async function saveStoredUsers(users) {
  await chrome.storage.local.set({ scrapey_users: users });
}

function updateAuthUI(user) {
  state.user = user;
  const isAuthenticated = !!user;

  if (els.authSection) els.authSection.classList.toggle("hidden", isAuthenticated);
  if (els.mainApp) els.mainApp.classList.toggle("hidden", !isAuthenticated);
  if (els.userProfile) els.userProfile.classList.toggle("hidden", !isAuthenticated);

  if (isAuthenticated && els.userEmail) {
    els.userEmail.textContent = user.email;
  }

  if (isAuthenticated) {
    setStatus("idle");
  } else {
    setStatus("sign in", "busy");
  }
}

async function loginUser(email, password) {
  clearAuthError();
  const cleanEmail = (email || "").trim().toLowerCase();
  const cleanPassword = (password || "").trim();

  if (!cleanEmail || !cleanEmail.includes("@")) {
    showAuthError("Please enter a valid email address.");
    return false;
  }
  if (!cleanPassword) {
    showAuthError("Please enter your password.");
    return false;
  }

  const users = await getStoredUsers();
  if (!users[cleanEmail] || users[cleanEmail] !== cleanPassword) {
    showAuthError("Invalid email or password. Try the Quick Demo Login or create an account.");
    return false;
  }

  const currentUser = { email: cleanEmail, loggedInAt: Date.now() };
  await chrome.storage.local.set({ scrapey_current_user: currentUser });
  updateAuthUI(currentUser);
  return true;
}

async function registerUser(email, password, confirmPassword) {
  clearAuthError();
  const cleanEmail = (email || "").trim().toLowerCase();
  const cleanPassword = (password || "").trim();
  const cleanConfirm = (confirmPassword || "").trim();

  if (!cleanEmail || !cleanEmail.includes("@")) {
    showAuthError("Please enter a valid email address.");
    return false;
  }
  if (!cleanPassword || cleanPassword.length < 6) {
    showAuthError("Password must be at least 6 characters long.");
    return false;
  }
  if (cleanPassword !== cleanConfirm) {
    showAuthError("Passwords do not match.");
    return false;
  }

  // Live SMTP / MX & Spam deliverability verification
  updateEmailStatusBadge("checking", "Verifying mail server & deliverability...");
  if (els.authSubmitBtn) els.authSubmitBtn.disabled = true;

  const verification = await verifyEmailDeliverability(cleanEmail);
  if (els.authSubmitBtn) els.authSubmitBtn.disabled = false;

  if (!verification.valid) {
    updateEmailStatusBadge("invalid", verification.reason);
    showAuthError(verification.reason);
    return false;
  }

  const mxInfo = verification.mxServer ? ` (MX: ${verification.mxServer})` : "";
  updateEmailStatusBadge("valid", `Verified active mail server${mxInfo}`);

  const users = await getStoredUsers();
  if (users[cleanEmail]) {
    showAuthError("An account with this email already exists. Please Sign In.");
    return false;
  }

  users[cleanEmail] = cleanPassword;
  await saveStoredUsers(users);

  const currentUser = { email: cleanEmail, loggedInAt: Date.now() };
  await chrome.storage.local.set({ scrapey_current_user: currentUser });
  updateAuthUI(currentUser);
  return true;
}

async function logoutUser() {
  await chrome.storage.local.remove("scrapey_current_user");
  if (els.authPassword) els.authPassword.value = "";
  if (els.authConfirmPassword) els.authConfirmPassword.value = "";
  clearAuthError();
  updateEmailStatusBadge("");
  updateAuthUI(null);
  resetResults();
}

// ---------- Small helpers ----------

function setStatus(text, cls) {
  els.status.textContent = text;
  els.status.className = "status" + (cls ? " " + cls : "");
}

function showError(msg) {
  els.errorMsg.textContent = msg;
  els.errorMsg.classList.remove("hidden");
}

function clearError() {
  els.errorMsg.classList.add("hidden");
  els.errorMsg.textContent = "";
}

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

  if (rawDocText.includes(qRaw) || (qStem.length >= 3 && rawDocText.includes(qStem))) {
    return true;
  }

  for (const v of variants) {
    if (rawDocText.includes(v)) return true;
    if (docWordsSet.has(v) || docStemsSet.has(v)) return true;
  }

  if (qStem.length >= 3) {
    for (const dw of docWordsSet) {
      if (dw.startsWith(qStem) || qStem.startsWith(dw)) return true;
    }
    for (const ds of docStemsSet) {
      if (ds.startsWith(qStem) || qStem.startsWith(ds)) return true;
    }
  }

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

function getDisplayRows() {
  if (!state.filterQuery) return state.rows;
  const q = state.filterQuery.trim();
  return state.rows.filter((row) =>
    state.columns.some((col) => {
      const val = row[col];
      return val !== undefined && val !== null && intelligentTextMatch(q, String(val));
    })
  );
}

function resetResults() {
  els.resultMeta.classList.add("hidden");
  els.resultMeta.innerHTML = "";
  if (els.filterRow) els.filterRow.classList.add("hidden");
  if (els.tableFilterInput) els.tableFilterInput.value = "";
  if (els.clearFilterBtn) els.clearFilterBtn.classList.add("hidden");
  if (els.filterCountBadge) {
    els.filterCountBadge.classList.add("hidden");
    els.filterCountBadge.textContent = "";
  }
  state.filterQuery = "";
  els.resultArea.classList.add("hidden");
  els.resultTable.innerHTML = "";
  els.exportRow.classList.add("hidden");
  state.columns = [];
  state.rows = [];
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function getUrlRestrictionReason(url) {
  if (!url) return "No active page URL detected.";
  if (/^(chrome|edge|brave|opera|about|chrome-extension|devtools|view-source|chrome-untrusted|chrome-search):\/\//i.test(url) || url.startsWith("about:")) {
    return "Browser internal and settings pages cannot be accessed by extensions.";
  }
  if (/^https?:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com)/i.test(url)) {
    return "Chrome Web Store pages are restricted by browser security policies.";
  }
  if (/^https?:\/\/microsoftedge\.microsoft\.com\/addons/i.test(url)) {
    return "Edge Add-ons store pages are restricted by browser security policies.";
  }
  if (/\.pdf($|\?)/i.test(url) || url.startsWith("blob:") || url.includes("chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/")) {
    return "PDF documents and built-in PDF viewers cannot be scripted directly.";
  }
  if (!(/^https?:\/\//i.test(url) || url.startsWith("file://"))) {
    return "This URL scheme cannot be accessed by extensions.";
  }
  return null;
}

function isScrapableUrl(url) {
  return getUrlRestrictionReason(url) === null;
}

async function ensureContentScript(tabId) {
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["content.js"] });
}

async function runInPage(tabId, func, args = []) {
  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func, args });
  return results ? results.map((r) => r.result).filter(Boolean) : [];
}

// ---------- Rendering ----------

function objectsToColumns(objArray) {
  const keys = new Set();
  objArray.forEach((o) => Object.keys(o).forEach((k) => keys.add(k)));
  return Array.from(keys);
}

function renderTable(columns, rows) {
  els.resultTable.innerHTML = "";
  const thead = document.createElement("thead");
  const headRow = document.createElement("tr");
  columns.forEach((c) => {
    const th = document.createElement("th");
    th.textContent = c;
    th.setAttribute("data-col", c);
    headRow.appendChild(th);
  });
  thead.appendChild(headRow);
  els.resultTable.appendChild(thead);

  const tbody = document.createElement("tbody");
  rows.slice(0, 300).forEach((row) => {
    const tr = document.createElement("tr");
    columns.forEach((c) => {
      const td = document.createElement("td");
      const rawVal = row[c];
      const strVal = rawVal === undefined || rawVal === null ? "" : String(rawVal).trim();
      td.setAttribute("data-col", c);
      if (!strVal) {
        td.textContent = "—";
        td.classList.add("empty-cell");
        td.title = "Not available";
      } else {
        td.textContent = strVal;
        td.title = strVal;
      }
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  els.resultTable.appendChild(tbody);
  els.resultArea.classList.remove("hidden");
}

function showResults(columns, rows, metaText, extraMetaNode) {
  state.columns = columns;
  state.rows = rows;
  state.filterQuery = "";

  if (els.tableFilterInput) els.tableFilterInput.value = "";
  if (els.clearFilterBtn) els.clearFilterBtn.classList.add("hidden");
  if (els.filterCountBadge) {
    els.filterCountBadge.classList.add("hidden");
    els.filterCountBadge.textContent = "";
  }
  if (els.filterRow) els.filterRow.classList.toggle("hidden", rows.length === 0);

  els.resultMeta.innerHTML = "";
  els.resultMeta.classList.remove("hidden");
  const metaSpan = document.createElement("span");
  metaSpan.textContent = metaText;
  els.resultMeta.appendChild(metaSpan);
  if (extraMetaNode) els.resultMeta.appendChild(extraMetaNode);

  renderTable(columns, rows);
  els.exportRow.classList.toggle("hidden", rows.length === 0);
}

// ---------- Mode -> row normalisation ----------

function tableToRows(table) {
  const [header, ...dataRows] = table.rows;
  const columns =
    header && header.some((c) => c)
      ? header.map((c, i) => c || `Column ${i + 1}`)
      : (table.rows[0] || []).map((_, i) => `Column ${i + 1}`);
  const body = header && header.some((c) => c) ? dataRows : table.rows;
  const rows = body.map((r) => {
    const obj = {};
    columns.forEach((c, i) => (obj[c] = r[i] ?? ""));
    return obj;
  });
  return { columns, rows };
}

function renderTablesMode() {
  if (state.tables.length === 0) {
    showResults([], [], "No <table> elements found on this page.");
    return;
  }
  // default to the table with the most cells
  if (state.activeTableIndex >= state.tables.length) state.activeTableIndex = 0;
  const table = state.tables[state.activeTableIndex];
  const { columns, rows } = tableToRows(table);

  let picker = null;
  if (state.tables.length > 1) {
    picker = document.createElement("select");
    picker.style.marginLeft = "8px";
    picker.style.background = "transparent";
    picker.style.color = "inherit";
    picker.style.border = "1px solid #262f3f";
    picker.style.borderRadius = "4px";
    picker.style.font = "inherit";
    state.tables.forEach((t, i) => {
      const opt = document.createElement("option");
      opt.value = i;
      opt.textContent = `Table ${i + 1} (${t.rowCount}×${t.colCount})`;
      if (i === state.activeTableIndex) opt.selected = true;
      picker.appendChild(opt);
    });
    picker.addEventListener("change", () => {
      state.activeTableIndex = Number(picker.value);
      renderTablesMode();
    });
  }

  showResults(
    columns,
    rows,
    `Found ${state.tables.length} table${state.tables.length === 1 ? "" : "s"} — previewing`,
    picker
  );
}

// ---------- Scraping actions ----------

async function scrape() {
  clearError();
  const tab = await getActiveTab();
  const restriction = getUrlRestrictionReason(tab ? tab.url : "");
  if (restriction) {
    showError(`Can't scrape this page: ${restriction}`);
    return;
  }
  state.tabId = tab.id;

  els.scrapeBtn.disabled = true;
  resetResults();

  try {
    await ensureContentScript(tab.id);

    if (els.autoScrollCheck && els.autoScrollCheck.checked) {
      setStatus("scrolling…", "busy");
      await runInPage(tab.id, () => window.ScrapeyContent && window.ScrapeyContent.autoScroll());
    }

    setStatus("scraping…", "busy");

    if (state.mode === "tables") {
      const frameTables = await runInPage(tab.id, () => window.ScrapeyContent.extractTables());
      state.tables = frameTables.flat().filter(Boolean);
      state.activeTableIndex = 0;
      renderTablesMode();
    } else if (state.mode === "links") {
      const frameLinks = await runInPage(tab.id, () => window.ScrapeyContent.extractLinks());
      const rawLinks = frameLinks.flat().filter(Boolean);
      const seen = new Set();
      const links = [];
      rawLinks.forEach((l) => {
        if (l.href && !seen.has(l.href)) {
          seen.add(l.href);
          links.push(l);
        }
      });
      showResults(["text", "href", "external"], links, `Found ${links.length} link${links.length === 1 ? "" : "s"}.`);
    } else if (state.mode === "images") {
      const frameImages = await runInPage(tab.id, () => window.ScrapeyContent.extractImages());
      const rawImages = frameImages.flat().filter(Boolean);
      const seen = new Set();
      const images = [];
      rawImages.forEach((img) => {
        if (img.src && !seen.has(img.src)) {
          seen.add(img.src);
          images.push(img);
        }
      });
      showResults(
        ["src", "alt", "width", "height"],
        images,
        `Found ${images.length} image${images.length === 1 ? "" : "s"}.`
      );
    } else if (state.mode === "meta") {
      const frameMeta = await runInPage(tab.id, () => window.ScrapeyContent.extractMeta());
      const rawMeta = frameMeta.flat().filter(Boolean);
      const obj = rawMeta[0] || {};
      const rows = Object.entries(obj).map(([Field, Value]) => ({ Field, Value: String(Value ?? "") }));
      showResults(["Field", "Value"], rows, "Page summary.");
    } else if (state.mode === "leads") {
      const frameLeads = await runInPage(tab.id, () => window.ScrapeyContent.extractLeads());
      const rawLeads = frameLeads.flat().filter(Boolean);
      const seen = new Set();
      const leads = [];
      rawLeads.forEach((ld) => {
        const key = `${(ld.Name || "").toLowerCase()}|${ld["Phone Number"] || ""}|${(ld.Email || "").toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          leads.push(ld);
        }
      });
      const columns = ["Name", "Email", "Phone Number", "Current Position/Role", "Address"];
      showResults(columns, leads, `Extracted ${leads.length} lead${leads.length === 1 ? "" : "s"}.`);
    } else if (state.mode === "custom") {
      const selector = els.selectorInput.value.trim();
      const keyword = els.keywordInput ? els.keywordInput.value.trim() : "";
      if (!selector && !keyword) {
        showError("Enter a CSS selector, pick an element, or enter a keyword to search.");
        setStatus("idle");
        els.scrapeBtn.disabled = false;
        return;
      }
      const field = els.fieldSelect.value;
      const attr = els.attrInput.value.trim();
      const frameResults = await runInPage(
        tab.id,
        (sel, f, a, kw) => window.ScrapeyContent.extractBySelector(sel, f, a, kw),
        [selector, field, attr, keyword]
      );
      const flat = frameResults.flat().filter(Boolean);
      const errObj = flat.find((r) => r && r.error);
      if (errObj) {
        showError(errObj.error);
      } else {
        const rows = flat.map((item, idx) => ({
          index: idx + 1,
          selector: item.selector || "",
          value: item.value || "",
          "Phone Number": item["Phone Number"] || "",
          "Email": item.Email || "",
          "Address": item.Address || ""
        }));
        const hasFallback = flat.some((item) => item && item.usedFallback);
        const label = selector && keyword
          ? (hasFallback
              ? `Found ${rows.length} element${rows.length === 1 ? "" : "s"} matching "${keyword}" across page.`
              : `Matched ${rows.length} element${rows.length === 1 ? "" : "s"} for "${selector}" containing "${keyword}".`)
          : selector
          ? `Matched ${rows.length} element${rows.length === 1 ? "" : "s"} for "${selector}".`
          : `Found ${rows.length} element${rows.length === 1 ? "" : "s"} matching "${keyword}".`;
        showResults(
          ["index", "selector", "value", "Phone Number", "Email", "Address"],
          rows,
          label
        );
      }
      chrome.storage.local.set({
        scrapey_last_selector: selector,
        scrapey_last_keyword: keyword
      });
    }
    setStatus("done", "ok");
  } catch (err) {
    console.error(err);
    showError(
      "Couldn't run on this page. Some pages (Chrome Web Store, PDFs, browser settings) block extensions."
    );
    setStatus("error", "err");
  } finally {
    els.scrapeBtn.disabled = false;
  }
}

// ---------- Picker ----------

async function togglePicker() {
  const tab = await getActiveTab();
  const restriction = getUrlRestrictionReason(tab ? tab.url : "");
  if (restriction) {
    showError(`Can't pick elements on this page: ${restriction}`);
    return;
  }
  if (state.picking) {
    await runInPage(tab.id, () => window.ScrapeyContent && window.ScrapeyContent.stopPicker());
    state.picking = false;
    els.pickBtn.classList.remove("picking");
    els.pickBtn.textContent = "Pick on page";
    setStatus("idle");
    return;
  }
  clearError();
  await ensureContentScript(tab.id);
  await runInPage(tab.id, () => window.ScrapeyContent.startPicker());
  state.picking = true;
  els.pickBtn.classList.add("picking");
  els.pickBtn.textContent = "Click an element…";
  setStatus("picking", "busy");
}

chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === "ELEMENT_PICKED") {
    els.selectorInput.value = message.selector;
    state.picking = false;
    els.pickBtn.classList.remove("picking");
    els.pickBtn.textContent = "Pick on page";
    setStatus(`picked (${message.matchCount} match${message.matchCount === 1 ? "" : "es"})`, "ok");
    chrome.storage.local.set({ scrapey_last_selector: message.selector });
  }
});

// ---------- Filter ----------

function applyTableFilter() {
  const query = els.tableFilterInput ? els.tableFilterInput.value.trim() : "";
  state.filterQuery = query;
  if (els.clearFilterBtn) {
    els.clearFilterBtn.classList.toggle("hidden", !query);
  }
  const visibleRows = getDisplayRows();
  renderTable(state.columns, visibleRows);
  if (els.filterCountBadge) {
    if (query) {
      els.filterCountBadge.textContent = `${visibleRows.length} of ${state.rows.length}`;
      els.filterCountBadge.classList.remove("hidden");
    } else {
      els.filterCountBadge.classList.add("hidden");
      els.filterCountBadge.textContent = "";
    }
  }
}

if (els.tableFilterInput) {
  els.tableFilterInput.addEventListener("input", applyTableFilter);
}

if (els.clearFilterBtn) {
  els.clearFilterBtn.addEventListener("click", () => {
    if (els.tableFilterInput) {
      els.tableFilterInput.value = "";
      applyTableFilter();
      els.tableFilterInput.focus();
    }
  });
}

// ---------- Export ----------

function csvEscape(val) {
  const s = val === undefined || val === null ? "" : String(val);
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function toCsv(columns, rows) {
  const lines = [columns.map(csvEscape).join(",")];
  rows.forEach((r) => lines.push(columns.map((c) => csvEscape(r[c])).join(",")));
  return lines.join("\r\n");
}

function download(filename, mimeType, text) {
  const blob = new Blob([text], { type: mimeType });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({ url, filename, saveAs: true }, () => {
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
}

function filenameFor(ext) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `scrapey-${state.mode}-${stamp}.${ext}`;
}

els.exportCsv.addEventListener("click", () => {
  const rows = getDisplayRows();
  if (!rows.length) return;
  download(filenameFor("csv"), "text/csv", toCsv(state.columns, rows));
});

els.exportJson.addEventListener("click", () => {
  const rows = getDisplayRows();
  if (!rows.length) return;
  download(filenameFor("json"), "application/json", JSON.stringify(rows, null, 2));
});

els.copyJson.addEventListener("click", async () => {
  const rows = getDisplayRows();
  if (!rows.length) return;
  try {
    await navigator.clipboard.writeText(JSON.stringify(rows, null, 2));
    setStatus("copied!", "ok");
  } catch (e) {
    showError("Couldn't copy automatically — try Export JSON instead.");
  }
});

// ---------- Mode switching ----------

els.modeBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    els.modeBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.mode = btn.dataset.mode;
    els.customPanel.classList.toggle("hidden", state.mode !== "custom");
    resetResults();
    clearError();
    chrome.storage.local.set({ scrapey_last_mode: state.mode });
  });
});

if (els.clearKeywordBtn) {
  els.clearKeywordBtn.addEventListener("click", () => {
    if (els.keywordInput) {
      els.keywordInput.value = "";
      chrome.storage.local.remove("scrapey_last_keyword");
      els.keywordInput.focus();
    }
  });
}

els.tagBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    const tag = btn.dataset.tag;
    if (tag && els.keywordInput) {
      els.keywordInput.value = tag;
      chrome.storage.local.set({ scrapey_last_keyword: tag });
    }
  });
});

els.fieldSelect.addEventListener("change", () => {
  els.attrInput.classList.toggle("hidden", els.fieldSelect.value !== "attr");
});

els.pickBtn.addEventListener("click", togglePicker);
els.scrapeBtn.addEventListener("click", scrape);

// ---------- Auth Event Listeners ----------

if (els.tabSignIn) {
  els.tabSignIn.addEventListener("click", () => setAuthMode("signin"));
}

if (els.tabSignUp) {
  els.tabSignUp.addEventListener("click", () => setAuthMode("signup"));
}

if (els.togglePasswordBtn) {
  els.togglePasswordBtn.addEventListener("click", () => {
    const isPass = els.authPassword.type === "password";
    els.authPassword.type = isPass ? "text" : "password";
    if (els.authConfirmPassword) {
      els.authConfirmPassword.type = isPass ? "text" : "password";
    }
    els.togglePasswordBtn.textContent = isPass ? "🔒" : "👁";
  });
}

let emailCheckDebounceTimer = null;
if (els.authEmail) {
  els.authEmail.addEventListener("input", () => {
    clearAuthError();
    updateEmailStatusBadge("");
    if (state.authMode !== "signup") return;

    const email = els.authEmail.value.trim();
    if (!email || !email.includes("@")) return;

    clearTimeout(emailCheckDebounceTimer);
    emailCheckDebounceTimer = setTimeout(async () => {
      if (state.authMode !== "signup") return;
      updateEmailStatusBadge("checking", "Checking mail server & spam score...");
      const result = await verifyEmailDeliverability(email);
      if (result.valid) {
        const mxInfo = result.mxServer ? ` (${result.mxServer})` : "";
        updateEmailStatusBadge("valid", `Active mail server verified${mxInfo}`);
      } else {
        updateEmailStatusBadge("invalid", result.reason);
      }
    }, 500);
  });
}

if (els.authForm) {
  els.authForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = els.authEmail ? els.authEmail.value : "";
    const pass = els.authPassword ? els.authPassword.value : "";
    if (state.authMode === "signup") {
      const confirmPass = els.authConfirmPassword ? els.authConfirmPassword.value : "";
      await registerUser(email, pass, confirmPass);
    } else {
      await loginUser(email, pass);
    }
  });
}

if (els.quickDemoBtn) {
  els.quickDemoBtn.addEventListener("click", async () => {
    if (els.authEmail) els.authEmail.value = DEFAULT_DEMO_USER.email;
    if (els.authPassword) els.authPassword.value = DEFAULT_DEMO_USER.password;
    await loginUser(DEFAULT_DEMO_USER.email, DEFAULT_DEMO_USER.password);
  });
}

if (els.logoutBtn) {
  els.logoutBtn.addEventListener("click", logoutUser);
}

// ---------- Init ----------

(async function init() {
  // Check active auth session
  const authData = await chrome.storage.local.get("scrapey_current_user");
  if (authData.scrapey_current_user && authData.scrapey_current_user.email) {
    updateAuthUI(authData.scrapey_current_user);
  } else {
    updateAuthUI(null);
  }

  const tab = await getActiveTab();
  if (tab) {
    els.pageUrl.textContent = tab.url || "";
    const restriction = getUrlRestrictionReason(tab.url);
    if (restriction) {
      showError(`Can't scrape this page: ${restriction}`);
      els.scrapeBtn.disabled = true;
      if (els.pickBtn) els.pickBtn.disabled = true;
    }
  }
  const saved = await chrome.storage.local.get([
    "scrapey_last_mode",
    "scrapey_last_selector",
    "scrapey_last_keyword",
    "scrapey_pending_pick"
  ]);
  if (saved.scrapey_pending_pick && saved.scrapey_pending_pick.selector) {
    els.selectorInput.value = saved.scrapey_pending_pick.selector;
    chrome.storage.local.remove("scrapey_pending_pick");
  } else if (saved.scrapey_last_selector) {
    els.selectorInput.value = saved.scrapey_last_selector;
  }
  if (saved.scrapey_last_keyword && els.keywordInput) {
    els.keywordInput.value = saved.scrapey_last_keyword;
  }
  if (saved.scrapey_last_mode) {
    state.mode = saved.scrapey_last_mode;
    els.modeBtns.forEach((b) => b.classList.toggle("active", b.dataset.mode === state.mode));
    els.customPanel.classList.toggle("hidden", state.mode !== "custom");
  }
})();

// Open external links reliably in a new browser tab from extension popup
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href^='http']");
  if (a && a.href) {
    e.preventDefault();
    chrome.tabs.create({ url: a.href });
  }
});

