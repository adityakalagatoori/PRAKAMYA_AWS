// Language check: walks every screen in headless Chrome and counts Devanagari left in English mode.
// The local web/ files are served under the live HTTPS origin (nothing is uploaded), so the real
// API accepts the calls. Usage: SITE_URL=https://.../index.html node scripts/e2e_lang.mjs [width]
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = process.env.SITE_URL;
if (!SITE) { console.error("Set SITE_URL to the https .../index.html address"); process.exit(2); }
const ORIGIN = new URL(SITE).origin;
const WEB = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
const OUT = join(tmpdir(), "saathi-lang");
mkdirSync(OUT, { recursive: true });
const WIDTH = Number(process.argv[2] || 1280);
const PORT = 9533;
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
// "lang-xx" picks a language in the selector; anything else is a click.
const click = async (id) => {
  await js(id.startsWith("lang-")
    ? `(()=>{const s=document.getElementById('lang-select');s.value=${JSON.stringify(id.slice(5))};s.dispatchEvent(new Event('change'));})()`
    : `document.getElementById(${JSON.stringify(id)}).click()`);
  await sleep(150);
};
const report = (label, value) => console.log(label.padEnd(40), JSON.stringify(value));
const shot = async (name) => {
  await sleep(500);
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  writeFileSync(join(OUT, `${name}-${WIDTH}.png`), Buffer.from(r.result.data, "base64"));
};

// Every text node and label in the document, hidden screens included. Excluded on purpose:
// the Hindi toggle button, .i18n-hi blocks (CSS hides them in English), noscript, textarea content.
const SCAN = `(() => {
  const dev = /[\\u0900-\\u097F]/, found = [];
  const skip = (n) => n.closest("#lang-select, .i18n-hi, script, noscript, textarea, style");
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (dev.test(n.nodeValue) && !skip(n.parentElement)) found.push((n.parentElement.className || n.parentElement.tagName) + ": " + n.nodeValue.trim().slice(0, 60));
  }
  document.querySelectorAll("[aria-label],[title],[placeholder],[alt],optgroup[label]").forEach((el) => {
    if (skip(el)) return;
    for (const a of ["aria-label", "title", "placeholder", "alt", "label"]) {
      const v = el.getAttribute(a);
      if (v && dev.test(v)) found.push(a + ": " + v.slice(0, 60));
    }
  });
  if (dev.test(document.title)) found.push("document.title: " + document.title);
  return found;
})()`;
let total = 0;
let screens = 0;
const scan = async (name) => {
  const found = await js(SCAN);
  total += found.length;
  screens++;
  report(`EN leftover: ${name}`, found.length ? [found.length, ...found.slice(0, 6)] : 0);
};
const overflow = () => js("document.documentElement.scrollWidth - document.documentElement.clientWidth");

try {
  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable"); await send("Network.enable"); await send("DOM.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: ORIGIN + "/*" }] });
  await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 840, deviceScaleFactor: 1, mobile: WIDTH < 700 });
  await send("Page.navigate", { url: SITE });
  report("page loaded (local files)", await waitFor("document.readyState === 'complete' && !!window.applyBi && !!document.querySelector('.saaf-switch')"));
  await waitFor("!document.getElementById('freshness').hidden", 10000);

  await click("lang-en"); await sleep(500);
  await scan("landing");
  await click("start-profile"); await scan("consent");
  await click("consent-continue"); await click("see-results"); await scan("profile with income error");

  // Guided questions: start in Hindi, switch mid-way, finish in English.
  await click("lang-hi");
  await click("guided-start");
  report("HI guided question", await js("document.getElementById('yatra-q').textContent"));
  await js("document.querySelector('.yatra-btn').click()");
  await click("lang-en");
  report("switch keeps question 2", await js("document.querySelector('.yatra-progress').textContent"));
  await scan("guided q2 after switch");
  await js("document.querySelector('.yatra-back').click()");
  await scan("guided q1 states");
  report("guided overflow px", await overflow());
  await shot("guided-en");
  const answers = ["Maharashtra", "40 to 59", "Female", "Scheduled Caste (SC)", "Up to Rs 1 lakh", "Yes", "Yes", "Yes", "Village", "Yes", "Yes"];
  for (const [i, label] of answers.entries()) {
    await js(`[...document.querySelectorAll('.yatra-btn')].find(b => b.textContent === ${JSON.stringify(label)}).click()`);
    if (i < answers.length - 1) await scan(`guided q${i + 2}`);
  }
  report("results after guided", await waitFor("document.querySelectorAll('.scheme-card').length > 0"));
  await sleep(500);
  await js("document.querySelectorAll('details').forEach(d => d.open = true)");
  await scan("results: schemes + explanations");
  await shot("results-en");

  await click("tab-cliffs"); await scan("income tab");
  await js("(()=>{const n=document.getElementById('income-number');n.value='300000';n.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await sleep(1500); await scan("income what-if");
  await click("income-apply"); await sleep(1500); await scan("income applied");

  await click("tab-compare");
  const compare = "(()=>{const a=document.getElementById('cmp-a'),b=document.getElementById('cmp-b');a.selectedIndex=1;b.selectedIndex=2;document.querySelector('.cmp-btn').click();})()";
  await js(compare);
  report("compare table", await waitFor("!!document.querySelector('.cmp-table')"));
  await scan("compare result");

  await click("tab-dastavez");
  await js("(()=>{const c=document.querySelector('.dc-tick input'); if (c) c.click();})()");
  await scan("documents tab");
  await click("lang-hi");
  report("HI documents heading", await js("document.querySelector('.dc-heading').textContent"));
  await click("lang-en"); await scan("documents after HI>EN");

  await click("tab-naksha");
  await js("(()=>{const s=document.getElementById('naksha-state');s.value='MH';s.dispatchEvent(new Event('change'));})()");
  report("state list", await waitFor("document.querySelectorAll('.naksha-item').length > 0"));
  await scan("state tab");

  await js("document.querySelectorAll('.saaf-switch').forEach(b => b.click()); document.querySelector('.saaf-action').click()");
  await scan("display settings + contrast check");
  await js("document.querySelectorAll('.saaf-switch').forEach(b => b.click())");

  // Save/load: one good file (all lists filled) and one bad file.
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
  await click("tab-schemes");
  await upload(good); await scan("loaded file diff");
  await click("lang-hi"); await click("lang-en"); await scan("file diff after HI>EN");
  await upload(bad);
  report("bad file message", await js("document.getElementById('file-diff').innerText"));
  await scan("bad file error");
  await click("lang-hi");
  report("HI bad file message", await js("document.getElementById('file-diff').innerText"));
  await click("lang-en");

  await click("btn-export"); await scan("export sheet");
  await shot("export-en");
  await click("lang-hi");
  report("HI export title", await js("document.querySelector('.export-title').textContent"));
  await click("lang-en"); await scan("export after HI>EN");
  report("export source links", await js("document.querySelectorAll('#export-sheet a[target=_blank][rel~=noopener]').length"));
  await click("export-back");

  await js("window.print = () => {}"); await click("btn-print"); await scan("printed document checklist");
  report("checklist source links", await js("document.querySelectorAll('#kagaz-print a[target=_blank][rel~=noopener]').length"));
  report("spoken script", await js("window.buildSunaoScript(" + JSON.stringify([{ tag: "check_documents", name_hi: "क", name_en: "PM-KISAN", status: "confirmed", missing_documents: [{ name_hi: "ख", name_en: "Land record" }] }]) + ")"));
  await js("(()=>{const d=document.createElement('div');d.id='lang-probe';document.body.appendChild(d);window.reminderButton(d,{id:'x',name_en:'X',name_hi:'क',window_open:'2027-01-01'});const e=document.createElement('div');d.appendChild(e);window.reminderButton(e,{id:'y'});})()");
  await scan("calendar reminder buttons");
  await js("document.getElementById('lang-probe').remove()");

  // Every address shown as text must be inside a link.
  report("plain-text URLs outside links", await js(`(()=>{const out=[];const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    while(w.nextNode()){const n=w.currentNode,p=n.parentElement;if(/https?:\\/\\//.test(n.nodeValue)&&!p.closest('a,textarea,script,noscript,code,#screen-scam'))out.push(n.nodeValue.slice(0,80));}return out;})()`));
  report("links without new tab/noopener", await js("[...document.querySelectorAll('a[href^=\"http\"]')].filter(a=>a.target!=='_blank'||!/noopener/.test(a.rel)).length"));
  report("distinct source links", await js("[...new Set([...document.querySelectorAll('a[href^=\"https\"]')].map(a=>a.href))]"));
  const before = (await send("Target.getTargets")).result.targetInfos.filter((t) => t.type === "page").length;
  await click("tab-schemes");
  await js("document.querySelector('#schemes-out .scheme-card a[target=_blank]').click()");
  await sleep(1500);
  const after = (await send("Target.getTargets")).result.targetInfos.filter((t) => t.type === "page").length;
  report("clicking a source opens a new tab", after === before + 1);

  await click("new-search"); await scan("profile after new search");
  await click("lang-hi"); await click("lang-en");
  await js("document.getElementById('screen-scam') && null");
  await send("Page.navigate", { url: SITE });
  await waitFor("document.readyState === 'complete' && !!window.applyBi");
  await click("lang-en"); await click("open-scam");
  await waitFor("document.querySelectorAll('#scam-sample option').length > 20");
  await scan("message check");
  await click("scam-check"); await scan("message check: empty error");
  await js("(()=>{const s=document.getElementById('scam-sample');s.selectedIndex=1;s.dispatchEvent(new Event('change'));})()");
  await click("scam-check"); await waitFor("!!document.querySelector('.scam-banner')");
  await scan("message check: verdict");

  // Hindi mode still shows Hindi.
  await click("lang-hi"); await click("scam-back");
  await click("start-profile"); await click("consent-continue"); await click("guided-start");
  report("HI guided again", await js("[document.getElementById('yatra-q').textContent, document.querySelector('.yatra-btn').textContent]"));
  report("HI footer", await js("document.querySelector('.footer-note').innerText"));
  await shot("guided-hi");
} catch (error) {
  console.log("E2E ERROR:", error.message);
  problems.push(error.message);
} finally {
  console.log(`\nSCREENS SCANNED=${screens} DEVANAGARI LEFTOVER IN ENGLISH=${total}`);
  console.log("browser errors:", problems.length ? problems : "none");
  console.log("screenshots:", OUT);
  ws.close();
  chrome.kill();
}
