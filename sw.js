"use strict";
// Recompute via tools/stamp.py. Only a verified, complete shell can become active.
const MANIFEST_SHA = "e5ab49a04c13b4760fddd7830fd785acb63ae8e93509034ce9ecef038f71141b";
const ROOT = new URL(self.registration.scope);
const PREFIX = "huohuo-shell-v3:" + ROOT.pathname + ":";
const SHELL = PREFIX + MANIFEST_SHA;
const AUDIO = "huohuo-public-sound-v1:" + ROOT.pathname;
const url = path => new URL(path, ROOT).href;
const learning = /^phones\/(?:(?:samples|dictionary)\.bin|credits\.html)$/;
const hex = /^[a-f0-9]{64}$/;
const immutable = async (path, hash) => {
  const response = await fetch(url(path), {cache:"no-store",credentials:"omit",redirect:"error"});
  if (response.status !== 200 || !hex.test(hash) || await digest(response.clone()) !== hash) {
    throw Error("程序文件不完整");
  }
  return response;
};
async function digest(response) {
  return digestBytes(await response.arrayBuffer());
}
async function digestBytes(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,"0")).join("");
}
self.addEventListener("install", e => e.waitUntil((async () => {
  const manifest = await (await immutable("version.json",MANIFEST_SHA)).json();
  const entries = Object.entries(manifest.files);
  if (!entries.some(([p]) => p === "index.html") ||
      entries.some(([p]) => !/^[\w-]+\.(html|png|json|css|js)$/.test(p) && !learning.test(p))) throw Error("资源清单无效");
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
  const reader=e.data?.type==="APPLY_READER_WHEN_IDLE";
  if (!reader && e.data?.type !== "APPLY_WHEN_IDLE") return;
  e.waitUntil((async () => {
    const pages = (await self.clients.matchAll({type:"window",includeUncontrolled:true}))
      .filter(c => c.url.startsWith(ROOT.href));
    const path=c=>new URL(c.url).pathname.slice(ROOT.pathname.length);
    // The connection page can coexist with old reader tabs and the installation
    // screen. Never force an update over an open library or reload another tab.
    const safe=reader?
      pages.some(c=>c.id===e.source?.id&&path(c)==="connect.html")&&
      pages.every(c=>["read.html","connect.html","huohuo.user.js"].includes(path(c))):
      pages.length===1&&pages[0].id===e.source?.id;
    if (safe) {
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
  if (key.search && (!hex.test(hash) || key.search !== "?h="+hash)) return unavailable();
  const cache = await caches.open(AUDIO);
  const full = new Request(key.href);
  // A range request must never persist a fragment. Verify the whole file even
  // on cache hits, then serve the requested slice from these same bytes.
  const valid = async response => {
    if (response?.status !== 200 || !/^audio\/(mpeg|mp3)(?:;|$)/i.test(response.headers.get("Content-Type")||""))
      return null;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength < 80 || (hash && await digestBytes(bytes) !== hash)) return null;
    return bytes;
  };
  const hit = hash && await cache.match(full);
  const stored = hit && await valid(hit).catch(()=>null);
  let data = stored;
  if (hit && !stored) await cache.delete(full).catch(()=>{});
  if (!data) {
    try {
      data = await valid(await fetch(full,{cache:"no-store",credentials:"omit",redirect:"error",
        referrerPolicy:"no-referrer",signal:request.signal}));
    } catch {
      if (request.signal.aborted) return unavailable();
      // Legacy v14 might have a valid downloaded file, or an HTML error page. Verify first.
      const old = await caches.match(key.origin + key.pathname, {cacheName:"huohuo-words-v14"});
      data = hash && await valid(old);
    }
    if (!data) return unavailable();
  }
  const size = data.byteLength;
  const response = new Response(data, {headers:{"Content-Type":"audio/mpeg",
    "Content-Length":String(size),"Accept-Ranges":"bytes"}});
  if (!stored && hash) await cache.put(full,response.clone()).catch(()=>{});
  const range = request.headers.get("Range");
  if (!range) return response;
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
  } else if(file==="connect.html" || file==="connect.js"){
    e.respondWith(fetch(req,{cache:"no-store"}).then(r=>r.ok?r:shell(req,file)).catch(()=>shell(req,file)));
  } else if (learning.test(file) || file === "" || file === "index.html" || file === "read.html" || /^(icon-(180|192|512)\.png|manifest\.json|[\w-]+\.(js|css))$/.test(file)
      && !["words.js","sw.js"].includes(file)) {
    e.respondWith(shell(req,file).catch(unavailable));
  }
  // Neither the external model list nor any authenticated POST enters this cache.
});
