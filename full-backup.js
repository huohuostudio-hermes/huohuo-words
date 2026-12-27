/* Local transfer between two installations. No network, remote URLs, paired
   device keys, API credentials or HTML from the file. HHFULL01 is a 36-byte
   header, an encrypted JSON manifest, then authenticated binary audio groups.
   Each record binds the complete header and uses a unique counter nonce. */
(() => {
  "use strict";
  const MiB=1024*1024, maxFile=256*MiB, maxManifest=24*MiB, headerBytes=36;
  const utf8=new TextEncoder(),decoder=new TextDecoder("utf-8",{fatal:true});
  const guard=ProgressGuard.transfer, lockName="huohuo-full-transfer:"+new URL("./",location.href).pathname;
  let busy=false,completed=false;
  const require=(ok,message="备份格式不正确或文件已损坏。")=>{if(!ok)throw Error(message);};
  const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  const sha=async data=>hex(await crypto.subtle.digest("SHA-256",data));
  const size=bytes=>bytes<MiB?Math.ceil(bytes/1024)+" KB":(bytes/MiB).toFixed(1)+" MB";
  function passwordOK(password){
    require(password.length>=12 && password.length<=256,"备份口令需 12 至 256 位。");
  }
  function cryptoParams(header,n) {
    const iv=new Uint8Array(12);
    iv.set(header.subarray(24,32));
    new DataView(iv.buffer).setUint32(8,n);
    return {name:"AES-GCM",iv,additionalData:header};
  }
  async function decrypt(key,header,n,part) {
    const bytes=await part.arrayBuffer();
    try{return await crypto.subtle.decrypt(cryptoParams(header,n),key,bytes);}
    catch{throw Error("口令不正确或备份文件已损坏。原有资料未改动。");}
  }
  function parseManifest(bytes) {
    try{return JSON.parse(decoder.decode(bytes));}
    catch{throw Error("备份目录损坏，无法恢复。");}
  }
  // Chunk by bytes and count, independent of browser and device. Each media
  // entry remains contiguous, so only one group of public audio is in memory.
  function plan(m,metaLength){
    require(m?.version===1 && typeof m.created==="string" && Number.isFinite(Date.parse(m.created)));
    require(m.progress?.format==="huohuo-progress" && m.progress.version===3);
    const decoded=ProgressGuard.decode(JSON.stringify(m.progress));
    PrivateStore.transfer.validate(m.private);
    Learning.transfer.validate(m.lessons);
    require(Array.isArray(m.voices) && m.voices.length<=50000);
    const seen=new Set(),groups=[];
    let offset=headerBytes+metaLength+16,total=0,group;
    const add=(item,shared)=>{
      require(typeof item.sha256==="string" && /^[a-f0-9]{64}$/.test(item.sha256) &&
        Number.isSafeInteger(item.bytes) && item.bytes>0 && item.bytes<=16*MiB);
      if(shared){
        require(typeof item.id==="string" && /^[a-f0-9]{16}$/.test(item.id) && !seen.has(item.id) && item.bytes>=80);
        seen.add(item.id);
      }
      if(!group || group.shared!==shared || group.items.length>=64 || group.bytes+item.bytes>MiB){
        group={items:[],shared,offset,bytes:0,index:groups.length+1};
        groups.push(group);offset+=16;
      }
      group.items.push(item);
      group.bytes+=item.bytes;offset+=item.bytes;
      if(!shared)total+=item.bytes;
    };
    for(const item of m.voices)add(item,true);
    for(const item of m.private.media)add(item,false);
    for(const item of m.private.study)add(item,false);
    require(offset<=maxFile && total<=160*MiB,
      "文件超过 256 MB 或私人录音超过 160 MB，未生成部分备份。请保留原图标和资料。");
    return {m,decoded,groups,bytes:offset};
  }
  async function checked(bytes,item) {
    require(bytes?.byteLength===item.bytes && await sha(bytes)===item.sha256,
      "有一份声音未通过校验。请保留旧图标，检查存储后重试。");
    return bytes;
  }
  async function each(items,job) {
    // Wait for outstanding writes even when one operation fails.
    for(let i=0;i<items.length;i+=6){
      const done=await Promise.allSettled(items.slice(i,i+6).map((v,k)=>job(v,i+k)));
      const failed=done.find(x=>x.status==="rejected");
      if(failed)throw failed.reason;
    }
  }
  function stable() {
    require(!ProgressGuard.blocked,"本页进度尚未保存。请保留当前页面，先检查存储空间。");
    require(!VoiceCache.busy && !PrivateStore.busy,"请等同步结束或暂停发音下载，再点一次。");
  }
  async function backup(password,notify) {
    stable();passwordOK(password);
    notify("正在检查本机资料…");
    const source=await VoiceCache.transfer(), priv=PrivateStore.transfer;
    const m={version:1,created:new Date().toISOString(),
      progress:ProgressGuard.compose(progress),private:await priv.capture(),
      lessons:await Learning.transfer.capture(),voices:source.entries};
    const initial=ProgressGuard.raw;
    const json=utf8.encode(JSON.stringify(m));
    require(json.length<=maxManifest,"学习资料目录超过 24 MB。未生成部分备份，请保留旧图标。");
    const layout=plan(m,json.length);
    const header=crypto.getRandomValues(new Uint8Array(headerBytes));
    header.set(utf8.encode("HHFULL01"));
    new DataView(header.buffer).setUint32(32,json.length);
    const key=await guard.key(password,header.slice(8,24));
    const parts=[header,await crypto.subtle.encrypt(cryptoParams(header,0),key,json)];
    let done=0;
    for(const g of layout.groups){
      notify("正在核验并加密声音",g.offset,layout.bytes,done);
      const data=new Uint8Array(g.bytes),positions=[];
      let pos=0;
      for(const item of g.items){positions.push(pos);pos+=item.bytes;}
      await each(g.items,async(item,k)=>{
        const bytes=g.shared?await checked(await source.read(item),item):await priv.read(item);
        data.set(new Uint8Array(bytes),positions[k]);
      });
      parts.push(await crypto.subtle.encrypt(cryptoParams(header,g.index),key,data));
      done+=g.items.length;
    }
    require(initial===ProgressGuard.raw && JSON.stringify(await priv.capture())===JSON.stringify(m.private),
      "备份时本机资料发生了变化。请等同步结束再试。");
    const file=new File(parts,"火火英语库-"+todayStr()+".hhfull",{type:"application/octet-stream"});
    require(file.size===layout.bytes,"备份写入不完整，请检查可用空间。");
    return {file,m};
  }
  // Preview authenticates every group and checks every per-file hash before
  // touching persistent data. The commit pass re-authenticates the source.
  async function scan(input,restore,notify) {
    const {file,header,key,layout,source}=input, audio=new Map();
    let n=0;
    for(const g of layout.groups){
      notify(restore?"正在恢复声音":"正在核对声音",g.offset,layout.bytes,n);
      const plain=await decrypt(key,header,g.index,file.slice(g.offset,g.offset+g.bytes+16));
      require(plain.byteLength===g.bytes);
      let at=0;
      const items=g.items.map(item=>{
        const bytes=plain.slice(at,at+item.bytes);at+=item.bytes;
        return {item,bytes};
      });
      await each(items,async({item,bytes})=>{
        await checked(bytes,item);
        if(!restore)return;
        if(!g.shared){audio.set(item.sha256,bytes);return;}
        if(source.match(item)){
          await source.write(item,bytes);
          await checked(await source.read(item),item);
        }
      });
      n+=g.items.length;
    }
    return audio;
  }
  async function fresh() {
    stable();
    guard.checkFresh(progress);
    await PrivateStore.transfer.assertEmpty();
    await Learning.transfer.assertEmpty();
  }
  async function preview(file,password,notify){
    passwordOK(password);
    require(file && file.size>headerBytes+16 && file.size<=maxFile,
      "请选择完整备份文件（.hhfull），最大 256 MB。旧版 JSON 请从「学习进度备份」恢复。");
    notify("正在解密备份目录…");
    const header=new Uint8Array(await file.slice(0,headerBytes).arrayBuffer());
    require(utf8.encode("HHFULL01").every((v,i)=>header[i]===v),
      "请选择「完整备份」保存的 .hhfull 文件。");
    const length=new DataView(header.buffer).getUint32(32);
    require(length>0 && length<=maxManifest && headerBytes+length+16<=file.size);
    const key=await guard.key(password,header.slice(8,24));
    const info=await decrypt(key,header,0,file.slice(headerBytes,headerBytes+length+16));
    const layout=plan(parseManifest(info),length);
    require(file.size===layout.bytes,"备份文件不完整或已损坏，请重新选择。");
    await fresh();
    const source=await VoiceCache.transfer();
    const skipped=layout.m.voices.filter(v=>!source.match(v)).length;
    const input={file,key,header,source,layout,skipped,id:await sha(header)};
    await scan(input,false,notify);
    return input;
  }
  function interrupted(){
    try{return !!guard.pending();}catch{return false;}
  }
  async function settle(){
    const task=guard.pending();
    if(!task)return;
    const {phase,id}=task,priv=PrivateStore.transfer;
    if(phase==="writing")await priv.undo(id);
    else await priv.finish(id);
    await Learning.transfer.settle(id,phase==="writing");
    guard.finish(id);
  }
  async function restore(input,notify) {
    await fresh();
    // Public audio is additive, never overwrites different hashes. If storage
    // fills, verified public clips are reusable and the target remains usable.
    const media=await scan(input,true,notify);
    notify("正在保存收藏、精读和进度…");
    await fresh();
    const {m,decoded}=input.layout;
    const priv=PrivateStore.transfer;
    guard.begin(input.id,progress);
    try {
      await Learning.transfer.restore(m.lessons,input.id);
      await priv.restore(m.private,media,input.id);
      const saved=await priv.capture(input.id);
      require(saved.cards.length===m.private.cards.length && saved.media.length===m.private.media.length &&
        saved.study.length===m.private.study.length,"写入后的收藏或录音数量不符，本次恢复已撤回。");
      await each([...saved.media,...saved.study],item=>priv.read(item));
      const lessons=await Learning.transfer.capture();
      require(JSON.stringify(lessons)===JSON.stringify(m.lessons),"精读资料写入后不一致，本次恢复已撤回。");
      // Last synchronous step makes the completed state visible. A forced
      // quit before this point rolls back on the next launch, even offline.
      guard.commit(input.id,decoded,normalize);
    } catch(error) {
      try{await settle();}
      catch{throw Error("本次恢复中断。请释放空间并重新打开新图标，系统将自动撤回。");}
      throw error;
    }
    completed=true;
    try{await settle();}catch{/* After commit the next launch only removes markers. */}
  }
  async function exclusively(job){
    if(busy)throw Error("已有操作正在进行。");
    busy=true;
    try {
      if(!navigator.locks?.request)return await job();
      return await navigator.locks.request(lockName,{ifAvailable:true},lock=>{
        require(lock,"另一个窗口正在备份或恢复。请稍后再试。");
        return job();
      });
    } finally {busy=false;}
  }
  async function recover(start) {
    try{
      await exclusively(settle);
      progress=ProgressGuard.load(normalize);
      upperMode=localStorage.getItem("huohuo-words-uppercase")==="1";
      graphCollapsed=localStorage.getItem("huohuo-words-graph-collapsed")!=="0";
      start();
    }catch{
      const main=document.getElementById("app");
      main.style.display="";
      main.innerHTML='<main><section class="panel"><h3>等待完成恢复</h3><p>请关闭其他英语库窗口，检查手机存储后重试。不要删除原图标或清除网站数据。</p><button class="btn" id="full-retry">重试</button></section></main>';
      document.getElementById("full-retry").onclick=()=>location.reload();
    }
  }
  function summary(container,m,file,skipped=0) {
    const p=m.progress.progress;
    const rows=[
      ["备份日期",new Date(m.created).toLocaleDateString("zh-CN")],
      ["学习卡",Object.keys(p.cards).length+" 张"],
      ["手机精读星标",(p.listening?.study?.length||0)+" 条"],
      ["SpeakFlow 收藏",m.private.cards.filter(c=>c.favorite).length+" 条"],
      ["词库发音",m.voices.length-skipped+" 份"],
      ["收藏与精读录音",m.private.media.length+m.private.study.length+" 份"],
      ["精读拓展",m.lessons.rows.reduce((n,r)=>n+r.items.length,0)+" 组"],
      ["文件大小",size(file.size)]];
    container.replaceChildren();
    for(const [label,value] of rows){
      const row=document.createElement("div"),b=document.createElement("b");
      b.textContent=value;row.append(label,b);container.append(row);
    }
    if(!m.voices.length){
      const warning=document.createElement("p");
      warning.textContent="这份备份没有词库发音。如果之前下载过，请确认备份是从原来的主屏幕图标导出的。";
      container.append(warning);
    }
    if(skipped){
      const note=document.createElement("p");
      note.textContent="另有 "+skipped+" 份旧发音和当前词库不匹配，将跳过。确认前可先核对两个入口的词库更新。";
      container.append(note);
    }
  }
  function localSave(file) {
    const a=document.createElement("a");
    a.href=URL.createObjectURL(file);a.download=file.name;
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),120000);
  }
  function describe(error) {
    if(error?.name==="QuotaExceededError")return "手机空间不足。请释放空间后再试，保留旧图标。";
    if(error?.name==="NotReadableError")return "无法读取文件。请把备份存到「我的 iPhone」再选择。";
    if(error?.name==="Error" && /[\u3400-\u9fff]/.test(error.message))return error.message;
    return "操作未完成。请保留旧图标，检查文件和手机空间后重试。";
  }
  function open(importing){
    if(busy || document.getElementById("full-dialog"))return;
    const d=document.createElement("dialog");
    d.id="full-dialog";d.className="t-dialog";
    d.setAttribute("aria-labelledby","full-heading");
    d.innerHTML='<form autocomplete="off">'+
      '<div class="t-between"><h2 id="full-heading">'+(importing?"完整恢复":"完整备份")+'</h2>'+
      '<button type="button" class="t-icon" aria-label="关闭" id="full-close">×</button></div>'+
      '<p class="t-muted" id="full-hint"></p><div id="full-summary"></div><div id="full-fields">'+
      (importing?'<label>选择旧图标导出的 .hhfull 文件<input type="file" name="backup" required class="t-input"></label>':"")+
      '<label>'+(importing?"输入备份口令":"设置备份口令 · 至少 12 位")+
      '<input type="password" class="t-input" name="password" required maxlength="256" autocomplete="new-password"></label>'+
      (importing?"":'<label>再输入一次口令<input type="password" class="t-input" name="confirmPassword" required maxlength="256" autocomplete="new-password"></label>')+
      '</div><p id="full-status" role="status" class="t-muted"></p>'+
      '<progress aria-label="声音核对进度" id="full-meter" hidden></progress>'+
      '<p class="t-error" id="full-error" role="alert"></p>'+
      '<button class="btn primary" type="submit" id="full-submit">'+(importing?"检查备份":"生成加密备份")+'</button>'+
      '<button class="btn primary" type="button" id="full-share" hidden>存储到「文件」</button>'+
      '<button class="btn primary" type="button" id="full-save" hidden>保存备份文件</button>'+
      '<button class="btn primary" type="button" id="full-confirm" hidden>确认恢复</button>'+
      '<button class="btn primary" type="button" id="full-done" hidden>重新打开英语库</button></form>';
    document.body.append(d);
    const get=id=>d.querySelector("#full-"+id), form=d.querySelector("form");
    const hint=get("hint"),status=get("status"),meter=get("meter"),error=get("error"),fields=get("fields");
    const intro=importing?"先核对内容，确认后才写入。仅用于新图标，不覆盖已有记录。":
      "请从原来的主屏幕图标导出。包含已存的声音。口令无法找回，请与文件分开保管。";
    hint.textContent=intro;
    function notify(label,at,total,n){
      status.textContent=total?label+" · 已处理 "+n+" 份":label;
      meter.hidden=!total;
      if(total){meter.max=total;meter.value=at;}
    }
    function close(){
      if(busy)return;
      if(completed || interrupted()){location.reload();return;}
      d.close();
    }
    get("close").onclick=close;
    d.oncancel=e=>{e.preventDefault();close();};
    d.onclose=()=>{form.reset();d.remove();};
    d.addEventListener("keydown",e=>e.stopPropagation());
    function prepared({file,m}){
      summary(get("summary"),m,file);
      hint.textContent="文件已加密。请选择「存储到文件」，建议存到「我的 iPhone」。在新图标里选择这份文件恢复。";
      const share=get("share"),download=get("save");
      download.hidden=false;
      download.onclick=()=>{
        try{localSave(file);status.textContent="请到「文件」确认备份已保存。保留旧图标，直到新图标恢复完成。";}
        catch{error.textContent="未能保存。请检查手机空间或改用系统分享。";}
      };
      const payload={files:[file]};
      let canShare=false;
      try{canShare=navigator.share && navigator.canShare?.(payload);}catch{/* direct download remains available */}
      if(canShare){
        share.hidden=false;download.className="btn";download.textContent="直接下载文件";
        share.onclick=async()=>{
          error.textContent="";share.disabled=true;
          try{
            await navigator.share(payload);
            status.textContent="请确认文件已保存，再从新图标进入「完整恢复」。";
          }catch(e){
            if(e.name!=="AbortError")error.textContent="系统未能分享，请点「直接下载文件」。";
          }finally{share.disabled=false;}
        };
      }
    }
    let input;
    async function act(confirm){
      if(busy)return;
      error.textContent="";fields.hidden=true;get("submit").hidden=get("confirm").hidden=true;
      get("close").disabled=true;
      try{
        if(confirm){
          await exclusively(()=>restore(input,notify));
          get("heading").textContent="恢复完成";
          hint.textContent="请重新打开，核对收藏并断网试听。需要同步时重新配对 Mac，需要在线拓展时重新填写密钥。";
          get("done").hidden=false;get("done").onclick=close;
          input=null;
        }else{
          const f=form.elements,secret=f.password.value,file=f.backup?.files?.[0];
          require(importing || secret===f.confirmPassword.value,"两次口令不一致，请重新输入。");
          if(importing){
            input=await exclusively(()=>preview(file,secret,notify));
            hint.textContent="校验通过。请核对数量。配对和密钥不随文件恢复。";
            summary(get("summary"),input.layout.m,input.file,input.skipped);
            get("confirm").hidden=false;
          }else{
            const out=await exclusively(()=>backup(secret,notify));
            prepared(out);
          }
          form.reset();
        }
      }catch(e){
        error.textContent=describe(e);
        if(!interrupted()){
          get("summary").replaceChildren();input=null;
          hint.textContent=intro;fields.hidden=false;get("submit").hidden=false;
        }
      }finally{
        get("close").disabled=false;meter.hidden=true;status.textContent="";
        d.scrollTop=0;
      }
    }
    form.onsubmit=e=>{e.preventDefault();if(!get("submit").hidden)act(false);};
    get("confirm").onclick=()=>act(true);
    d.showModal();
  }
  window.FullBackup=Object.freeze({open,interrupted,recover,get busy(){return busy || completed;}});
})();
