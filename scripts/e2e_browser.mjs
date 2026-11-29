// Drives the live site in headless Chrome through the DevTools protocol.
// Run: node scripts/e2e_browser.mjs 390   (screenshots go to the system temp folder)
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HERE = join(tmpdir(), "sarkari-saathi-e2e");
const OUT = join(HERE, "qa");
mkdirSync(OUT, { recursive: true });
const SITE = process.env.SITE_URL || "http://sarkari-saathi-sitebucket-4hbxxj51m3kr.s3-website-ap-southeast-2.amazonaws.com/";
const PORT = 9511;
const WIDTH = Number(process.argv[2] || 390);

const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(HERE, "chrome-e2e-" + WIDTH)}`,
  "--no-first-run", "--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable", "about:blank",
], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(300);
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    target = list.find((t) => t.type === "page");
  } catch { /* not up yet */ }
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let seq = 0;
const waiting = new Map();
const problems = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); return; }
  if (m.method === "Runtime.exceptionThrown") problems.push("exception: " + m.params.exceptionDetails.exception?.description);
  if (m.method === "Log.entryAdded" && m.params.entry.level === "error") problems.push("log: " + m.params.entry.text + " " + (m.params.entry.url || ""));
};
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description);
  return r.result.result.value;
};
const waitFor = async (expression, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await js(expression)) return true; await sleep(200); }
  return false;
};
const shot = async (name) => {
  await sleep(600);
  const r = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  writeFileSync(join(OUT, `e2e-${name}-${WIDTH}.png`), Buffer.from(r.result.data, "base64"));
};
const overflow = () => js("document.documentElement.scrollWidth - document.documentElement.clientWidth");
// "lang-xx" picks a language in the selector; anything else is a click.
const click = (id) => js(id.startsWith("lang-")
  ? `(()=>{const s=document.getElementById('lang-select');s.value=${JSON.stringify(id.slice(5))};s.dispatchEvent(new Event('change'));})()`
  : `document.getElementById(${JSON.stringify(id)}).click()`);
const report = (label, value) => console.log(label.padEnd(34), JSON.stringify(value));

try {
  await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable"); await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 840, deviceScaleFactor: 1, mobile: WIDTH < 700 });
  await send("Page.navigate", { url: SITE });
  report("page loaded", await waitFor("document.readyState === 'complete' && !!document.getElementById('open-scam')"));
  report("freshness strip", await waitFor("!document.getElementById('freshness').hidden"));
  report("freshness text", await js("document.getElementById('freshness').innerText"));
  report("landing overflow px", await overflow());
  await shot("landing");

  await click("open-scam");
  report("scam screen visible", await js("!document.getElementById('screen-scam').hidden"));
  report("sample options", await waitFor("document.querySelectorAll('#scam-sample option').length > 20"));
  for (const [id, name] of [["scam-laptop", "scam"], ["ok-bank-otp", "genuine"], ["scam-otp-hi", "otp-hi"]]) {
    await js(`(()=>{const s=document.getElementById('scam-sample');s.value=${JSON.stringify(id)};s.dispatchEvent(new Event('change'));})()`);
    await click("scam-check");
    await waitFor("!!document.querySelector('.scam-banner')");
    report(`${id} verdict`, await js("document.querySelector('.scam-banner').innerText"));
    report(`${id} reasons`, await js("[...document.querySelectorAll('.scam-reason strong')].map(n=>n.innerText)"));
    report(`${id} overflow px`, await overflow());
    await shot(name);
  }
  report("suspicious links clickable", await js("[...document.querySelectorAll('#scam-result a')].map(a=>a.href).filter(h=>h.includes('.example'))"));
  await click("lang-en");
  report("english verdict", await js("document.querySelector('.scam-banner').innerText"));
  await click("lang-hi");

  // Existing eligibility flow.
  await click("scam-back");
  await click("start-profile");
  if (await js("!document.getElementById('screen-consent').hidden")) await click("consent-continue");
  report("profile visible", await waitFor("!document.getElementById('screen-profile').hidden", 4000));
  await js("(()=>{const i=document.getElementById('income');i.value='200000';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await shot("profile");
  await click("see-results");
  report("results visible", await waitFor("!document.getElementById('screen-results').hidden && document.querySelectorAll('.scheme-card').length > 0"));
  report("scheme cards", await js("document.querySelectorAll('.scheme-card').length"));
  report("amounts on first card", await js("(document.querySelector('.scheme-card').innerText.match(/₹[0-9,]+/g) || [])"));
  report("results overflow px", await overflow());
  await shot("results");
  for (const tab of ["tab-cliffs", "tab-compare", "tab-dastavez", "tab-naksha", "tab-saaf"]) {
    await click(tab); await sleep(900);
    report(`${tab} overflow px`, await overflow());
    await shot(tab);
  }
  await click("tab-schemes");
  await click("btn-export");
  report("export has content", await waitFor("document.getElementById('export-sheet').innerText.length > 100", 5000));
  await shot("export");
} catch (error) {
  console.log("E2E ERROR:", error.message);
} finally {
  console.log("browser errors:", problems.length ? problems : "none");
  ws.close();
  chrome.kill();
}
