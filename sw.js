"use strict";
// Recompute via tools/stamp.py. Only a verified, complete shell can become active.
const MANIFEST_SHA = "1c782f52231d61ec516a25ea07b151fc585e784d3574e2b8ba85bfe6aa5d6326";
const ROOT = new URL(self.registration.scope);
const PREFIX = "huohuo-shell-v3:" + ROOT.pathname + ":";
const SHELL = PREFIX + MANIFEST_SHA;
const AUDIO = "huohuo-public-sound-v1:" + ROOT.pathname;
const url = path => new URL(path, ROOT).href;
const hex = /^[a-f0-9]{64}$/;
const immutable = async (path, hash) => {
  const response = await fetch(url(path), {cache:"no-store",credentials:"omit",redirect:"error"});
  if (response.status !== 200 || !hex.test(hash) || await digest(response.clone()) !== hash) {
    throw Error("程序文件不完整");
  }
  return response;
};
async function digest(response) {
  const bytes = await response.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,"0")).join("");
}
self.addEventListener("install", e => e.waitUntil((async () => {
  const manifest = await (await immutable("version.json",MANIFEST_SHA)).json();
  const entries = Object.entries(manifest.files);
  if (!entries.some(([p]) => p === "index.html") ||
      entries.some(([p]) => !/^[\w-]+\.(html|png|json|css|js)$/.test(p))) throw Error("资源清单无效");
  const cache = await caches.open(SHELL);
  const complete = await cache.match(url("__program/ready"));
  if (complete && (await Promise.all(entries.map(([path]) => cache.match(url(path))))).every(Boolean))
    return;
  try {
    const resources = await Promise.all(entries.map(async ([path,hash]) => [url(path), await immutable(path,hash)]));
    await Promise.all(resources.map(([path,res]) => cache.put(path,res)));
    await cache.put(url("__program/ready"), new Response(String(Date.now())));
  } catch (error) {
    if (!complete) await caches.delete(SHELL);
    throw error;
  }
})()));
self.addEventListener("activate", e => e.waitUntil((async () => {
  const old = [];
  for (const k of await caches.keys()) {
    if (k !== SHELL && k.startsWith(PREFIX) && hex.test(k.slice(PREFIX.length))) {
      const marker = await (await caches.open(k)).match(url("__program/ready"));
      if (marker) old.push([Number(await marker.text()),k]);
    }
  }
  // A single previous complete program is enough. Never delete another app's cache or audio.
  old.sort((a,b) => b[0]-a[0]);
  for (const [,k] of old.slice(1)) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("message", e => {
  if (e.data?.type !== "APPLY_WHEN_IDLE") return;
  e.waitUntil((async () => {
    const pages = (await self.clients.matchAll({type:"window",includeUncontrolled:true}))
      .filter(c => c.url.startsWith(ROOT.href));
    if (pages.length === 1 && pages[0].id === e.source?.id) {
      e.ports[0]?.postMessage("ok");
      await self.skipWaiting();
    } else e.ports[0]?.postMessage("deferred");
  })());
});
function unavailable() { return new Response("", {status:503, headers:{"Cache-Control":"no-store"}}); }
async function shell(request, file) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(url(file || "index.html"));
  if (hit) return hit;
  return fetch(request).catch(unavailable);
}
async function sound(request, key) {
  const hash = key.searchParams.get("h");
  if (hash && !hex.test(hash)) return unavailable();
  const cache = await caches.open(AUDIO);
  const full = new Request(key.href);
  let response = await cache.match(full);
  if (!response) {
    try {
      const fresh = await fetch(full,{cache:"no-store",credentials:"omit",redirect:"error"});
      if (fresh.status !== 200 || !/^audio\/(mpeg|mp3)/i.test(fresh.headers.get("Content-Type")||"")
        || (hash && await digest(fresh.clone()) !== hash)) return unavailable();
      const body = await fresh.arrayBuffer();
      if (body.byteLength < 80) return unavailable();
      response = new Response(body, {headers:{"Content-Type":"audio/mpeg",
        "Content-Length":String(body.byteLength),"Accept-Ranges":"bytes"}});
      // Never persist unverified legacy bytes.
      if (hash) await cache.put(full,response.clone()).catch(() => {});
    } catch {
      // Legacy v14 might have a valid downloaded file, or an HTML error page. Verify first.
      const old = await caches.match(key.origin + key.pathname, {cacheName:"huohuo-words-v14"});
      if (!old || old.status !== 200 || !hash || await digest(old.clone()) !== hash) return unavailable();
      response = old;
    }
  }
  const range = request.headers.get("Range");
  if (!range) return response;
  const data = await response.arrayBuffer();
  const size = data.byteLength;
  const m = /^bytes=(\d*)-(\d*)$/.exec(range);
  const fail = () => new Response(null,{status:416,headers:{"Content-Range":"bytes */"+size}});
  if (!m || (!m[1] && !m[2])) return fail();
  const from = m[1] ? Number(m[1]) : Math.max(0, size-Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size-1) : size-1;
  if (from > to || from >= size) return fail();
  return new Response(data.slice(from,to+1), {status:206,headers:{"Content-Type":"audio/mpeg",
    "Content-Range":"bytes "+from+"-"+to+"/"+size,"Content-Length":String(to-from+1),
    "Accept-Ranges":"bytes"}});
}
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || !req.url.startsWith(ROOT.href)) return;
  const u = new URL(req.url);
  const file = u.pathname.slice(ROOT.pathname.length);
  if (/^audio\/[a-f0-9]{16}\.mp3$/.test(file)) {
    e.respondWith(sound(req,u).catch(unavailable));
  } else if (file === "" || file === "index.html" || /^(icon-(180|192|512)\.png|manifest\.json|[\w-]+\.(js|css))$/.test(file)
      && !["words.js","sw.js"].includes(file)) {
    e.respondWith(shell(req,file).catch(unavailable));
  }
  // Other requests, including version checks, hashed deltas and private POSTs, never enter this cache.
});
