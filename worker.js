// Cloudflare Worker for the Mezmur app.
//  - streams songs from your Telegram channel through your bot   (/a/<post number>)
//  - adds NEW channel posts to the app automatically              (/webhook)
//  - lets the admin fix categories / names / hide songs / add singer photos  (/admin/...)
//
// Settings (Worker > Settings):
//   Variables and Secrets:  BOT_TOKEN (Secret), WEBHOOK_SECRET (Secret, letters and numbers only),
//                           FILES_URL (Text), ADMIN_IDS (Text, your Telegram number; separate several with commas)
//   Bindings:               KV namespace, variable name  MEZMUR_KV
const CHANNEL = "yamazemur_getemoche";
const UNK = "ያልታወቀ ዘማሪ";
const CATEGORIES = ["👏 የቸብቸቦ መዝሙራት", "🎻 የበገና መዝሙራት", "👑 የቅዱሳን መዝሙራት", "⛪️ የንግስ መዝሙራት", "💍 የሠርግ መዝሙራት", "🌦 ወቅታዊ መዝሙራት"];
const TYPES = { mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", wav: "audio/wav" };
const enc = new TextEncoder();
let files = null, filesAt = 0, newMap = null, newAt = 0;
const paths = new Map();

const cors = (x = {}) => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Range, Content-Type, X-Init-Data", "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges", ...x });
const json = (o, status = 200, x = {}) => new Response(JSON.stringify(o), { status, headers: cors({ "Content-Type": "application/json", ...x }) });
const kvGet = async (env, k, def) => (env.MEZMUR_KV ? (await env.MEZMUR_KV.get(k, { type: "json", cacheTtl: 60 })) ?? def : def);
const kvGetFresh = async (env, k, def) => (env.MEZMUR_KV ? (await env.MEZMUR_KV.get(k, { type: "json" })) ?? def : def);

export default {
  async fetch(request, env) {
    const url = new URL(request.url), path = url.pathname;
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
    try {
      let m;
      if (path === "/") return new Response("Mezmur stream is running.", { headers: cors() });
      if ((m = path.match(/^\/a\/(\d+)$/))) return stream(request, env, m[1]);
      if (path === "/data") return data(env);
      if (path === "/whoami") return json({ admin: !!(await adminUser(request, env)) });
      if ((m = path.match(/^\/photo\/([\w-]+)$/))) return photo(env, m[1]);
      if (path === "/admin/edit" && request.method === "POST") return adminEdit(request, env);
      if (path === "/admin/photo" && request.method === "POST") return adminPhoto(request, env, url);
      if (path === "/webhook" && request.method === "POST") return webhook(request, env);
      if (path === "/setup") return setup(url, env);
      return new Response("Not found", { status: 404, headers: cors() });
    } catch (e) {
      return json({ error: "server error" }, 500);
    }
  },
};

/* ---------------- streaming ---------------- */
async function stream(request, env, id) {
  if (!newMap || Date.now() - newAt > 60000) {
    newMap = {}; for (const s of await kvGet(env, "new", [])) if (s.fid) newMap[s.id] = [s.fid, s.size || 0]; newAt = Date.now();
  }
  let entry = newMap[id];
  if (!entry) {
    if (!files || Date.now() - filesAt > 300000) { const r = await fetch(env.FILES_URL); if (r.ok) { files = await r.json(); filesAt = Date.now(); } }
    entry = files && files[id];
  }
  if (!entry) return new Response("Not found", { status: 404, headers: cors() });
  const [fileId, size] = entry;
  if (size > 20 * 1024 * 1024) return new Response("Too large for bots", { status: 413, headers: cors() });
  let c = paths.get(fileId);
  if (!c || Date.now() - c.t > 40 * 60000) {
    const g = await (await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`)).json();
    if (!g.ok) return new Response("Telegram could not find this file", { status: 502, headers: cors() });
    c = { p: g.result.file_path, t: Date.now() }; paths.set(fileId, c);
  }
  const h = new Headers(); const range = request.headers.get("Range"); if (range) h.set("Range", range);
  const up = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${c.p}`, { headers: h });
  if (!up.ok && up.status !== 206) return new Response("Telegram file error", { status: 502, headers: cors() });
  const out = new Headers(cors());
  for (const k of ["content-length", "content-range"]) if (up.headers.get(k)) out.set(k, up.headers.get(k));
  out.set("Accept-Ranges", "bytes");
  out.set("Content-Type", TYPES[(c.p.split(".").pop() || "").toLowerCase()] || "audio/mpeg");
  out.set("Cache-Control", "public, max-age=86400");
  return new Response(up.body, { status: up.status, headers: out });
}

/* ---------------- public data for the app ---------------- */
async function data(env) {
  const list = (await kvGet(env, "new", [])).map(({ fid, size, ...rest }) => rest);
  return json({ new: list, edits: await kvGet(env, "edits", { songs: {}, artists: {} }), photos: await kvGet(env, "photos", {}) }, 200, { "Cache-Control": "public, max-age=30" });
}
async function photo(env, key) {
  const buf = env.MEZMUR_KV ? await env.MEZMUR_KV.get("photo:" + key, { type: "arrayBuffer" }) : null;
  if (!buf) return new Response("Not found", { status: 404, headers: cors() });
  return new Response(buf, { headers: cors({ "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" }) });
}

/* ---------------- admin (checks Telegram's signed login data) ---------------- */
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, msg));
}
async function verifyInit(initData, env) {
  if (!initData) return null;
  const p = new URLSearchParams(initData), hash = p.get("hash"); if (!hash) return null; p.delete("hash");
  const str = [...p.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => k + "=" + v).join("\n");
  const sig = await hmac(await hmac(enc.encode("WebAppData"), enc.encode(env.BOT_TOKEN)), enc.encode(str));
  if ([...sig].map((b) => b.toString(16).padStart(2, "0")).join("") !== hash) return null;
  if (Date.now() / 1000 - Number(p.get("auth_date")) > 86400) return null;
  try { return JSON.parse(p.get("user")); } catch { return null; }
}
async function adminUser(request, env) {
  const u = await verifyInit(request.headers.get("X-Init-Data"), env);
  const ids = (env.ADMIN_IDS || "").split(",").map((x) => x.trim()).filter(Boolean);
  return u && ids.includes(String(u.id)) ? u : null;
}
async function adminEdit(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "not admin" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const b = await request.json(), id = String(b.id || "");
  if (!/^\d+$/.test(id)) return json({ error: "bad id" }, 400);
  const ed = await kvGetFresh(env, "edits", { songs: {}, artists: {} });
  const f = b.fields || {}, c = {};
  if (typeof f.title === "string" && f.title.trim()) c.title = f.title.trim().slice(0, 200);
  if (typeof f.artist === "string" && f.artist.trim()) c.artist = f.artist.trim().slice(0, 100);
  if (typeof f.category === "string" && (f.category === "" || CATEGORIES.includes(f.category))) c.category = f.category;
  if (typeof f.hidden === "boolean") c.hidden = f.hidden;
  if (Object.keys(c).length) ed.songs[id] = { ...(ed.songs[id] || {}), ...c };
  const ra = b.renameArtist;
  if (ra && typeof ra.from === "string" && typeof ra.to === "string" && ra.from.trim() && ra.to.trim()) ed.artists[ra.from.trim().slice(0, 100)] = ra.to.trim().slice(0, 100);
  await env.MEZMUR_KV.put("edits", JSON.stringify(ed));
  return json({ ok: true });
}
async function adminPhoto(request, env, url) {
  if (!(await adminUser(request, env))) return json({ error: "not admin" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const artist = (url.searchParams.get("artist") || "").trim().slice(0, 100), buf = await request.arrayBuffer();
  if (!artist || buf.byteLength < 100 || buf.byteLength > 400000) return json({ error: "bad photo" }, 400);
  const photos = await kvGetFresh(env, "photos", {}), key = "p" + Date.now().toString(36);
  await env.MEZMUR_KV.put("photo:" + key, buf);
  if (photos[artist]) await env.MEZMUR_KV.delete("photo:" + photos[artist]);
  photos[artist] = key;
  await env.MEZMUR_KV.put("photos", JSON.stringify(photos));
  return json({ ok: true, key });
}

/* ---------------- new channel posts ---------------- */
async function webhook(request, env) {
  if (!env.WEBHOOK_SECRET || request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET) return new Response("no", { status: 403 });
  const u = await request.json();
  const m = u.channel_post || u.edited_channel_post;
  if (m && m.audio && env.MEZMUR_KV && (m.chat.username || "").toLowerCase() === CHANNEL) {
    const s = parseSong(m);
    if (s) {
      const list = await kvGetFresh(env, "new", []), i = list.findIndex((x) => x.id === s.id);
      if (i >= 0) list[i] = s; else list.push(s);
      await env.MEZMUR_KV.put("new", JSON.stringify(list));
      newMap = null;
    }
  }
  return new Response("ok");
}
async function setup(url, env) {
  if (!env.WEBHOOK_SECRET || url.searchParams.get("key") !== env.WEBHOOK_SECRET) return new Response("Wrong key", { status: 403 });
  const api = (m, body) => fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${m}`, body ? { method: "POST", body } : {}).then((r) => r.json());
  const set = await api("setWebhook", new URLSearchParams({ url: url.origin + "/webhook", secret_token: env.WEBHOOK_SECRET, allowed_updates: JSON.stringify(["channel_post", "edited_channel_post"]) }));
  const info = (await api("getWebhookInfo")).result || {};
  return json({ setWebhook: set, kvConnected: !!env.MEZMUR_KV, adminIdsSet: !!env.ADMIN_IDS, webhookUrl: info.url, pending: info.pending_update_count, lastError: info.last_error_message || null });
}

/* ---------------- reads a channel post the same way convert.py does ---------------- */
const SINGER_RE = /^\s*(?:በ)?\s*(ዘማሪት|ዘማሪያን|ዘማሪ|መዘምራን)\s*[:፡\-]?\s*(.+?)\s*$/;
const LABEL_RE = /^\s*(መዝሙር|ድምፅ|ድምጽ|ሙሉ መዝሙር)\s*$/;
const LABELS = ["መዝሙር", "ድምፅ", "ድምጽ", "ሙሉ መዝሙር"];
const clean = (s) => s.replace(/✞|♡|❤️|💛|✝️|☦/g, " ").replace(/\s+/g, " ").replace(/^[\s\-–_.~]+|[\s\-–_.~]+$/g, "");
const isDecor = (l) => /[┈═╭╰━─•●◉❖]|@yamazemur/.test(l) || (l.trim() !== "" && !/[\p{L}\p{N}]/u.test(l));
const okName = (n) => n.length >= 2 && n.length <= 50 && !/[፥"“”(]|\d/.test(n) && !n.startsWith("#");
const nextLine = (body, k) => body.slice(k + 1).find((x) => x.trim()) || "";
function findSinger(body) {
  for (const l of body) { const r = l.match(SINGER_RE); if (r && okName(clean(r[2]))) return clean(r[2]); }
  for (let k = 0; k < body.length; k++) if (/^(በ)?(ዘማሪት|ዘማሪ|ዘማሪያን|መዘምራን)$/.test(clean(body[k]))) { const n = clean(nextLine(body, k)); if (okName(n)) return n; }
  for (let k = body.length - 1; k >= 0; k--) if (LABELS.includes(clean(body[k]))) { const n = clean(nextLine(body, k)); if (okName(n)) return n; break; }
  return "";
}
function category(text) {
  const rules = [[CATEGORIES[1], /በገና/], [CATEGORIES[4], /ሠርግ|ሰርግ|ሙሽራ/], [CATEGORIES[0], /ቸብቸቦ/], [CATEGORIES[3], /ንግሥ|ንግስ/], [CATEGORIES[2], /ጻድቅ|አቡነ|ሰማዕት|ሚካኤል|ገብርኤል|ጊዮርጊስ|ተክለ ?ሃይማኖት|ራጉኤል|ሩፋኤል|ዮሐንስ|ጴጥሮስ|ጳውሎስ/]];
  for (const [n, rx] of rules) if (rx.test(text)) return n;
  return "";
}
function parseSong(m) {
  const a = m.audio; if (!a) return null;
  const body = (m.caption || "").replace(/\u200b/g, "").replace(/\u00a0/g, " ").split("\n").map((l) => l.replace(/\s+$/, "")).filter((l) => !isDecor(l));
  const first = body.filter((l) => l.trim());
  let singer = findSinger(body);
  if (!singer) { const perf = (a.performer || "").trim(); if (perf && !/መዝሙር\s*ግጥሞች/.test(perf)) singer = clean(perf); }
  let title = "";
  for (const l of first.slice(0, 3)) {
    if (SINGER_RE.test(l) || LABEL_RE.test(l)) continue;
    const t = l.trim();
    if (t.startsWith("#")) title = (t.split("#").length === 2) ? clean(t.split("#")[1].replace(/_/g, " ")) : "";
    else if (l.includes("✞") || t.length < 60) title = clean(l);
    if (title) break;
  }
  if (LABELS.includes(title) || title === "ትርጉም" || title === "ሼር") title = "";
  if (!title) title = clean(a.title || "");
  if (!title || /የመዝሙር ግጥሞች/.test(title)) title = clean((a.file_name || "").replace(/\.\w+$/, "").replace(/_/g, " "));
  if (!title) return null;
  const keep = []; let started = false;
  for (const l of body) {
    const s = l.trim();
    if (!started && (!s || SINGER_RE.test(l) || LABEL_RE.test(l) || s.startsWith("#") || clean(s) === title || s === "✞")) continue;
    if (SINGER_RE.test(l) && started && keep.length > 3) continue;
    started = true; keep.push(l.startsWith(" ") ? l.replace(/\s+$/, "") : s);
  }
  let lyrics = keep.join("\n").trim().replace(/\n{3,}/g, "\n\n");
  if (lyrics.replace(/\s/g, "").length < 40) lyrics = "";
  return { id: m.message_id, title, artist: singer || UNK, category: category(title + " " + lyrics), lyrics, dur: a.duration || 0, date: new Date((m.date || 0) * 1000).toISOString().slice(0, 10), fid: a.file_id, size: a.file_size || 0 };
}
