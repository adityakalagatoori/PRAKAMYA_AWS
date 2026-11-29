// Walks every screen in headless Chrome for each translated language and lists any English or
// Devanagari left over, plus sideways overflow. Local web/ files are served under the live origin
// (nothing is uploaded); set LIVE=1 to test the deployed files instead.
// Usage: SITE_URL=https://.../ node scripts/e2e_i18n.mjs [width] [langs, e.g. te,ta]
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = process.env.SITE_URL;
if (!SITE) { console.error("Set SITE_URL to the https address of the site"); process.exit(2); }
const ORIGIN = new URL(SITE).origin;
const WEB = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
const OUT = join(tmpdir(), "saathi-i18n");
mkdirSync(OUT, { recursive: true });
const WIDTH = Number(process.argv[2] || 390);
const LANGS = (process.argv[3] || "te,ta,kn,bn,ml,gu").split(",");
const PORT = Number(process.env.CDP_PORT || 9541);
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json" };

const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), "saathi-chrome-"))}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(300);
  try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* not up */ }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const waiting = new Map();
const problems = [];
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") problems.push("exception: " + m.params.exceptionDetails.exception?.description);
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error") problems.push("log: " + m.params.entry.text + " " + (m.params.entry.url || ""));
  if (m.method === "Fetch.requestPaused") {
    const { requestId, request } = m.params;
    const path = decodeURIComponent(new URL(request.url).pathname).slice(1) || "index.html";
    const file = join(WEB, path);
    if (path.includes("..") || !existsSync(file)) { send("Fetch.continueRequest", { requestId }); return; }
    send("Fetch.fulfillRequest", { requestId, responseCode: 200,
      responseHeaders: [{ name: "Content-Type", value: TYPES[extname(file)] || "application/octet-stream" }],
      body: readFileSync(file).toString("base64") });
  }
};
const js = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
  return r.result.result.value;
};
const waitFor = async (expression, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await js(expression)) return true; await sleep(200); }
  return false;
};
const pause = 250;
const click = async (id) => { await js(`document.getElementById(${JSON.stringify(id)}).click()`); await sleep(pause); };
const run = async (code) => { await js(`(()=>{${code}})()`); await sleep(pause); };
const setLang = (code) => run(`const s=document.getElementById('lang-select');s.value='${code}';s.dispatchEvent(new Event('change'));`);
const shot = async (name) => {
  await sleep(400);
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  writeFileSync(join(OUT, `${name}-${WIDTH}.png`), Buffer.from(r.result.data, "base64"));
};

// Strings still containing English words or Devanagari. Excluded: the selector, hidden Hindi
// blocks, official quotes/clauses (translate=no), what the user typed, and web addresses.
const SCAN = `(() => {
  const skip = (n) => n.closest("#lang-select, .i18n-hi, [translate=no], script, noscript, textarea, style, blockquote");
  const allowed = /https?:\\/\\/\\S+|[\\w.-]+\\.(gov\\.in|nic\\.in|in|example|com|org)\\b\\S*|\\b(Rs|OTP|PIN|UPI|APK|QR|PDF|AWS|SMS|CAG|SECC|ULB|TVC|BPL|SDM|EWS|LIG|MIG|SC|ST|OBC|LPG|ID|KISAN|PM|WhatsApp|JavaScript|Aadhaar|PAN|SVANidhi|cybercrime)\\b/g;
  const bad = (v) => /[\\u0900-\\u0963\\u0966-\\u097F]/.test(v) || /[A-Za-z]{3,}/.test(v.replace(allowed, ""));
  const found = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (!skip(n.parentElement) && bad(n.nodeValue)) found.push(n.nodeValue.replace(/\\s+/g, " ").trim());
  }
  document.querySelectorAll("[aria-label],[title],[placeholder],[alt],optgroup[label]").forEach((el) => {
    if (skip(el)) return;
    for (const a of ["aria-label", "title", "placeholder", "alt", "label"]) {
      const v = el.getAttribute(a);
      if (v && bad(v)) found.push(v.replace(/\\s+/g, " ").trim());
    }
  });
  if (bad(document.title)) found.push(document.title);
  return found;
})()`;

const results = {};
let lang;
const scan = async (screen) => {
  await sleep(pause);
  const found = await js(SCAN);
  const over = await js("document.documentElement.scrollWidth - document.documentElement.clientWidth");
  const r = results[lang];
  r.screens++;
  found.forEach((s) => { r.leftover[s] = r.leftover[s] || screen; });
  if (over > 0) {
    const wide = await js(`(()=>{const w=document.documentElement.clientWidth;return [...document.querySelectorAll('body *')].filter(e=>e.offsetParent&&e.getBoundingClientRect().right>w+1&&![...e.children].some(c=>c.getBoundingClientRect().right>w+1)).slice(0,3).map(e=>e.tagName+'.'+String(e.className.baseVal??e.className).slice(0,40)+' r='+Math.round(e.getBoundingClientRect().right));})()`);
    r.overflow.push(`${screen}: ${over}px ${wide.join(", ")}`);
  }
};

const load = async () => {
  await send("Page.navigate", { url: SITE });
  await waitFor("document.readyState === 'complete' && !!window.applyBi && !!document.querySelector('.saaf-switch')");
  await waitFor("!document.getElementById('freshness').hidden", 10000);
  await setLang(lang);
  await waitFor("!window.saathiI18n || window.saathiI18n.ready()", 5000);
};

try {
  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable"); await send("Network.enable"); await send("DOM.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  if (!process.env.LIVE) await send("Fetch.enable", { patterns: [{ urlPattern: ORIGIN + "/*" }] });
  await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 840, deviceScaleFactor: 1, mobile: WIDTH < 700 });
  const good = join(OUT, "saved.json"), bad = join(OUT, "bad.json");
  writeFileSync(good, JSON.stringify({ app: "sarkari-saathi", version: 1, made_on: "2026-11-01", income_included: false, documents_held: [],
    results: [{ id: "pm-kisan", tag: "not_eligible", status: "confirmed" }, { id: "old-scheme", tag: "likely", status: "to_verify" }] }));
  writeFileSync(bad, "not json");
  const upload = async (file) => {
    const doc = await send("DOM.getDocument");
    const node = await send("DOM.querySelector", { nodeId: doc.result.root.nodeId, selector: "#file-load" });
    await send("DOM.setFileInputFiles", { nodeId: node.result.nodeId, files: [file] });
    await sleep(700);
  };

  for (lang of LANGS) {
    results[lang] = { screens: 0, leftover: {}, overflow: [] };
    await load();
    await scan("landing"); await shot(`${lang}-landing`);
    await click("start-profile"); await scan("consent");
    await click("consent-continue"); await click("see-results"); await scan("profile with income error");
    await run("const i=document.getElementById('age');i.value='500';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));document.getElementById('see-results').click();");
    await scan("profile with age error");
    await run("const i=document.getElementById('age');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}));");

    await click("guided-start");
    for (let q = 0; q < 8; q++) {
      await scan(`guided q${q + 1}`);
      if (q === 1) { await shot(`${lang}-guided`); await run("document.querySelector('.yatra-back').click()"); await run("document.querySelectorAll('.yatra-btn')[13].click()"); }
      const pick = [13, 2, 1, 1, 0, 0, 0, 0][q];
      await run(`document.querySelectorAll('.yatra-btn')[${pick}].click()`);
    }
    await waitFor("document.querySelectorAll('.scheme-card').length > 0");
    await run("document.querySelectorAll('details').forEach(d => d.open = true)");
    await scan("results: schemes"); await shot(`${lang}-results`);

    await click("tab-cliffs"); await scan("income tab");
    await run("const n=document.getElementById('income-number');n.value='300000';n.dispatchEvent(new Event('input',{bubbles:true}));");
    await sleep(1500); await scan("income what-if");
    await click("income-apply"); await sleep(1500); await scan("income applied");
    await click("tab-compare"); await run("document.querySelector('.cmp-btn').click()"); await scan("compare: nothing picked");
    for (const [a, b] of [[1, 2], [1, 8]]) {
      await run(`const a=document.getElementById('cmp-a'),b=document.getElementById('cmp-b');a.selectedIndex=${a};b.selectedIndex=${b};document.querySelector('.cmp-btn').click();`);
      await waitFor("!!document.querySelector('.cmp-table')"); await sleep(500);
      await scan("compare result");
    }
    await click("tab-dastavez"); await run("const c=document.querySelector('.dc-tick input'); if (c) c.click();"); await scan("documents tab");
    await click("tab-naksha"); await run("const s=document.getElementById('naksha-state');s.value='MH';s.dispatchEvent(new Event('change'));");
    await sleep(1000); await scan("state tab");
    await click("tab-saaf"); await run("document.querySelectorAll('.saaf-switch').forEach(b => b.click()); document.querySelector('.saaf-action').click()");
    await sleep(800); await scan("display settings");
    await run("document.querySelectorAll('.saaf-switch').forEach(b => b.click())");
    await scan("display settings off");

    await click("tab-schemes");
    await upload(good); await scan("loaded file diff");
    await upload(bad); await scan("bad file error");
    await click("btn-export"); await scan("export sheet"); await shot(`${lang}-export`);
    await click("export-back");
    await run("window.print = () => {}"); await click("btn-print"); await scan("printed checklist");
    await run("const d=document.createElement('div');d.id='lang-probe';document.body.appendChild(d);window.reminderButton(d,{id:'x',name_en:'PM-KISAN',name_hi:'क',window_open:'2027-01-01'});const e=document.createElement('div');d.appendChild(e);window.reminderButton(e,{id:'y'});");
    await scan("reminder buttons");
    await run("document.getElementById('lang-probe').remove()");
    await click("new-search"); await scan("profile after new search");

    // Switching away and back keeps the place and restores the text.
    await setLang("en");
    const english = await js("document.querySelector('#screen-profile h2, #screen-profile h1').textContent");
    await setLang(lang); await sleep(pause);
    results[lang].switchKeepsScreen = await js("!document.getElementById('screen-profile').hidden");
    results[lang].englishRestored = english;
    results[lang].translatedHeading = await js("document.querySelector('#screen-profile h2, #screen-profile h1').textContent");

    await load();
    await click("open-scam"); await waitFor("document.querySelectorAll('#scam-sample option').length > 20");
    await scan("message check");
    await click("scam-check"); await scan("message check: empty");
    const count = await js("document.querySelectorAll('#scam-sample option').length");
    for (let i = 1; i < count; i++) {
      await run(`const s=document.getElementById('scam-sample');s.selectedIndex=${i};s.dispatchEvent(new Event('change'));document.getElementById('scam-check').click();`);
      await waitFor("!!document.querySelector('.scam-banner')", 8000); await sleep(150);
      await scan(`message check: sample ${i}`);
      if (i === 1) await shot(`${lang}-scam`);
    }
    results[lang].spoken = await js("window.buildSunaoScript([{tag:'check_documents',name_hi:'क',name_en:'PM-KISAN',status:'confirmed',missing_documents:[{name_hi:'ख',name_en:'Land ownership record'}]}])");
    results[lang].locale = await js("window.uiLocale()");

    const r = results[lang];
    const left = Object.keys(r.leftover);
    console.log(`${lang}: screens=${r.screens} leftover=${left.length} overflow=${r.overflow.length} switchKeepsScreen=${r.switchKeepsScreen} locale=${r.locale}`);
    console.log(`  heading: en=${r.englishRestored} | ${lang}=${r.translatedHeading}`);
    console.log(`  spoken: ${r.spoken}`);
    left.slice(0, Number(process.env.SHOW || 15)).forEach((s) => console.log("  left:", JSON.stringify(s)));
    [...new Set(r.overflow)].slice(0, 8).forEach((s) => console.log("  overflow:", s));
  }
  writeFileSync(join(OUT, "leftover.json"), JSON.stringify(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, Object.keys(v.leftover)])), null, 1));
} catch (error) {
  console.log("E2E ERROR:", error.message);
  problems.push(error.message);
} finally {
  console.log("browser errors:", problems.length ? problems.slice(0, 8) : "none");
  console.log("output:", OUT);
  ws.close();
  chrome.kill();
}
