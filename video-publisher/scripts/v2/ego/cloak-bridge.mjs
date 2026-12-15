#!/usr/bin/env node
// CloakBrowser bridge for video-publisher v2.
//
// Implements the ego-browser CLI contract on top of CloakBrowser/Chromium CDP:
//   - reads the runner script from stdin (VIDEO_PUBLISHER_V2_EGO_COMMAND points here)
//   - strips `import ... from "node:..."` lines and evaluates the rest as an
//     async function with the header constants plus the Ego-injected globals
//   - emulates task spaces as named tabs inside per-profile CloakBrowser
//     instances (one Chromium user-data dir per profile, CDP on localhost)
//
// Zero dependencies; requires Node >= 21 (global WebSocket/fetch).
// Config: CLOAK_BRIDGE_CONFIG or <configDir>/video-publisher/cloak-bridge.json
// State:  <configDir>/video-publisher/cloak-bridge-state.json (spin-lock guarded)

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { spawn } from "node:child_process";

const CONFIG_PATH = process.env.CLOAK_BRIDGE_CONFIG
  || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "video-publisher", "cloak-bridge.json");

function loadConfig() {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")); } catch (error) {
    throw new Error(`CloakBrowser bridge config missing or invalid at ${CONFIG_PATH}: ${error.message}`);
  }
  if (!raw.chromePath || !fs.existsSync(raw.chromePath)) {
    throw new Error(`CloakBrowser chromePath not found: ${raw.chromePath || "(missing)"}`);
  }
  raw.profiles ||= {};
  raw.defaultProfile ||= "default";
  return raw;
}

const sleep = seconds => new Promise(resolve => setTimeout(resolve, Math.max(0, seconds * 1000)));
const sleepMs = ms => sleep(ms / 1000);

function resolveProfile(config, profileId) {
  const id = String(profileId || config.defaultProfile || "default");
  const profile = config.profiles[id];
  if (!profile) throw new Error(`CloakBrowser profile not configured: ${id}`);
  if (!profile.userDataDir) throw new Error(`CloakBrowser profile ${id} has no userDataDir`);
  return { id, ...profile };
}

// ---------- shared state (spin lock, mkdir-based) ----------

function statePath(config) { return path.join(path.dirname(CONFIG_PATH), "cloak-bridge-state.json"); }

function loadState() {
  try { return { nextId: 1, browsers: {}, spaces: [], ...JSON.parse(fs.readFileSync(statePath(), "utf8")) }; }
  catch { return { nextId: 1, browsers: {}, spaces: [] }; }
}

function saveState(state) {
  const target = statePath();
  const temp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(state, null, 2));
  fs.renameSync(temp, target);
}

function withLock(fn) {
  const lockDir = `${statePath()}.lock`;
  const deadline = Date.now() + 20000;
  for (;;) {
    try { fs.mkdirSync(lockDir); break; }
    catch (error) {
      if (error.code !== "EEXIST") throw error;
      try {
        if (Date.now() - fs.statSync(lockDir).mtimeMs > 30000) fs.rmSync(lockDir, { recursive: true, force: true });
      } catch {}
      if (Date.now() > deadline) break; // proceed unlocked rather than deadlock
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  try { return fn(); }
  finally { try { fs.rmSync(lockDir, { recursive: true, force: true }); } catch {} }
}

function mutateState(fn) {
  return withLock(() => {
    const state = loadState();
    const result = fn(state);
    saveState(state);
    return result;
  });
}

// ---------- minimal CDP client over WebSocket ----------

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.opened = new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error("CDP WebSocket failed to open")), { once: true });
    });
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Set();
    socket.addEventListener("message", event => {
      let msg;
      try { msg = JSON.parse(String(event.data)); } catch { return; }
      if (msg.id != null && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || "CDP error"));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const handler of [...this.eventHandlers]) handler(msg);
      }
    });
    const failAll = reason => {
      for (const { reject } of this.pending.values()) reject(new Error(reason));
      this.pending.clear();
    };
    socket.addEventListener("close", () => failAll("CDP connection closed"));
    socket.addEventListener("error", () => failAll("CDP socket error"));
  }
  async send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const payload = { id, method, params: params || {} };
    if (sessionId) payload.sessionId = sessionId;
    await this.opened;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.socket.send(JSON.stringify(payload));
    });
  }
  onEvent(handler) { this.eventHandlers.add(handler); return () => this.eventHandlers.delete(handler); }
}

async function httpJson(url, timeoutMs = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    return await response.json();
  } finally { clearTimeout(timer); }
}

async function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

// ---------- browser lifecycle ----------

let config = null;
let client = null;
let browserProfileId = null;
let activeSessionId = null;
let activeTargetId = null;

async function ensureBrowser(profileId) {
  const id = String(profileId || config.defaultProfile);
  const existing = loadState().browsers[id];
  if (existing?.port) {
    try { await httpJson(`http://127.0.0.1:${existing.port}/json/version`); return { id, ...existing }; }
    catch { /* stale entry, relaunch below */ }
  }
  const profile = resolveProfile(config, id);
  fs.mkdirSync(profile.userDataDir, { recursive: true });
  const port = await findFreePort();
  const args = [
    ...(config.chromeArgs || []),
    `--user-data-dir=${profile.userDataDir}`,
    `--remote-debugging-port=${port}`,
    "--remote-allow-origins=*",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-session-crashed-bubble",
    "--disable-features=Translate",
  ];
  const child = spawn(config.chromePath, args, { detached: true, stdio: "ignore" });
  child.unref();
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      await httpJson(`http://127.0.0.1:${port}/json/version`);
      mutateState(state => { state.browsers[id] = { port, pid: child.pid, userDataDir: profile.userDataDir }; });
      return { id, port, pid: child.pid, userDataDir: profile.userDataDir };
    } catch { await sleepMs(300); }
  }
  throw new Error(`CloakBrowser failed to start for profile ${id}`);
}

async function connectBrowser(profileId) {
  const id = String(profileId || config.defaultProfile);
  if (client && browserProfileId === id) return;
  const entry = await ensureBrowser(id);
  const version = await httpJson(`http://127.0.0.1:${entry.port}/json/version`);
  if (!version.webSocketDebuggerUrl) throw new Error("CloakBrowser DevTools endpoint unavailable");
  if (client) { try { client.close(); } catch {} }
  client = new CdpClient(new WebSocket(version.webSocketDebuggerUrl));
  browserProfileId = id;
  activeSessionId = null;
  activeTargetId = null;
}

async function attachTarget(targetId) {
  const { sessionId } = await client.send("Target.attachToTarget", { targetId, flatten: true });
  activeSessionId = sessionId;
  activeTargetId = targetId;
}

async function listPageTargets() {
  const { targetInfos } = await client.send("Target.getTargets");
  return (targetInfos || []).filter(target => target.type === "page");
}

async function targetAlive(space) {
  try {
    await connectBrowser(space.profileId || config.defaultProfile);
    const targets = await listPageTargets();
    return targets.some(target => target.targetId === space.targetId);
  } catch { return false; }
}

// ---------- task space emulation ----------

function findSpaceById(id) { return loadState().spaces.find(space => Number(space.id) === Number(id)) || null; }
function findSpaceByName(name) { return loadState().spaces.find(space => space.name === String(name)) || null; }

function removeSpace(id) {
  mutateState(state => { state.spaces = state.spaces.filter(space => Number(space.id) !== Number(id)); });
}

function spaceInfo(space) {
  const profile = space.profileId ? resolveProfile(config, space.profileId) : null;
  return {
    id: space.id,
    name: space.name,
    profileId: space.profileId || null,
    profileName: profile?.name || null,
    ownership: "agent",
  };
}

async function createSpace(name, profileId) {
  const id = String(profileId || config.defaultProfile);
  await connectBrowser(id);
  const { targetId } = await client.send("Target.createTarget", { url: "about:blank" });
  const space = mutateState(state => {
    const existing = state.spaces.find(item => item.name === String(name));
    if (existing) return existing;
    const created = { id: state.nextId++, name: String(name), profileId: id === config.defaultProfile ? "" : id, targetId };
    state.spaces.push(created);
    return created;
  });
  if (space.targetId !== targetId) {
    await client.send("Target.closeTarget", { targetId }).catch(() => {});
  }
  await attachTarget(space.targetId);
  return space;
}

async function activateSpace(space) {
  await connectBrowser(space.profileId || config.defaultProfile);
  await attachTarget(space.targetId);
}

async function useOrCreateTaskSpace(ref) {
  const raw = String(ref ?? "").trim();
  if (/^\d+$/.test(raw)) {
    const space = findSpaceById(Number(raw));
    if (space) {
      if (await targetAlive(space)) { await activateSpace(space); return spaceInfo(space); }
      removeSpace(space.id); // dead tab: mimic Ego "task space not found" so core.mjs recreates by name
    }
    throw new Error(`task space not found: ${raw}`);
  }
  const name = raw || `cloak space ${Date.now()}`;
  let space = findSpaceByName(name);
  if (space) {
    if (await targetAlive(space)) { await activateSpace(space); return spaceInfo(space); }
    removeSpace(space.id);
  }
  return spaceInfo(await createSpace(name, ""));
}

async function taskSpace(name, options = {}) {
  const space = await createSpace(String(name || `cloak space ${Date.now()}`), options.profileId || "");
  return { spaceId: space.id };
}

async function claimTaskSpace() { return { ok: true }; }

async function completeTaskSpace(id, options = {}) {
  const space = findSpaceById(Number(id));
  if (space && options.keep !== true) {
    try { await connectBrowser(space.profileId || config.defaultProfile); await client.send("Target.closeTarget", { targetId: space.targetId }); }
    catch {}
    removeSpace(space.id);
  }
  return { ok: true };
}

async function listTaskSpaces() {
  return loadState().spaces.map(space => spaceInfo(space));
}

async function profiles() {
  const entries = Object.entries(config.profiles || {});
  if (!entries.length) return [{ id: config.defaultProfile, name: config.defaultProfile }];
  return entries.map(([id, profile]) => ({ id, name: profile.name || id }));
}

// ---------- page operations ----------

async function evaluate(expression) {
  const result = await client.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  }, activeSessionId);
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || "page evaluation failed");
  }
  return result.result?.value;
}

const js = expression => evaluate(expression);

async function dispatchMouse(type, point) {
  await client.send("Input.dispatchMouseEvent", {
    type,
    x: point.x,
    y: point.y,
    button: type === "mouseMoved" ? "none" : "left",
    buttons: type === "mousePressed" ? 1 : 0,
    // Chrome only synthesizes a DOM click event when press carries
    // clickCount 1; clickCount 0 presses are delivered but never clicked.
    clickCount: type === "mouseMoved" ? 0 : 1,
    pointerType: "mouse",
  }, activeSessionId);
}

async function selectorCenter(selector) {
  return evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(String(selector))});
    if (!el) throw new Error('click target missing: ' + ${JSON.stringify(String(selector))});
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
}

async function click(target) {
  const point = Array.isArray(target) ? { x: target[0], y: target[1] } : await selectorCenter(target);
  await dispatchMouse("mouseMoved", point);
  await dispatchMouse("mousePressed", point);
  await dispatchMouse("mouseReleased", point);
}

async function hover(selector) {
  await dispatchMouse("mouseMoved", await selectorCenter(selector));
}

const KEY_CODES = {
  Enter: [13, "Enter"], Backspace: [8, "Backspace"], Tab: [9, "Tab"],
  ArrowLeft: [37, "ArrowLeft"], ArrowUp: [38, "ArrowUp"], ArrowRight: [39, "ArrowRight"],
  ArrowDown: [40, "ArrowDown"], Escape: [27, "Escape"], Space: [32, "Space"],
  Delete: [46, "Delete"], Home: [36, "Home"], End: [35, "End"],
};

async function pressKey(name) {
  const [vk, key] = KEY_CODES[name] || [String(name).charCodeAt(0) || 0, String(name)];
  for (const type of ["keyDown", "keyUp"]) {
    await client.send("Input.dispatchKeyEvent", {
      type, key, code: key,
      windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk,
    }, activeSessionId);
  }
}

async function wait(seconds) { await sleep(seconds); }

async function waitForLoad(timeoutSeconds) {
  await new Promise(resolve => {
    const off = client.onEvent(msg => {
      if (msg.method === "Page.loadEventFired") { off(); clearTimeout(timer); resolve(); }
    });
    const timer = setTimeout(() => { off(); resolve(); }, timeoutSeconds * 1000);
  });
}

async function gotoAndWait(url, options = {}) {
  const { timeout = 45, settle = 0 } = options;
  await client.send("Page.navigate", { url }, activeSessionId);
  await waitForLoad(timeout);
  if (settle) await wait(settle);
}

async function cdp(method, params = {}) {
  return client.send(method, params, activeSessionId);
}

async function uploadFile(selector, filePath) {
  const absolute = path.resolve(String(filePath));
  if (!fs.existsSync(absolute)) throw new Error(`upload file missing: ${absolute}`);
  const objectGroup = "vp2-bridge-upload";
  const evaluated = await client.send("Runtime.evaluate", {
    expression: `document.querySelector(${JSON.stringify(String(selector))})`,
    returnByValue: false,
    objectGroup,
  }, activeSessionId);
  const objectId = evaluated.result?.objectId;
  if (!objectId) throw new Error(`upload input missing: ${selector}`);
  await client.send("DOM.setFileInputFiles", { objectId, files: [absolute] }, activeSessionId);
  await client.send("Runtime.releaseObjectGroup", { objectGroup }, activeSessionId).catch(() => {});
}

async function listTabs() {
  const targets = await listPageTargets();
  return targets.map(target => ({ targetId: target.targetId, url: target.url, title: target.title }));
}

async function switchTab(targetId) { await attachTarget(String(targetId)); }

async function openOrReuseTab(url, options = {}) {
  const { wait: shouldWait = true, timeout = 45 } = options;
  const targets = await listPageTargets();
  let origin = null;
  try { origin = new URL(String(url)).origin; } catch {}
  const match = origin ? targets.find(target => { try { return new URL(target.url).origin === origin; } catch { return false; } }) : null;
  if (match) await attachTarget(match.targetId);
  else {
    const { targetId } = await client.send("Target.createTarget", { url: String(url) });
    await attachTarget(targetId);
  }
  if (shouldWait) await waitForLoad(timeout);
}

async function pageInfo() {
  const info = await evaluate(`(() => ({ w: window.innerWidth, h: window.innerHeight }))()`);
  return { ...info, dialog: null };
}

// ---------- script evaluation ----------

const HEADER_NAMES = [
  "platform", "phase", "taskName", "profileId", "taskSpaceRef", "packagePath",
  "pkg", "videoPath", "expectedReceipts", "expectedVideoReceipt",
  "receiptCheckpointPath", "jobFingerprint",
];

const GLOBAL_NAMES = [
  "js", "click", "hover", "pressKey", "wait", "gotoAndWait", "cdp", "uploadFile",
  "listTabs", "switchTab", "openOrReuseTab", "pageInfo",
  "useOrCreateTaskSpace", "taskSpace", "claimTaskSpace", "completeTaskSpace",
  "listTaskSpaces", "profiles", "cliLog", "console", "process", "os",
];

function readStdin() {
  try { return fs.readFileSync(0, "utf8"); }
  catch (error) { throw new Error(`CloakBrowser bridge could not read runner script from stdin: ${error.message}`); }
}

function stripNodeImports(script) {
  return String(script).replace(/^[ \t]*import\s+\w+\s+from\s+"node:[^"]+";?[ \t]*$/gms, "");
}

// Header constants the runner script declares itself at top level (column 0).
// Those must NOT also be passed as AsyncFunction parameters, or the engine
// throws "Identifier has already been declared".
function scriptDeclaredHeaderNames(script) {
  const declared = new Set();
  const re = /^(?:const|let|var)\s+([A-Za-z_$][\w$]*)/gm;
  let match;
  while ((match = re.exec(script))) declared.add(match[1]);
  return declared;
}

async function main() {
  config = loadConfig();
  const script = readStdin();
  const context = {
    platform: "", phase: "", taskName: "", profileId: "", taskSpaceRef: "",
    packagePath: "", pkg: {}, videoPath: "", expectedReceipts: {},
    expectedVideoReceipt: null, receiptCheckpointPath: "", jobFingerprint: "",
  };
  const declared = scriptDeclaredHeaderNames(stripNodeImports(script));
  const headerParams = HEADER_NAMES.filter(name => !declared.has(name));
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const runner = new AsyncFunction(...headerParams, "fs", "path", ...GLOBAL_NAMES, stripNodeImports(script));
  await runner(
    ...headerParams.map(name => context[name]),
    fs, path,
    js, click, hover, pressKey, wait, gotoAndWait, cdp, uploadFile,
    listTabs, switchTab, openOrReuseTab, pageInfo,
    useOrCreateTaskSpace, taskSpace, claimTaskSpace, completeTaskSpace,
    listTaskSpaces, profiles,
    text => process.stdout.write(String(text) + "\n"),
    console, process, os,
  );
}

main().then(() => process.exit(0)).catch(error => {
  process.stderr.write(`[cloak-bridge] ${error?.stack || error}\n`);
  process.exit(1);
});