// The original 4.0.0 worker serves its cached read.html even for a new query.
// Keep this entry outside that URL and verify the actual document before navigating.
(() => {
  "use strict";
  if(window.top!==window)return;
  const $=id=>document.getElementById(id);
  const root=new URL("./",location.href);
  const url=file=>new URL(file,root).href;
  const sw=navigator.serviceWorker;
  const retry=$("retry");
  const tabHint="先保存进度，再点 Safari 的两个方框，关闭其他火火英语库标签页。保留这一页，如果没有自动跳转，点「继续连接」。";
  let running=false,deferred=false,opening=false,timer,attempts=0;
  function show(title,detail,button=false){
    $("progress").textContent=title;
    $("detail").textContent=detail;
    retry.hidden=!button;
  }
  const deadline=(job,ms)=>new Promise((resolve,reject)=>{
    const t=setTimeout(()=>reject(Error("timeout")),ms);
    Promise.resolve(job).then(resolve,reject).finally(()=>clearTimeout(t));
  });
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function ready(){
    const check=new AbortController();
    const t=setTimeout(()=>check.abort(),12000);
    try{
      const r=await fetch(url("read.html?check="+Date.now()),{cache:"no-store",credentials:"omit",redirect:"error",signal:check.signal});
      if(r.status!==200)throw Error("offline");
      const html=await r.text();
      return /<html\b[^>]*\bdata-reader-version="[0-9]+\.[0-9]+\.[0-9]+"/i.test(html);
    }finally{clearTimeout(t);}
  }
  async function activate(worker){
    const ch=new MessageChannel();
    try{
      const result=new Promise(resolve=>{ch.port1.onmessage=e=>resolve(e.data);});
      worker.postMessage({type:"APPLY_READER_WHEN_IDLE"},[ch.port2]);
      return await deadline(result,6000);
    }finally{ch.port1.close();}
  }
  async function update(){
    const reg=await deadline(sw?.getRegistration(root.href),5000);
    if(!reg||reg.scope!==root.href||reg.active?.scriptURL!==url("sw.js"))throw Error("version");
    show("正在更新阅读页面","Safari 还保存着旧版。更新好后会自动进入设置，原来的脚本和学习记录都会保留。");
    // Never unregister the user's worker, delete a cache or replace program files by hand.
    await deadline(reg.update(),15000);
    const until=Date.now()+30000;
    while(reg.installing&&Date.now()<until)await pause(150);
    if(reg.installing)throw Error("timeout");
    if(reg.waiting){
      if(reg.waiting.scriptURL!==url("sw.js"))throw Error("version");
      const result=await activate(reg.waiting);
      if(result==="deferred"){
        deferred=true;
        show("还有英语库页面开着",tabHint,true);
        // Safari's tab overview can close another tab without a visibility event.
        // Recheck only the already waiting local worker, never repoll the server.
        const next=async()=>{
          if(running||opening||!deferred||document.hidden||attempts>=8)return;
          attempts++;
          try{
            const w=reg.waiting;
            if(!w||w.scriptURL!==url("sw.js")||await activate(w)==="ok"){
              if(deferred&&!running&&!opening){await pause(350);if(deferred)start();}
              return;
            }
          }catch{return;}
          if(deferred&&attempts<8)timer=setTimeout(next,3500);
        };
        if(attempts<8)timer=setTimeout(next,2200);
        return false;
      }
      if(result!=="ok")throw Error("version");
    }
    // WebKit may deliver the reply just before the new worker claims this tab.
    for(const delay of [120,400,850,1500]){
      await pause(delay);
      if(await ready())return true;
    }
    throw Error("version");
  }
  async function start(){
    if(running||opening)return;
    clearTimeout(timer);
    running=true;deferred=false;
    show("正在检查阅读页面","检查完成后会自动打开设置。无需重新安装脚本。");
    try{
      if(!await ready()&&!await update())return;
      const dest=new URL("read.html",root);
      dest.searchParams.set("entry",String(Date.now()));
      dest.hash="prefs";
      opening=true;
      location.replace(dest.href);
    }catch{
      opening=false;
      show("阅读页面还没更新完成","请检查网络，稍后再点「继续连接」。无需清除数据或重新安装脚本。",true);
    }finally{running=false;}
  }
  if(navigator.standalone||matchMedia("(display-mode: standalone)").matches){
    const link=url("connect.html");
    show("请用 Safari 打开","点下方复制入口，再到 Safari 地址栏粘贴并打开。",true);
    retry.textContent="复制入口";
    retry.onclick=async()=>{try{await navigator.clipboard.writeText(link);retry.textContent="已复制";}catch{$("detail").textContent=link;}};
    return;
  }
  retry.onclick=()=>{attempts=0;start();};
  window.addEventListener("pagehide",()=>clearTimeout(timer));
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&deferred)start();});
  window.addEventListener("pageshow",e=>{if(e.persisted){opening=false;start();}});
  start();
})();
