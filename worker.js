// Cloudflare Worker for the Mezmur app.
//  - streams songs from your Telegram channel through your bot   (/a/<post number>)
//  - adds NEW channel posts to the app automatically              (/webhook)
//  - lets the admin fix categories / names / hide songs / add singer photos  (/admin/...)
//  - imports old posts from any public channel the bot can read  (/api/admin/import/...)
//
// Settings (Worker > Settings):
//   Variables and Secrets:  BOT_TOKEN (Secret), WEBHOOK_SECRET (Secret, letters and numbers only),
//                           FILES_URL (Text), ADMIN_IDS (Text, your Telegram number; separate several with commas)
//   Bindings:               KV namespace, variable name  MEZMUR_KV   (songs, edits, photos)
//                           D1 database,  variable name  db          (playlists, followed singers, play counts, online status)
const VERSION = 5;   // the admin page checks this to know whether this file is up to date
const CHANNEL = "yamazemur_getemoche";
const UNK = "ያልታወቀ ዘማሪ";
const CATEGORIES = ["👏 የቸብቸቦ መዝሙራት", "🎻 የበገና መዝሙራት", "👑 የቅዱሳን መዝሙራት", "🎶 የምስጋና መዝሙራት", "🙏 የንስሐ መዝሙራት", "⛪️ የንግስ መዝሙራት", "💍 የሠርግ መዝሙራት", "🌦 ወቅታዊ መዝሙራት", "📖 ምንባብና ጸሎት", "✝️ ሕማማት", "🎧 መተት", "🥁 ወረብ", "🗓 የዐቢይ ጾም ሳምንታት"];
const TYPES = { mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", wav: "audio/wav" };
/* The Worker's cache (cache_options.enabled) answers before this code runs and does not look at who is asking.
   So an answer is private unless its route says "public" itself. Never make an answer that depends on X-Init-Data public. */
const PRIVATE = "private, no-store";
const enc = new TextEncoder();
let files = null, filesAt = 0, newMap = null, newAt = 0, catalog = null, catalogAt = 0;
const paths = new Map();

const cors = (x = {}) => ({ "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS", "Access-Control-Allow-Headers": "Range, Content-Type, X-Init-Data, X-Client-Id", "Access-Control-Max-Age": "86400", "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges", ...x });
const json = (o, status = 200, x = {}) => new Response(JSON.stringify(o), { status, headers: cors({ "Content-Type": "application/json", "Cache-Control": PRIVATE, ...x }) });
// Every KV read counts towards the daily limit, also a cached one, so each copy of the Worker remembers the shared keys for 30 seconds.
const kvSeen = new Map();
const kvGet = async (env, k, def) => {
  if (!env.MEZMUR_KV) return def;
  let m = kvSeen.get(k);
  if (!m || Date.now() - m.t > 30000) { m = { v: await env.MEZMUR_KV.get(k, { type: "json", cacheTtl: 60 }), t: Date.now() }; kvSeen.set(k, m); }
  return m.v ?? def;
};
const kvPut = async (env, k, v) => { await env.MEZMUR_KV.put(k, v); kvSeen.delete(k); };
const kvGetFresh = async (env, k, def) => (env.MEZMUR_KV ? (await env.MEZMUR_KV.get(k, { type: "json" })) ?? def : def);

export default {
  async fetch(request, env) {
    let r;
    try { r = await route(request, env); }
    catch (e) { console.error(new URL(request.url).pathname, e); r = json({ error: "The service is busy. Try again in a little while." }, 500); }
    if (!r.headers.has("Cache-Control")) r.headers.set("Cache-Control", PRIVATE);
    return r;
  },
  // Runs every minute from 07:00 to 10:00 in Ethiopia (cron "* 4-6 * * *")
  async scheduled(event, env) { await sendDaily(env, event.scheduledTime); },
};
async function route(request, env) {
  const url = new URL(request.url), path = url.pathname;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors() });
  let m;
  if (path === "/") return new Response("Mezmur stream is running.", { headers: cors() });
  if ((m = path.match(/^\/a\/(\d+)$/))) return stream(request, env, m[1]);
  if (path === "/data") return data(env);
  if (path === "/whoami") return whoami(request, env);
  if ((m = path.match(/^\/photo\/([\w-]+)$/))) return photo(env, m[1]);
  if (path === "/admin/edit" && request.method === "POST") return adminEdit(request, env);
  if (path === "/admin/photo" && request.method === "POST") return adminPhoto(request, env, url);
  if (path === "/api/admin/categories" && request.method === "POST") return adminCreateCategory(request, env);
  if ((m = path.match(/^\/api\/admin\/categories\/(.+)$/)) && request.method === "DELETE") return adminDeleteCategory(request, env, decodeURIComponent(m[1]));
  if (path === "/api/playlists" && request.method === "GET") return getPlaylists(request, env);
  if (path === "/api/playlists" && request.method === "POST") return createPlaylist(request, env);
  if ((m = path.match(/^\/api\/playlists\/([^/]+)\/items\/([^/]+)$/)) && request.method === "DELETE") return removePlaylistItem(request, env, decodeURIComponent(m[1]), decodeURIComponent(m[2]));
  if ((m = path.match(/^\/api\/playlists\/([^/]+)\/items$/)) && request.method === "POST") return addPlaylistItem(request, env, decodeURIComponent(m[1]));
  if ((m = path.match(/^\/api\/playlists\/([^/]+)$/)) && request.method === "PATCH") return renamePlaylist(request, env, decodeURIComponent(m[1]));
  if ((m = path.match(/^\/api\/playlists\/([^/]+)$/)) && request.method === "DELETE") return deletePlaylist(request, env, decodeURIComponent(m[1]));
  if ((m = path.match(/^\/api\/artists\/(.+)\/favorite$/)) && request.method === "POST") return followArtist(request, env, decodeURIComponent(m[1]), true);
  if ((m = path.match(/^\/api\/artists\/(.+)\/favorite$/)) && request.method === "DELETE") return followArtist(request, env, decodeURIComponent(m[1]), false);
  if (path === "/api/events/listen" && request.method === "POST") return logListenEvent(request, env);
  if (path === "/api/presence/heartbeat" && request.method === "POST") return presenceHeartbeat(request, env);
  if (path === "/api/notify" && request.method === "POST") return setNotify(request, env);
  if (path === "/api/error" && request.method === "POST") return saveError(request, env);
  if (path === "/api/admin/analytics" && request.method === "GET") return adminAnalytics(request, env);
  if (path === "/api/admin/channels" && request.method === "GET") return adminGetChannels(request, env);
  if (path === "/api/admin/channels" && request.method === "POST") return adminAddChannel(request, env);
  if ((m = path.match(/^\/api\/admin\/channels\/(.+)$/)) && request.method === "DELETE") return adminRemoveChannel(request, env, decodeURIComponent(m[1]));
  if (path === "/api/admin/dedupe" && request.method === "POST") return adminDedupe(request, env);
  if (path === "/api/admin/bulk" && request.method === "POST") return adminBulk(request, env);
  if (path === "/api/admin/delete" && request.method === "POST") return adminDelete(request, env);
  if (path === "/api/admin/artists/rename" && request.method === "POST") return adminRenameArtist(request, env);
  if (path === "/api/admin/import/check" && request.method === "POST") return importCheck(request, env);
  if (path === "/api/admin/import/exists" && request.method === "POST") return importExists(request, env);
  if (path === "/api/admin/import/fetch" && request.method === "POST") return importFetch(request, env);
  if (path === "/api/admin/import/save" && request.method === "POST") return importSave(request, env);
  if (path === "/webhook" && request.method === "POST") return webhook(request, env);
  if (path === "/setup") return setup(url, env);
  return new Response("Not found", { status: 404, headers: cors() });
}

/* ---------------- streaming ---------------- */
/* files.json lists some songs as "@channel/post" because their file id is not known yet.
   The first time one is played, the bot forwards that post to the admin, reads the id, deletes the copy and remembers the id. */
const posts = new Map();
// A player asks for several parts of a song at once, so requests share one look-up. When the request that started it
// was cancelled, the look-up may never finish, so the others wait 10 seconds at most.
function postFile(env, post) {
  if (!posts.has(post)) posts.set(post, findPostFile(env, post).then((f) => { if (!f) posts.delete(post); return f; }, (e) => { posts.delete(post); throw e; }));
  const p = posts.get(post);
  let t; return Promise.race([p, new Promise((r) => { t = setTimeout(() => { if (posts.get(post) === p) posts.delete(post); r(null); }, 10000); })]).finally(() => clearTimeout(t));
}
async function findPostFile(env, post) {
  const db = await activityDb(env);
  const row = db && await db.prepare("SELECT fid FROM post_files WHERE post = ?1").bind(post).first().catch(() => null);
  if (row) return row.fid;
  const [ch, id] = post.split("/"), admin = (env.ADMIN_IDS || "").split(",")[0].trim();
  const r = await tgApi(env, "forwardMessage", { chat_id: admin, from_chat_id: ch, message_id: +id, disable_notification: true });
  if (!r.ok) { console.error("post", post, r.description); return null; }
  await tgApi(env, "deleteMessage", { chat_id: admin, message_id: r.result.message_id });
  const a = r.result.audio || r.result.document;
  if (!a) return null;
  if (db) await db.prepare("INSERT OR REPLACE INTO post_files VALUES (?1, ?2)").bind(post, a.file_id).run().catch((e) => console.error("D1", e));
  return a.file_id;
}
async function stream(request, env, id) {
  if (!newMap || Date.now() - newAt > 60000) {
    newMap = {}; for (const s of await kvGet(env, "new", [])) if (s.fid) newMap[s.id] = [s.fid, s.size || 0]; newAt = Date.now();
  }
  let entry = newMap[id];
  if (!entry) {
    if (!files || Date.now() - filesAt > 300000) { const r = await fetch(env.FILES_URL, { cf: { cacheTtl: 300, cacheEverything: true } }); if (r.ok) { files = await r.json(); filesAt = Date.now(); } }
    entry = files && files[id];
  }
  if (!entry) return new Response("Not found", { status: 404, headers: cors() });
  let [fileId, size] = entry;
  if (size > 20 * 1024 * 1024) return new Response("Too large for bots", { status: 413, headers: cors() });
  if (fileId[0] === "@") fileId = await postFile(env, fileId);
  if (!fileId) return new Response("Telegram could not send this post", { status: 502, headers: cors() });
  const h = new Headers(); const range = request.headers.get("Range"); if (range) h.set("Range", range);
  let up, path = "";
  for (let attempt = 0; attempt < 2; attempt++) {   // a remembered address can stop working early, so ask Telegram for a new one once
    let c = paths.get(fileId);
    if (!c || Date.now() - c.t > 40 * 60000) {
      const g = await (await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/getFile?file_id=${encodeURIComponent(fileId)}`)).json();
      if (!g.ok) return new Response("Telegram could not find this file", { status: 502, headers: cors() });
      c = { p: g.result.file_path, t: Date.now() }; paths.set(fileId, c);
    }
    up = await fetch(`https://api.telegram.org/file/bot${env.BOT_TOKEN}/${c.p}`, { headers: h });
    if (up.ok) { path = c.p; break; }
    paths.delete(fileId);
  }
  if (!up.ok) return new Response("Telegram file error", { status: 502, headers: cors() });
  const out = new Headers(cors());
  for (const k of ["content-length", "content-range"]) if (up.headers.get(k)) out.set(k, up.headers.get(k));
  out.set("Accept-Ranges", "bytes");
  out.set("Content-Type", TYPES[(path.split(".").pop() || "").toLowerCase()] || "audio/mpeg");
  out.set("Cache-Control", "public, max-age=2592000");   // the sound of a post does not change
  return new Response(up.body, { status: up.status, headers: out });
}

/* ---------------- public data for the app ---------------- */
async function getCategories(env, fresh = false) {
  const c = fresh ? await kvGetFresh(env, "categories", null) : await kvGet(env, "categories", null);
  return Array.isArray(c) && c.length ? c : CATEGORIES.slice();
}
// How often the most played songs were played. The app uses it to suggest popular mezmurs.
let top = {}, topAt = 0;
async function topPlays(env) {
  if (Date.now() - topAt > 600000) {
    topAt = Date.now();
    try { const db = await activityDb(env); if (db) top = Object.fromEntries((await db.prepare("SELECT song, n FROM stat_plays WHERE day = '' ORDER BY n DESC LIMIT 200").all()).results.map((x) => [x.song, x.n])); }
    catch (e) { console.error("D1", e); }
  }
  return top;
}
async function data(env) {
  const list = (await kvGet(env, "new", [])).map(({ fid, ...rest }) => rest);
  return json({ new: list, edits: await kvGet(env, "edits", { songs: {}, artists: {} }), photos: await kvGet(env, "photos", {}), categories: await getCategories(env), top: await topPlays(env) }, 200, { "Cache-Control": "public, max-age=30" });
}
async function photo(env, key) {
  const buf = env.MEZMUR_KV ? await env.MEZMUR_KV.get("photo:" + key, { type: "arrayBuffer" }) : null;
  if (!buf) return new Response("Not found", { status: 404, headers: cors() });
  return new Response(buf, { headers: cors({ "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" }) });
}

/* ---------------- auth & admin (checks Telegram's signed login data) ---------------- */
async function hmac(key, msg) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, msg));
}
async function verifyInit(initData, env) {
  if (!initData || !env.BOT_TOKEN) return null;
  const p = new URLSearchParams(initData), hash = p.get("hash"); if (!hash) return null; p.delete("hash");
  const str = [...p.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => k + "=" + v).join("\n");
  const sig = await hmac(await hmac(enc.encode("WebAppData"), enc.encode(env.BOT_TOKEN)), enc.encode(str));
  if ([...sig].map((b) => b.toString(16).padStart(2, "0")).join("") !== hash) return null;
  if (Date.now() / 1000 - Number(p.get("auth_date")) > 86400) return null;
  try { return JSON.parse(p.get("user")); } catch { return null; }
}
async function authUser(request, env) {
  const u = await verifyInit(request.headers.get("X-Init-Data"), env);
  return u && u.id ? u : null;
}
async function adminUser(request, env) {
  const u = await authUser(request, env);
  return u && isAdmin(u, env) ? u : null;
}
function isAdmin(u, env) {
  const ids = (env.ADMIN_IDS || "").split(",").map((x) => x.trim()).filter(Boolean);
  return ids.includes(String(u.id));
}
// Everything the app needs to know about its listener, in one request when it opens.
async function whoami(request, env) {
  const u = await authUser(request, env);
  if (!u) return json({ admin: false });
  // The app keeps its own copy when something is missing. A slow database must not hold back the answer, because the admin button waits for it.
  const quiet = (p) => Promise.race([p.catch((e) => { console.error("whoami", e); return null; }), new Promise((r) => setTimeout(r, 2500, null))]);
  const [artists, recent, notify] = await Promise.all([quiet(userGet(env, u.id, "fav_artists")), quiet(recentPlays(env, u.id)), quiet(getsNotices(env, u.id)), quiet(markOnline(env, "u:" + u.id))]);
  return json({ admin: isAdmin(u, env), artists, recent, notify });
}
async function recentPlays(env, uid) {
  const db = await activityDb(env);
  return db ? (await db.prepare("SELECT song, ts FROM stat_listens WHERE user = ?1 ORDER BY ts DESC LIMIT 60").bind(uid).all()).results : null;
}
async function adminEdit(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "not admin" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const b = await request.json(), id = String(b.id || "");
  if (!/^\d+$/.test(id)) return json({ error: "bad id" }, 400);
  const ed = await kvGetFresh(env, "edits", { songs: {}, artists: {} });
  const cats = await getCategories(env, true);
  const c = cleanFields(b.fields, cats);
  if (Object.keys(c).length) ed.songs[id] = { ...(ed.songs[id] || {}), ...c };
  const ra = b.renameArtist;
  if (ra && typeof ra.from === "string" && typeof ra.to === "string") await renameArtist(env, ed, ra.from, ra.to);
  await kvPut(env, "edits", JSON.stringify(ed));
  return json({ ok: true });
}
function cleanFields(f, cats) {
  f = f || {}; const c = {};
  if (typeof f.title === "string" && f.title.trim()) c.title = f.title.trim().slice(0, 200);
  if (typeof f.artist === "string" && f.artist.trim()) c.artist = f.artist.trim().slice(0, 100);
  if (typeof f.category === "string" && (f.category === "" || cats.includes(f.category))) c.category = f.category;
  if (typeof f.lyrics === "string") c.lyrics = f.lyrics.replace(/\r/g, "").trim().slice(0, 12000);
  if (typeof f.hidden === "boolean") c.hidden = f.hidden;
  return c;
}
// Renames a singer everywhere, including songs edited by hand and names that were renamed before. Changes "ed"; the caller saves it.
async function renameArtist(env, ed, from, to) {
  from = from.trim().slice(0, 100); to = to.trim().slice(0, 100);
  if (!from || !to || from === to) return false;
  for (const k of Object.keys(ed.artists)) if (ed.artists[k] === from) ed.artists[k] = to;
  ed.artists[from] = to; delete ed.artists[to];
  for (const x of Object.values(ed.songs)) if (x.artist === from) x.artist = to;
  const photos = await kvGetFresh(env, "photos", {});
  if (photos[from] && !photos[to]) { photos[to] = photos[from]; delete photos[from]; await kvPut(env, "photos", JSON.stringify(photos)); }
  return true;
}
async function adminRenameArtist(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const b = await request.json().catch(() => ({}));
  const ed = await kvGetFresh(env, "edits", { songs: {}, artists: {} });
  if (b.undo === true) {
    if (!Object.hasOwn(ed.artists, b.from)) return json({ error: "This name was already changed back" }, 404);
    delete ed.artists[b.from];
  } else if (typeof b.from !== "string" || typeof b.to !== "string" || b.from === UNK || !(await renameArtist(env, ed, b.from, b.to))) return json({ error: "Enter a different singer name" }, 400);
  await kvPut(env, "edits", JSON.stringify(ed));
  return json({ ok: true, artists: ed.artists });
}
// Deletes songs from the app only; the Telegram posts stay. The mark in "edits" also covers songs that live in songs.json,
// and stops an edited post or a second import from bringing a deleted song back.
async function adminDelete(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const b = await request.json().catch(() => ({}));
  const ids = new Set((Array.isArray(b.ids) ? b.ids : []).map(String).filter((x) => /^\d+$/.test(x)));
  if (!ids.size || ids.size > 3000) return json({ error: "Nothing to delete" }, 400);
  const ed = await kvGetFresh(env, "edits", { songs: {}, artists: {} }), list = await kvGetFresh(env, "new", []);
  for (const id of ids) ed.songs[id] = { hidden: true, deleted: true };
  await kvPut(env, "edits", JSON.stringify(ed));
  const keep = list.filter((s) => !ids.has(String(s.id)));
  if (keep.length < list.length) { await kvPut(env, "new", JSON.stringify(keep)); newMap = null; }
  return json({ ok: true, deleted: ids.size });
}
async function adminBulk(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const b = await request.json().catch(() => ({}));
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((x) => /^\d+$/.test(x));
  const { category, artist, hidden } = b.fields || {}, c = cleanFields({ category, artist, hidden }, await getCategories(env, true));
  if (!ids.length || ids.length > 3000 || !Object.keys(c).length) return json({ error: "Nothing to change" }, 400);
  const ed = await kvGetFresh(env, "edits", { songs: {}, artists: {} });
  for (const id of ids) ed.songs[id] = { ...(ed.songs[id] || {}), ...c };
  await kvPut(env, "edits", JSON.stringify(ed));
  return json({ ok: true, changed: ids.length });
}
async function adminPhoto(request, env, url) {
  if (!(await adminUser(request, env))) return json({ error: "not admin" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const artist = (url.searchParams.get("artist") || "").trim().slice(0, 100), buf = await request.arrayBuffer();
  if (!artist || buf.byteLength < 100 || buf.byteLength > 400000) return json({ error: "bad photo" }, 400);
  const photos = await kvGetFresh(env, "photos", {}), key = "p" + Date.now().toString(36);
  await kvPut(env, "photo:" + key, buf);
  if (photos[artist]) await env.MEZMUR_KV.delete("photo:" + photos[artist]);
  photos[artist] = key;
  await kvPut(env, "photos", JSON.stringify(photos));
  return json({ ok: true, key });
}

/* ---------------- admin categories ---------------- */
async function adminCreateCategory(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const b = await request.json().catch(() => ({}));
  const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 80) return json({ error: "Category name must be 1–80 characters" }, 400);
  const reserved = ["all", "uncategorized", "♥ favorites", "favorites"];
  if (reserved.includes(name.toLowerCase())) return json({ error: "That category name is reserved" }, 400);
  const cats = await getCategories(env, true);
  if (cats.some((c) => c.toLowerCase() === name.toLowerCase())) return json({ error: "Category already exists" }, 409);
  cats.push(name);
  await kvPut(env, "categories", JSON.stringify(cats));
  return json({ ok: true, categories: cats }, 201);
}
async function adminDeleteCategory(request, env, rawId) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const target = (rawId || "").trim();
  const cats = await getCategories(env, true);
  const idx = cats.findIndex((c) => c === target || c.toLowerCase() === target.toLowerCase());
  if (idx < 0) return json({ error: "Category not found" }, 404);
  const removed = cats.splice(idx, 1)[0];
  await kvPut(env, "categories", JSON.stringify(cats));
  let reassigned = 0;
  const ed = await kvGetFresh(env, "edits", { songs: {}, artists: {} });
  let edChanged = false;
  for (const id of Object.keys(ed.songs || {})) {
    if (ed.songs[id] && ed.songs[id].category === removed) {
      ed.songs[id].category = "";
      edChanged = true;
      reassigned++;
    }
  }
  if (edChanged) await kvPut(env, "edits", JSON.stringify(ed));
  const list = await kvGetFresh(env, "new", []);
  let listChanged = false;
  for (const s of list) {
    if (s.category === removed) {
      s.category = "";
      listChanged = true;
      reassigned++;
    }
  }
  if (listChanged) await kvPut(env, "new", JSON.stringify(list));
  return json({ ok: true, categories: cats, reassigned });
}

/* ---------------- what one listener saved: playlists and followed singers ----------------
   Kept in D1, because KV allows only 1,000 writes a day and can return an old copy just after a change.
   Lists saved in KV before that are read from there until the listener changes them; the KV copy stays as a backup. */
async function userGet(env, uid, k) {
  if (env.db) {
    const db = await activityDb(env); if (!db) throw new Error("D1 not available");
    const row = await db.prepare("SELECT v FROM user_data WHERE user = ?1 AND k = ?2").bind(+uid, k).first();
    if (row) return JSON.parse(row.v);
  }
  return kvGetFresh(env, k + ":" + uid, []);
}
async function userPut(env, uid, k, v) {
  if (!env.db) return kvPut(env, k + ":" + uid, JSON.stringify(v));
  await env.db.prepare("INSERT INTO user_data VALUES (?1, ?2, ?3) ON CONFLICT DO UPDATE SET v = excluded.v").bind(+uid, k, JSON.stringify(v)).run();
}

/* ---------------- daily message to listeners who asked for it ----------------
   At most one message a day: the feast of the day and the mezmurs posted the day before. */
const APP_LINK = "https://t.me/my_mezmur_12_bot/Mezmur";
const MONTHS = ["መስከረም", "ጥቅምት", "ኅዳር", "ታኅሣሥ", "ጥር", "የካቲት", "መጋቢት", "ሚያዝያ", "ግንቦት", "ሰኔ", "ሐምሌ", "ነሐሴ", "ጳጉሜን"];
const SAINT_DAYS = { 5: "የአቡነ ገብረ መንፈስ ቅዱስ", 7: "የቅድስት ሥላሴ", 12: "የቅዱስ ሚካኤል", 16: "የኪዳነ ምሕረት", 19: "የቅዱስ ገብርኤል", 21: "የእመቤታችን ቅድስት ማርያም", 22: "የቅዱስ ዑራኤል", 23: "የቅዱስ ጊዮርጊስ", 24: "የአቡነ ተክለ ሃይማኖት", 27: "የመድኃኔ ዓለም", 28: "የአማኑኤል" };
const FEASTS = { "1-1": "ለአዲሱ ዓመት", "1-17": "ለመስቀል በዓል", "3-21": "ለጽዮን ማርያም በዓል", "5-11": "ለጥምቀት በዓል", "12-13": "ለደብረ ታቦር በዓል" };
const EASTER_FEASTS = { "-7": "ለሆሣዕና በዓል", 0: "ለትንሣኤ በዓል", 39: "ለዕርገት በዓል", 49: "ለጰራቅሊጦስ በዓል" };
const ethiopianDay = (now) => Math.floor((now + 3 * 36e5) / 864e5);   // days since 1970, on the calendar in Ethiopia
function easter(year) {   // Orthodox Easter as days since 1970
  const d = (19 * (year % 19) + 15) % 30, e = (2 * (year % 4) + 4 * (year % 7) - d + 34) % 7, n = d + e + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, n % 31 + 1) / 864e5 + 13;   // shortcut: the calendars are 13 days apart until the year 2100
}
export function feastText(day) {
  const r = (day + 2440588 - 1723856) % 1461, n = r % 365 + 365 * Math.floor(r / 1460), m = Math.floor(n / 30) + 1, d = n % 30 + 1, g = new Date(day * 864e5);
  const feast = EASTER_FEASTS[day - easter(g.getUTCFullYear())] || (g.getUTCMonth() === 0 && g.getUTCDate() === 7 ? "ለልደት (ገና) በዓል" : FEASTS[m + "-" + d]);
  if (feast) return `🎉 እንኳን ${feast} አደረሳችሁ!`;
  return SAINT_DAYS[d] && m < 13 ? `🕊 ዛሬ ${MONTHS[m - 1]} ${d}፣ ${SAINT_DAYS[d]} መታሰቢያ ቀን ነው።` : "";
}
async function dailyText(env, day) {
  const eve = new Date((day - 1) * 864e5).toISOString().slice(0, 10), ed = await kvGet(env, "edits", {}), parts = [feastText(day)];
  const songs = (await kvGet(env, "new", [])).filter((s) => s.date === eve).map((s) => ({ ...s, artist: ((ed.artists || {})[s.artist]) || s.artist, ...((ed.songs || {})[s.id]) })).filter((s) => !s.hidden && !s.deleted);
  if (songs.length) parts.push(`🎵 አዲስ መዝሙር (${songs.length})\n` + songs.slice(0, 5).map((s) => "• " + s.title + (s.artist && s.artist !== UNK ? " — " + s.artist : "")).join("\n") + (songs.length > 5 ? "\n…" : ""));
  return { text: parts.filter(Boolean).join("\n\n"), link: APP_LINK + (songs.length === 1 ? "?startapp=" + songs[0].id : "") };
}
// shortcut: 25 listeners a minute, about 4,500 a morning. The free plan allows 50 requests to Telegram in one run; use Queues when more people ask.
async function sendDaily(env, now) {
  const day = ethiopianDay(now), { text, link } = await dailyText(env, day); if (!text) return;
  const db = await activityDb(env); if (!db) return;
  // The day is written first, so two runs at the same time cannot send the same message twice.
  const { results } = await db.prepare("UPDATE notify SET day = ?1 WHERE user IN (SELECT user FROM notify WHERE day < ?1 LIMIT 25) RETURNING user").bind(day).all();
  const gone = [], again = [];
  await Promise.all(results.map(async ({ user }) => {
    const r = await tgApi(env, "sendMessage", { chat_id: user, text, reply_markup: { inline_keyboard: [[{ text: "🎧 መዝሙር ያዳምጡ", url: link }]] } });
    if (r.ok) return;
    if (r.error_code === 403 || r.error_code === 400) gone.push(user); else if (r.error_code === 429 || r.error_code >= 500) again.push(user);
    else console.error("notify", r.error_code, r.description);
  }));
  const changes = [...gone.map((u) => db.prepare("DELETE FROM notify WHERE user = ?1").bind(u)), ...again.map((u) => db.prepare("UPDATE notify SET day = 0 WHERE user = ?1").bind(u))];
  if (changes.length) await db.batch(changes);
}
async function getsNotices(env, uid) {
  const db = await activityDb(env); if (!db) return null;
  return !!(await db.prepare("SELECT user FROM notify WHERE user = ?1").bind(+uid).first());
}
async function setNotify(request, env) {
  const u = await authUser(request, env); if (!u) return json({ error: "Open the app in Telegram" }, 401);
  const db = await activityDb(env); if (!db) return json({ error: "እባክዎ ትንሽ ቆይተው ይሞክሩ።" }, 503);
  if (!(await request.json().catch(() => ({}))).on) { await db.prepare("DELETE FROM notify WHERE user = ?1").bind(+u.id).run(); return json({ notify: false }); }
  if (await getsNotices(env, u.id)) return json({ notify: true });
  // The first message also shows whether the bot may write to this person at all.
  const r = await tgApi(env, "sendMessage", { chat_id: u.id, text: "🔔 ማሳወቂያ በርቷል። በበዓላት ቀን እና አዲስ መዝሙር ሲጨመር ጠዋት አንድ መልእክት ይደርስዎታል።\n\nለማቆም /stop ብለው ይላኩ።" });
  if (!r.ok) return json({ error: "ቦቱ መልእክት እንዲልክልዎ አልተፈቀደም። ቦቱን ከፍተው Start ይጫኑ፣ ከዚያ እንደገና ይሞክሩ።" }, 409);
  await db.prepare("INSERT OR IGNORE INTO notify VALUES (?1, ?2)").bind(+u.id, ethiopianDay(Date.now())).run();
  return json({ notify: true });
}

/* ---------------- user playlists (strictly scoped by userId) ---------------- */
async function requirePlaylistUser(request, env) {
  const u = await authUser(request, env);
  if (!u) return { err: json({ error: "Sign in via Telegram to use playlists" }, 401) };
  return { uid: String(u.id) };
}
async function getPlaylists(request, env) {
  const { err, uid } = await requirePlaylistUser(request, env); if (err) return err;
  return json({ playlists: await userGet(env, uid, "playlists") });
}
async function createPlaylist(request, env) {
  const { err, uid } = await requirePlaylistUser(request, env); if (err) return err;
  const b = await request.json().catch(() => ({}));
  const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 60) return json({ error: "Playlist name must be 1–60 characters" }, 400);
  const lists = await userGet(env, uid, "playlists");
  if (lists.length >= 100) return json({ error: "You already have 100 playlists" }, 400);
  const now = Date.now();
  const playlist = { id: "pl_" + now.toString(36) + Math.random().toString(36).slice(2, 6), userId: uid, name, items: [], createdAt: now, updatedAt: now };
  lists.push(playlist);
  await userPut(env, uid, "playlists", lists);
  return json({ ok: true, playlist, playlists: lists }, 201);
}
async function renamePlaylist(request, env, id) {
  const { err, uid } = await requirePlaylistUser(request, env); if (err) return err;
  const b = await request.json().catch(() => ({}));
  const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 60) return json({ error: "Playlist name must be 1–60 characters" }, 400);
  const lists = await userGet(env, uid, "playlists");
  const p = lists.find((x) => x.id === id && (!x.userId || x.userId === uid));
  if (!p) return json({ error: "Playlist not found" }, 404);
  p.name = name; p.updatedAt = Date.now();
  await userPut(env, uid, "playlists", lists);
  return json({ ok: true, playlist: p, playlists: lists });
}
async function deletePlaylist(request, env, id) {
  const { err, uid } = await requirePlaylistUser(request, env); if (err) return err;
  const lists = await userGet(env, uid, "playlists");
  const idx = lists.findIndex((x) => x.id === id && (!x.userId || x.userId === uid));
  if (idx < 0) return json({ error: "Playlist not found" }, 404);
  lists.splice(idx, 1);
  await userPut(env, uid, "playlists", lists);
  return json({ ok: true, playlists: lists });
}
async function addPlaylistItem(request, env, id) {
  const { err, uid } = await requirePlaylistUser(request, env); if (err) return err;
  const b = await request.json().catch(() => ({}));
  const mezmurId = String(b.mezmurId || "").trim();
  if (!/^\d{1,15}$/.test(mezmurId)) return json({ error: "mezmurId required" }, 400);
  const lists = await userGet(env, uid, "playlists");
  const p = lists.find((x) => x.id === id && (!x.userId || x.userId === uid));
  if (!p) return json({ error: "Playlist not found" }, 404);
  if (p.items.length >= 1000) return json({ error: "This playlist is full (1,000 mezmurs)" }, 400);
  if (!p.items.includes(mezmurId)) { p.items.push(mezmurId); p.updatedAt = Date.now(); await userPut(env, uid, "playlists", lists); }
  return json({ ok: true, playlists: lists });
}
async function removePlaylistItem(request, env, id, mezmurId) {
  const { err, uid } = await requirePlaylistUser(request, env); if (err) return err;
  const lists = await userGet(env, uid, "playlists");
  const p = lists.find((x) => x.id === id && (!x.userId || x.userId === uid));
  if (!p) return json({ error: "Playlist not found" }, 404);
  const next = p.items.filter((x) => x !== String(mezmurId));
  if (next.length !== p.items.length) { p.items = next; p.updatedAt = Date.now(); await userPut(env, uid, "playlists", lists); }
  return json({ ok: true, playlists: lists });
}

/* ---------------- favorite artists ---------------- */
async function followArtist(request, env, artist, on) {
  const u = await authUser(request, env);
  if (!u) return json({ error: "Sign in via Telegram to follow singers" }, 401);
  const name = artist.trim().slice(0, 100);
  if (!name) return json({ error: "Artist required" }, 400);
  const old = await userGet(env, u.id, "fav_artists"), list = old.filter((x) => x !== name);
  if (on) list.push(name);
  if (list.length > 500) return json({ error: "You already follow 500 singers" }, 400);
  if (old.includes(name) !== on) await userPut(env, u.id, "fav_artists", list);
  return json({ ok: true, artists: list });
}

/* ---------------- activity database (D1) ---------------- */
const DB_VERSION = "tables3";   // change this name when a table is added below
let dbReady = false;
// Returns the database with its tables ready, or null when none is connected. The app keeps working without it.
async function activityDb(env) {
  if (!env.db) return null;
  try { if (!dbReady) { await prepareDb(env); dbReady = true; } return env.db; } catch (e) { console.error("D1", e); return null; }
}
async function prepareDb(env) {
  if (await env.db.prepare("SELECT k FROM stat_meta WHERE k = ?1").bind(DB_VERSION).first().catch(() => null)) return;
  await env.db.batch([
    // day '' holds the all-time total of a song
    "CREATE TABLE IF NOT EXISTS stat_plays (day TEXT, song INTEGER, n INTEGER NOT NULL, PRIMARY KEY (day, song)) WITHOUT ROWID",
    "CREATE TABLE IF NOT EXISTS stat_recent (actor TEXT, song INTEGER, ts INTEGER NOT NULL, PRIMARY KEY (actor, song)) WITHOUT ROWID",
    "CREATE TABLE IF NOT EXISTS stat_online (actor TEXT PRIMARY KEY, ts INTEGER NOT NULL) WITHOUT ROWID",
    "CREATE TABLE IF NOT EXISTS stat_listens (user INTEGER, ts INTEGER, song INTEGER, artist TEXT, category TEXT, seconds INTEGER, completed INTEGER, skipped INTEGER, replayed INTEGER, PRIMARY KEY (user, ts)) WITHOUT ROWID",
    "CREATE TABLE IF NOT EXISTS post_files (post TEXT PRIMARY KEY, fid TEXT NOT NULL) WITHOUT ROWID",
    "CREATE TABLE IF NOT EXISTS user_data (user INTEGER, k TEXT, v TEXT NOT NULL, PRIMARY KEY (user, k)) WITHOUT ROWID",
    "CREATE TABLE IF NOT EXISTS notify (user INTEGER PRIMARY KEY, day INTEGER NOT NULL)",
    "CREATE TABLE IF NOT EXISTS stat_meta (k TEXT PRIMARY KEY)",
  ].map((q) => env.db.prepare(q)));
  await copyOldNumbers(env);
  await env.db.prepare("INSERT OR IGNORE INTO stat_meta VALUES (?1)").bind(DB_VERSION).run();
}
async function copyOldNumbers(env) {
  if (await env.db.prepare("SELECT k FROM stat_meta WHERE k = 'kv_copied'").first()) return;
  // One-time copy of the old numbers from KV, which are left there as a backup.
  const plays = [], listens = [], counts = env.MEZMUR_KV ? await kvGetFresh(env, "play_counts", {}) : {};
  for (const [id, c] of Object.entries(counts)) {
    plays.push(["", +id, c.total || 0]);
    for (const [day, n] of Object.entries(c.days || {})) plays.push([day, +id, n]);
  }
  // shortcut: copies the history of the first 900 listeners (one request may read about 1000 keys), copy in pages if there are ever more
  const keys = env.MEZMUR_KV ? (await env.MEZMUR_KV.list({ prefix: "listen:", limit: 900 })).keys : [];
  await Promise.all(keys.map(async ({ name }) => {
    for (const h of await kvGetFresh(env, name, [])) listens.push([+name.slice(7), h.ts, +h.mezmurId, h.artist, h.category, h.durationSeconds, +!!h.completed, +!!h.skipped, +!!h.replayed]);
  }));
  const from = (table, n) => `INSERT INTO ${table} SELECT ${Array.from({ length: n }, (_, i) => `value ->> ${i}`)} FROM json_each(?1) WHERE true`;
  const listenParts = []; for (let i = 0; i < listens.length; i += 4000) listenParts.push(listens.slice(i, i + 4000));
  // A batch is all or nothing. If two copies run at once, the second fails on stat_meta and changes nothing.
  try {
    await env.db.batch([
      env.db.prepare("INSERT INTO stat_meta VALUES ('kv_copied')"),
      env.db.prepare(from("stat_plays", 3) + " ON CONFLICT DO UPDATE SET n = n + excluded.n").bind(JSON.stringify(plays)),
      ...listenParts.map((x) => env.db.prepare(from("stat_listens", 9) + " ON CONFLICT DO NOTHING").bind(JSON.stringify(x))),
    ]);
  } catch (e) { if (!(await env.db.prepare("SELECT k FROM stat_meta WHERE k = 'kv_copied'").first())) throw e; }
}

/* ---------------- listening events & debounced play counts ---------------- */
function actorIdOf(request, u) {
  if (u && u.id) return "u:" + u.id;
  const cid = (request.headers.get("X-Client-Id") || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
  if (cid) return "c:" + cid;
  const ip = request.headers.get("CF-Connecting-IP") || "anon";
  return "ip:" + ip.slice(0, 45);
}
function dayKey(ts = Date.now()) { return new Date(ts).toISOString().slice(0, 10); }
async function logListenEvent(request, env) {
  const db = await activityDb(env);
  if (!db) return json({ error: "D1 not connected" }, 503);
  const u = await authUser(request, env);
  const b = await request.json().catch(() => ({}));
  const mezmurId = String(b.mezmurId || "").trim();
  if (!/^\d+$/.test(mezmurId)) return json({ error: "Invalid mezmurId" }, 400);
  const artist = typeof b.artist === "string" ? b.artist.trim().slice(0, 100) : "";
  const category = typeof b.category === "string" ? b.category.trim().slice(0, 80) : "";
  if (b.eventType !== "start" && b.eventType !== "replay") return json({ ok: true, counted: false });
  const now = Date.now();
  // The same listener counts once per 30 seconds for a song: the update changes nothing when the last play is newer than that.
  const r = await db.prepare("INSERT INTO stat_recent VALUES (?1, ?2, ?3) ON CONFLICT DO UPDATE SET ts = excluded.ts WHERE excluded.ts - ts >= 30000").bind(actorIdOf(request, u), +mezmurId, now).run();
  const counted = r.meta.changes > 0;
  if (counted) await db.batch([
    db.prepare("INSERT INTO stat_plays VALUES ('', ?1, 1), (?2, ?1, 1) ON CONFLICT DO UPDATE SET n = n + 1").bind(+mezmurId, dayKey(now)),
    // shortcut: old history rows are kept (only the newest 60 per listener are read), delete old ones if the database gets big
    ...(u ? [db.prepare("INSERT OR IGNORE INTO stat_listens VALUES (?1, ?2, ?3, ?4, ?5, 0, 0, 0, ?6)").bind(u.id, now, +mezmurId, artist, category, +(b.eventType === "replay"))] : []),
  ]);
  return json({ ok: true, counted });
}

/* ---------------- all songs, for finding duplicates and the spelling of a singer ---------------- */
async function getCatalog(env) {
  if (!catalog || Date.now() - catalogAt > 300000) {
    const songsUrl = env.SONGS_URL || (env.FILES_URL ? env.FILES_URL.replace(/files\.json(\?.*)?$/, "songs.json") : "https://mikiyastefera2-art.github.io/Mezmur/songs.json");
    try {
      const r = await fetch(songsUrl, { cf: { cacheTtl: 300, cacheEverything: true } });
      if (r.ok) { const d = await r.json(); if (Array.isArray(d.songs)) { catalog = d.songs; catalogAt = Date.now(); } }
    } catch {}
  }
  const base = (catalog || []).map((s) => ({ ...s }));
  const newSongs = (await kvGet(env, "new", [])).map(({ fid, size, ...rest }) => rest);
  const ed = await kvGet(env, "edits", { songs: {}, artists: {} });
  const amap = ed.artists || {}, smap = ed.songs || {};
  for (const n of newSongs) {
    const ex = base.find((x) => x.id === n.id);
    if (!ex) base.push(n);
    else { ["title", "category", "lyrics", "dur"].forEach((k) => { if (n[k]) ex[k] = n[k]; }); if (n.artist && n.artist !== UNK) ex.artist = n.artist; }
  }
  return base.map((x) => {
    if (amap[x.artist]) x.artist = amap[x.artist];
    if (smap[x.id]) Object.assign(x, smap[x.id]);
    return x;
  }).filter((x) => !x.hidden);
}
/* ---------------- presence & admin analytics ---------------- */
// The app says it is open when it starts and every 5 minutes, so "online" means seen in the last 6 minutes.
const ONLINE = 6 * 60000;
async function markOnline(env, actor) {
  const db = await activityDb(env);
  if (db) await db.prepare("INSERT INTO stat_online VALUES (?1, ?2) ON CONFLICT DO UPDATE SET ts = excluded.ts").bind(actor, Date.now()).run();
}
// Errors from the app on people's phones, kept 7 days in KV as "err:...". Only the error text and the phone's browser version, nobody's name or number.
const errorsSeen = new Set();
async function saveError(request, env) {
  if (!(await authUser(request, env))) return json({ error: "Open the app from Telegram" }, 401);
  const b = await request.json().catch(() => ({})), text = String(b.text || "").slice(0, 1000), agent = String(b.agent || "").slice(0, 200);
  const id = [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)))].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join(""), key = "err:" + id;
  // shortcut: at most 20 different errors per running copy of the Worker, so errors cannot use up the daily KV writes. Move to D1 if more are needed.
  if (!text || errorsSeen.has(id) || errorsSeen.size >= 20) return json({ ok: true });
  errorsSeen.add(id);
  if (!(await env.MEZMUR_KV.get(key))) await env.MEZMUR_KV.put(key, JSON.stringify({ text, agent, ts: Date.now() }), { expirationTtl: 604800 });
  return json({ ok: true });
}
async function presenceHeartbeat(request, env) {
  await markOnline(env, actorIdOf(request, await authUser(request, env)));
  return json({ ok: true, ts: Date.now() });
}
async function adminAnalytics(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  const db = await activityDb(env);
  if (!db) return json({ error: "The D1 database is not connected or has reached its daily limit" }, 503);
  const now = Date.now(), min = 60000, d7 = dayKey(now - 6 * 86400000), d30 = dayKey(now - 29 * 86400000);
  const [, , online, songs, days] = (await db.batch([
    db.prepare("DELETE FROM stat_online WHERE ts < ?1").bind(now - ONLINE),
    db.prepare("DELETE FROM stat_recent WHERE ts < ?1").bind(now - min),
    db.prepare("SELECT count(*) AS now FROM stat_online"),
    db.prepare("SELECT song, sum(iif(day = '', n, 0)) AS total, sum(iif(day >= ?1, n, 0)) AS plays7d, sum(iif(day >= ?2, n, 0)) AS plays30d FROM stat_plays WHERE day = '' OR day >= ?2 GROUP BY song").bind(d7, d30),
    db.prepare("SELECT day, sum(n) AS n FROM stat_plays WHERE day >= ?1 GROUP BY day").bind(d30),
  ])).map((r) => r.results);
  const plays = Object.fromEntries(songs.map(({ song, ...p }) => [song, p])), daily = Object.fromEntries(days.map((x) => [x.day, x.n]));
  return json({ online: online[0], plays, daily, today: dayKey(now), version: VERSION, generatedAt: now });
}

/* ---------------- multi-channel & deduplication ---------------- */
function normChannel(c) { return String(c || "").trim().replace(/^@/, "").toLowerCase(); }
async function getChannels(env, fresh = false) {
  const base = [CHANNEL, ...((env.EXTRA_CHANNELS || "").split(",").map(normChannel))];
  const kv = env.MEZMUR_KV ? (fresh ? await kvGetFresh(env, "channels", []) : await kvGet(env, "channels", [])) : [];
  return [...new Set([...base, ...(Array.isArray(kv) ? kv : [])].map(normChannel).filter(Boolean))];
}
async function adminGetChannels(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  return json({ primary: CHANNEL, channels: await getChannels(env, true) });
}
async function adminAddChannel(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const b = await request.json().catch(() => ({}));
  const ch = normChannel((b.channel || "").replace(/^https?:\/\/t\.me\//i, "").split("/")[0]);
  if (!ch || !/^[a-z0-9_]{4,64}$/.test(ch)) return json({ error: "Enter a valid channel username (e.g. my_mezmur_channel)" }, 400);
  const list = await kvGetFresh(env, "channels", []);
  if (!list.includes(ch) && ch !== CHANNEL) { list.push(ch); await kvPut(env, "channels", JSON.stringify(list)); }
  return json({ ok: true, channels: await getChannels(env, true) });
}
async function adminRemoveChannel(request, env, rawName) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const ch = normChannel(rawName);
  if (ch === CHANNEL) return json({ error: "Cannot remove primary channel" }, 400);
  const list = (await kvGetFresh(env, "channels", [])).filter((x) => normChannel(x) !== ch);
  await kvPut(env, "channels", JSON.stringify(list));
  return json({ ok: true, channels: await getChannels(env, true) });
}
async function adminDedupe(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const b = await request.json().catch(() => ({}));
  const hideIds = Array.isArray(b.hideIds) ? b.hideIds.map((x) => String(x)).filter((x) => /^\d+$/.test(x)) : [];
  if (!hideIds.length) return json({ error: "No duplicate IDs provided" }, 400);
  const ed = await kvGetFresh(env, "edits", { songs: {}, artists: {} });
  for (const id of hideIds) ed.songs[id] = { ...(ed.songs[id] || {}), hidden: true };
  await kvPut(env, "edits", JSON.stringify(ed));
  return json({ ok: true, hidden: hideIds.length });
}

// Letters that sound the same (ሐ ኀ ሀ, ሠ ሰ, ዐ አ, ፀ ጸ) count as one letter.
const TWIN = { 0x1210: 0x1200, 0x1280: 0x1200, 0x1220: 0x1230, 0x12D0: 0x12A0, 0x1340: 0x1338 };
const normKey = (s) => String(s || "").toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, "").replace(/[ሐ-ሗኀ-ኇሠ-ሧዐ-ዖፀ-ፆ]/g, c => { const n = c.charCodeAt(0); return String.fromCharCode(TWIN[n & ~7] + (n & 7)); }).replace(/ሀ/g, "ሃ").replace(/ኣ/g, "አ");
/* Titles in front of a singer's name (ሊቀ መዘምራን, ዘማሪት, ዲ/ን ...). They are not part of the name: "ዘማሪ ዲ/ን አቤል መክብብ" and "ዲያቆን አቤል መክብብ" are one singer.
   The same list is in admin.js. */
const TITLES = /^(?:[^\p{L}]*በ?(?:ዘማሪት|ዘማሪያን|ዘማርያን|ዘማሪ|ዘ\/ት|ዘ\/ዲ\/ን|ዘ\/ዲ|(?:ሊቀ|በኩረ)[\s_\-]*መዘም?ራን|ል\/መ|ሊቀ[\s_\-]*(?:መዘምር|ዲያቆናት|ጉባኤ|ብርሃናት|ካህናት|ልሳናት|ጠበብት)|ጸ[ሐሀ]ፌ[\s_\-]*ት[ዕእ]ዛዝ|መጋቤ[\s_\-]*(?:ምሥጢር|ምስጢር|ሐዲስ|ሃዲስ|ስብሐት|ብሉይ)|መምህርት|መምህር|መሪጌታ|መ[\/.]ር|ዲያቆን|ዲያቆናት|ዲ[\/.]\s*ን|ዲን|ቀሲስ|ቄስ|ቀ\/ስ|ሲስተር|ሲ\/ር|ዶ\/ር|አርቲስት|ወ\/ሮ)(?=[^\p{L}]|$)|[^\p{L}]*በ?ዲ\/(?!ን))+[^\p{L}]*/u;
const singerKey = (a) => normKey(String(a || "").replace(TITLES, "").replace(/\(.*?\)/g, "").replace(/ገ\s*\/\s*/g, "ገብረ").replace(/ወ\s*\/\s*/g, "ወልደ").replace(/ኃ\s*\/\s*/g, "ኃይለ").replace(/ተ\s*\/\s*/g, "ተክለ")).replace(/[\u1200-\u135a]/g, (c) => String.fromCharCode(c.charCodeAt(0) & ~7)).replace(/ተደረሰ/g, "ተወደረሰ");
function findDuplicate(candidate, existingList) {
  const cTitle = normKey(candidate.title);
  const cArtist = candidate.artist === UNK ? "" : singerKey(candidate.artist);
  const cDur = Number(candidate.dur) || 0;
  for (const ex of existingList) {
    if (ex.hidden) continue;
    if (candidate.fuid && ex.fuid && candidate.fuid === ex.fuid) return ex;
    const eTitle = normKey(ex.title);
    if (!cTitle || cTitle !== eTitle) continue;
    const eArtist = ex.artist === UNK ? "" : singerKey(ex.artist);
    const sameArtist = !cArtist || !eArtist || cArtist === eArtist;
    const closeDur = !cDur || !ex.dur || Math.abs(cDur - Number(ex.dur)) <= 3;
    if (sameArtist && closeDur) return ex;
  }
  return null;
}
// Gives a new song the spelling of its singer that the app already uses, so one singer does not get two pages.
async function useKnownSinger(env, song) {
  const k = song && song.artist !== UNK && singerKey(song.artist); if (!k) return song;
  const names = {};
  for (const s of await getCatalog(env)) names[s.artist] = (names[s.artist] || 0) + 1;
  const best = Object.keys(names).filter((n) => n !== UNK && singerKey(n) === k).sort((a, b) => names[b] - names[a])[0];
  return best ? { ...song, artist: best } : song;
}
function songIdFor(chatUsername, messageId, channelIndex) {
  const ch = normChannel(chatUsername);
  if (!ch || ch === CHANNEL) return messageId;
  let h = 0;
  for (let i = 0; i < ch.length; i++) h = (h * 31 + ch.charCodeAt(i)) % 9000;
  return 100000000 + (h + channelIndex) * 1000000 + (Number(messageId) % 1000000);
}
const channelIndex = (channels, ch) => { const i = channels.indexOf(ch); return i < 0 ? 99 : i; };
async function replyBot(env, chatId, text) {
  if (!env.BOT_TOKEN || !chatId) return;
  await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  }).catch(() => {});
}

/* ---------------- import old posts ----------------
   Bots cannot list a channel's history. Instead the bot forwards each old post to the admin's own chat,
   reads the song from the copy, and deletes the copy straight away. */
async function tgApi(env, method, body) {
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
    return await r.json();
  } catch { return { ok: false, error_code: 0, description: "Telegram did not answer" }; }
}
async function importStart(request, env) {
  const u = await adminUser(request, env);
  if (!u) return { err: json({ error: "Admin access required" }, 403) };
  if (!env.MEZMUR_KV) return { err: json({ error: "KV not connected" }, 500) };
  const b = await request.json().catch(() => ({})), ch = normChannel(b.channel);
  if (!/^[a-z0-9_]{4,64}$/.test(ch)) return { err: json({ error: "Enter the channel username, for example @my_channel" }, 400) };
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter((x) => Number.isInteger(x) && x > 0);
  return { u, ch, ids };
}
async function importCheck(request, env) {
  const { err, u, ch } = await importStart(request, env); if (err) return err;
  const [me, chat, dm] = await Promise.all([tgApi(env, "getMe"), tgApi(env, "getChat", { chat_id: "@" + ch }), tgApi(env, "sendChatAction", { chat_id: u.id, action: "typing" })]);
  const bot = (me.result && me.result.username) || "";
  if (!chat.ok) return json({ error: "Telegram could not find @" + ch + ". Check the spelling. Private channels have no username, so use the forward method for them." }, 404);
  if (chat.result.type !== "channel") return json({ error: "@" + ch + " is not a channel" }, 400);
  if (!dm.ok) return json({ error: "Open @" + bot + " in Telegram, press Start, then try again. The bot needs that to read the posts for you." }, 400);
  const mem = me.ok ? await tgApi(env, "getChatMember", { chat_id: "@" + ch, user_id: me.result.id }) : { ok: false };
  return json({ channel: ch, title: chat.result.title || ch, bot, botAdmin: !!(mem.ok && mem.result.status === "administrator"), locked: !!chat.result.has_protected_content });
}
// true = the post exists, false = deleted or never existed, null = could not tell
async function postExists(ch, id) {
  try {
    const t = await (await fetch(`https://t.me/${ch}/${id}?embed=1&mode=tme`)).text();
    return t.includes("tgme_widget_message_error") ? false : t.includes("data-post=") ? true : null;
  } catch { return null; }
}
async function importExists(request, env) {
  const { err, ch, ids } = await importStart(request, env); if (err) return err;
  const list = ids.slice(0, 40), found = await Promise.all(list.map((id) => postExists(ch, id)));
  if (list.length && found.every((x) => x === null)) return json({ error: "Could not look up the newest post" }, 502);
  return json({ ids: list.filter((_, i) => found[i]) });
}
async function importFetch(request, env) {
  const { err, u, ch, ids } = await importStart(request, env); if (err) return err;
  const list = ids.slice(0, 20), found = await Promise.all(list.map((id) => postExists(ch, id)));
  const idx = channelIndex(await getChannels(env, true), ch), songs = [], copies = [];
  let done = 0, blocked = 0, retryAfter = 0, error = "";
  for (; done < list.length; done++) {
    if (found[done] === false) continue;
    const id = list[done], r = await tgApi(env, "forwardMessage", { chat_id: u.id, from_chat_id: "@" + ch, message_id: id, disable_notification: true });
    if (r.ok) {
      const m = r.result; copies.push(m.message_id);
      if (!m.audio && m.document && /^audio\//.test(m.document.mime_type || "")) m.audio = m.document;
      if (!m.audio) continue;
      const song = songIdFor(ch, id, idx);
      songs.push(await useKnownSinger(env, parseSong(m, ch, song, id) || parseSong({ ...m, caption: "", audio: { ...m.audio, title: "መዝሙር " + id } }, ch, song, id)));
      continue;
    }
    if (r.error_code === 429) { retryAfter = (r.parameters && r.parameters.retry_after) || 5; break; }
    if (r.error_code === 0 || r.error_code >= 500) { retryAfter = 3; break; }
    const d = r.description || "";
    if (r.error_code === 401 || r.error_code === 403 || /chat not found|not a member|kicked/i.test(d)) { error = "Telegram refused: " + d + ". Make the bot an admin of @" + ch + " and press Start in the bot's chat."; break; }
    if (/can't be forwarded|protected|forwards_restricted/i.test(d)) blocked++;
  }
  if (copies.length) await tgApi(env, "deleteMessages", { chat_id: u.id, message_ids: copies });
  return json({ songs, done, blocked, retryAfter, error });
}
async function importSave(request, env) {
  if (!(await adminUser(request, env))) return json({ error: "Admin access required" }, 403);
  if (!env.MEZMUR_KV) return json({ error: "KV not connected" }, 500);
  const b = await request.json().catch(() => ({})), cats = await getCategories(env, true);
  const text = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");
  const songs = (Array.isArray(b.songs) ? b.songs : []).slice(0, 500).filter((x) => x && Number.isSafeInteger(x.id) && x.id > 0 && /^[\w-]{10,200}$/.test(x.fid || "") && text(x.title, 200)).map((x) => {
    const o = { id: x.id, title: text(x.title, 200), artist: text(x.artist, 100) || UNK, category: cats.includes(x.category) ? x.category : "", lyrics: text(x.lyrics, 12000), dur: Number(x.dur) || 0, date: /^\d{4}-\d\d-\d\d$/.test(x.date) ? x.date : "", fid: x.fid, fuid: text(x.fuid, 60), size: Number(x.size) || 0 };
    const ch = normChannel(x.channel); if (/^[a-z0-9_]{4,64}$/.test(ch) && ch !== CHANNEL) { o.channel = ch; o.msgId = Number(x.msgId) || 0; }
    return o;
  });
  if (!songs.length) return json({ error: "No songs to import" }, 400);
  const list = await kvGetFresh(env, "new", []);
  // Storage can briefly return an older copy. Saving over it would lose the previous part, so the app waits and tries again.
  if (list.length < (Number(b.expect) || 0)) return json({ error: "Storage is still catching up", wait: true }, 409);
  const have = new Set(list.map((x) => x.id)); let added = 0;
  for (const o of songs) if (!have.has(o.id)) { have.add(o.id); list.push(o); added++; }
  try { await kvPut(env, "new", JSON.stringify(list)); }
  catch (e) { return json({ error: "Cloudflare did not save the songs (" + String(e.message || e).slice(0, 120) + "). The free plan has a daily limit; try again later." }, 507); }
  newMap = null;
  return json({ ok: true, added, total: list.length });
}

/* ---------------- new channel posts & admin forwards ---------------- */
async function webhook(request, env) {
  if (!env.WEBHOOK_SECRET || request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET) return new Response("no", { status: 403 });
  const u = await request.json();
  const cp = u.channel_post || u.edited_channel_post;
  const dm = u.message;

  if (cp && cp.audio && env.MEZMUR_KV) {
    const channels = await getChannels(env, true);
    const ch = normChannel(cp.chat && cp.chat.username);
    const chIdx = channels.indexOf(ch);
    if (chIdx >= 0) {
      const s = parseSong(cp, ch, songIdFor(ch, cp.message_id, chIdx));
      if (s) await upsertSongWithDedupe(env, await useKnownSinger(env, s));
    }
    return new Response("ok");
  }

  if (dm && dm.from && /^\/stop\b/.test(dm.text || "")) {
    const db = await activityDb(env); if (!db) return new Response("busy", { status: 503 });   // Telegram sends it again later
    await db.prepare("DELETE FROM notify WHERE user = ?1").bind(+dm.from.id).run();
    await replyBot(env, dm.chat.id, "🔕 ማሳወቂያ ጠፍቷል።");
    return new Response("ok");
  }

  if (dm && dm.audio && env.MEZMUR_KV) {
    const admins = (env.ADMIN_IDS || "").split(",").map((x) => x.trim()).filter(Boolean);
    if (dm.from && admins.includes(String(dm.from.id))) {
      const fwdChat = dm.forward_from_chat || (dm.forward_origin && dm.forward_origin.chat);
      const fwdCh = normChannel(fwdChat && fwdChat.username) || "imported";
      const fwdMsgId = dm.forward_from_message_id || (dm.forward_origin && dm.forward_origin.message_id) || dm.message_id;
      const s = parseSong(dm, fwdCh === "imported" ? CHANNEL : fwdCh, songIdFor(fwdCh, fwdMsgId, channelIndex(await getChannels(env, true), fwdCh)), fwdMsgId);
      if (s) {
        const res = await upsertSongWithDedupe(env, await useKnownSinger(env, s));
        await replyBot(env, dm.chat.id, res === "added" ? `✅ Imported: ${s.title} — ${s.artist}` : res === "enriched" ? `✨ Duplicate merged (updated missing info): ${s.title}` : `⏭ Skipped duplicate: ${s.title}`);
      }
    }
  }
  return new Response("ok");
}
async function upsertSongWithDedupe(env, s) {
  const list = await kvGetFresh(env, "new", []);
  const sameIdIdx = list.findIndex((x) => x.id === s.id);
  if (sameIdIdx >= 0) {
    list[sameIdIdx] = { ...list[sameIdIdx], ...s };
    await kvPut(env, "new", JSON.stringify(list));
    newMap = null;
    return "updated";
  }
  const allSongs = await getCatalog(env);
  const dup = findDuplicate(s, [...allSongs, ...list]);
  if (dup) {
    const kvDup = list.find((x) => x.id === dup.id);
    let changed = false;
    if (kvDup) {
      if (!kvDup.lyrics && s.lyrics) { kvDup.lyrics = s.lyrics; changed = true; }
      if (!kvDup.category && s.category) { kvDup.category = s.category; changed = true; }
      if (kvDup.artist === UNK && s.artist !== UNK) { kvDup.artist = s.artist; changed = true; }
      if (!kvDup.fuid && s.fuid) { kvDup.fuid = s.fuid; changed = true; }
      if (changed) { await kvPut(env, "new", JSON.stringify(list)); newMap = null; }
    }
    return changed ? "enriched" : "duplicate";
  }
  list.push(s);
  await kvPut(env, "new", JSON.stringify(list));
  newMap = null;
  return "added";
}
async function setup(url, env) {
  if (!env.WEBHOOK_SECRET || url.searchParams.get("key") !== env.WEBHOOK_SECRET) return new Response("Wrong key", { status: 403 });
  const api = (m, body) => fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${m}`, body ? { method: "POST", body } : {}).then((r) => r.json());
  const set = await api("setWebhook", new URLSearchParams({ url: url.origin + "/webhook", secret_token: env.WEBHOOK_SECRET, allowed_updates: JSON.stringify(["channel_post", "edited_channel_post", "message"]) }));
  const info = (await api("getWebhookInfo")).result || {};
  return json({ setWebhook: set, kvConnected: !!env.MEZMUR_KV, adminIdsSet: !!env.ADMIN_IDS, channels: await getChannels(env), webhookUrl: info.url, pending: info.pending_update_count, lastError: info.last_error_message || null });
}

/* ---------------- reads a channel post the same way convert.py does ---------------- */
const SINGER_RE = /^\s*(?:በ)?\s*(ዘማሪት|ዘማሪያን|ዘማሪ|መዘምራን)\s*[:፡\-]?\s*(.+?)\s*$/;
const LABEL_RE = /^\s*(መዝሙር|ድምፅ|ድምጽ|ሙሉ መዝሙር)\s*$/;
const LABELS = ["መዝሙር", "ድምፅ", "ድምጽ", "ሙሉ መዝሙር"];
const clean = (s) => s.replace(/✞|♡|❤️|💛|✝️|☦/g, " ").replace(/\s+/g, " ").replace(/^[\s\-–_.~]+|[\s\-–_.~]+$/g, "");
const isDecor = (l) => /[┈═╭╰━─•●◉❖]|@yamazemur|^\P{Script=Ethiopic}*@\w{4,}\P{Script=Ethiopic}*$/u.test(l) || (l.trim() !== "" && !/[\p{L}\p{N}]/u.test(l));
const LINK = /[({[]?(?:https?:\/\/|www\.|(?:t|telegram)\.me\/)[^\s)}\]]+[)}\]]?/gi;
const okName = (n) => n.length >= 2 && n.length <= 50 && !/[፥"“”(]|\d/.test(n) && !n.startsWith("#");
const nextLine = (body, k) => body.slice(k + 1).find((x) => x.trim()) || "";
function findSinger(body) {
  const lines = body.filter((l) => l.trim()).map((l) => clean(l.replace(/[_#]/g, " "))), name = labelledSinger(body);
  if (singerKey(name)) return name;
  // A line near the end that starts with a title. When the title stands alone, the name is on the next line.
  for (let k = lines.length - 1; k > 0 && k >= lines.length - 7; k--) {
    if (!TITLES.test(lines[k])) continue;
    const n = singerKey(lines[k]) ? lines[k] : clean(lines[k] + " " + (lines[k + 1] || ""));
    if (singerKey(n) && okName(n) && n.replace(TITLES, "").split(" ").length <= 4) return n.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").replace(/^በ/, "");
  }
  return "";
}
function labelledSinger(body) {
  for (const l of body) { const r = l.match(SINGER_RE); if (r && okName(clean(r[2]))) return clean(r[2]); }
  for (let k = 0; k < body.length; k++) if (/^(በ)?(ዘማሪት|ዘማሪ|ዘማሪያን|መዘምራን)$/.test(clean(body[k]))) { const n = clean(nextLine(body, k)); if (okName(n)) return n; }
  for (let k = body.length - 1; k >= 0; k--) if (LABELS.includes(clean(body[k]))) { const n = clean(nextLine(body, k)); if (okName(n)) return n; break; }
  return "";
}
// Category of a new post, from clear words in its title. The lyrics are not used: "መንግስት" or "ሙሽራ" in a verse says little about the song. No clear word = no category.
const CAT_WORDS = [
  ["ወረብ", "ወረብ"],
  ["በገና", "በገና"],
  ["ቸብቸቦ", "ቸብቸቦ"],
  ["ሠርግ", "ሠርግ|ሙሽራ|ሙሽሮች|መርዓዊ|መርዓት|ጋብቻ|ቃና ዘገሊላ"],
  ["ወቅታዊ", "ሆሣዕና|ትንሣኤ|ተንሥአ|ጥምቀት|ተጠምቀ|ተጠመቀ|ዮርዳኖስ|ቤተልሔም|ተወልደ|ተወለደ|ደብረ ታቦር|ቡሄ|ሆያ ሆዬ|እንቁጣጣሽ|አበባየሆሽ|አዲስ ዓመት|ዐውደ ዓመት|ደመራ|ዕሌኒ|ፍልሰታ|አርጋለች|አረገች|ዐረገ|አክሊለ ጽጌ|ማኅሌተ ጽጌ|ጰራቅሊጦስ"],
  ["ሕማማት", "ቀራንዮ|ጎልጎታ|ጌቴሴማኒ|ስቅለት|ሕማማት"],
  ["ቅዱሳን", "ማርያም|ድንግል|እመቤት|ኪዳነ ምሕረት|ኪዳነ ምህረት|ወላዲተ|ጻድቅ|ጻድቃን|አቡነ|ሰማዕት|ሚካኤል|ገብርኤል|ጊዮርጊስ|ተክለ ሃይማኖት|ራጉኤል|ሩፋኤል|ዑራኤል|ገብረ መንፈስ ቅዱስ|አርሴማ|ክርስቶስ ሠምራ|እስጢፋኖስ|ዮሐንስ|ጴጥሮስ|ጳውሎስ|ያሬድ"],
  ["ንስሐ", "ንስሐ|ማረኝ|በደሌ|ኃጢአት"],
  ["ምስጋና", "ምስጋና|ተመስገን|ይመስገን|ላመስግን|እናመስግን|ውለታ|እልል"]
];
function category(title) {
  const t = normKey(title), hit = CAT_WORDS.find(([, words]) => words.split("|").some((w) => t.includes(normKey(w))));
  return (hit && CATEGORIES.find((c) => c.includes(hit[0]))) || "";
}
function parseSong(m, chatUsername = CHANNEL, overrideId = null, msgId = m.message_id) {
  const a = m.audio; if (!a) return null;
  const body = (m.caption || "").replace(/\u200b/g, "").replace(/\u00a0/g, " ").replace(LINK, "").split("\n").map((l) => l.replace(/\s+$/, "")).filter((l) => !isDecor(l));
  const first = body.filter((l) => l.trim());
  let singer = findSinger(body);
  if (!singer) { const perf = (a.performer || "").trim(); if (perf && !/መዝሙር\s*ግጥሞች|ዝማሬ\s*ዳዊት|telegram|ቴሌግራም|unknown/i.test(perf)) singer = clean(perf); }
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
  const out = { id: overrideId || m.message_id, title, artist: singer || UNK, category: category(title), lyrics, dur: a.duration || 0, date: new Date(((m.forward_origin && m.forward_origin.date) || m.forward_date || m.date || 0) * 1000).toISOString().slice(0, 10), fid: a.file_id, fuid: a.file_unique_id || "", size: a.file_size || 0 };
  if (chatUsername && normChannel(chatUsername) !== CHANNEL) { out.channel = normChannel(chatUsername); out.msgId = msgId; }
  return out;
}
