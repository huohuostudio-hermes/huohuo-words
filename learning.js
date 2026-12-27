/* Opt-in direct learning. Keep the device credential separate from lessons,
   progress, exports and the Mac bridge. Only an explicit request opens it. */
(() => {
  "use strict";
  const APP_PAGE="https://huohuostudio-hermes.github.io/huohuo-words/";
  const MAX_CALLS=3,MAX_COST=100000; // Lifetime of this installation, integer micro-yuan.
  const configured=window.isSecureContext && window.top===window && new URL("./",location.href).href===APP_PAGE;
  const S=LessonSchema,model=LessonProvider,enc=new TextEncoder();
  const name="huohuo-lessons-v1:"+new URL("./",location.href).pathname;
  const jobs=new Map(),active=new Set(),meterKey="direct-use-v1";
  const credentialKey="deepseek-device-v1";
  let db,opening,theme="studio",fault=false,epoch=0,savedId="",showing=false;
  const fresh=()=>({calls:0,input:0,output:0,estimate:0,reserved:0,halted:false});
  let meter=fresh();
  const messages={
    offline:"当前离线。已有内容可以继续看，联网后再试。",timeout:"等得太久了，这次可能已计费。需要时可手动重试。",
    network:"暂时连不上 DeepSeek。请检查网络，再手动重试。",authorization:"DeepSeek 没有接受这把密钥。请检查是否填对或已经失效。",
    budget:"本机试用已到上限或剩余额度不够，已有内容可以继续看。",limited:"DeepSeek 暂时限制了请求，请稍后手动重试。",
    balance:"DeepSeek 余额不足，已停止本次拓展。",upstream:"DeepSeek 暂时不可用，请稍后手动重试。",
    format:"回复不完整或用法未通过检查，保留已有内容。",invalid:"这段内容暂时无法解析。可以试试其中一个词。",
    meter:"没有收到完整用量，已保留这次的预估额度。",service:"请从原来的火火英语库图标打开。",model:"这把密钥暂时不能使用当前模型。",
    disabled:"在线拓展已停用。",storage:"无法使用本机储存，为避免重复计费，已暂停新请求。",changed:"页面已切换，本次未发送。",
    duplicate:"这一组与已有例句重复，原内容已保留。",code:"请填写 DeepSeek 专用 API 密钥。",
    locked:"本机用量记录异常，已暂停新请求。原有内容不受影响。",
    vault:"无法在本机保存或读取密钥。请检查网站储存空间，或在设置中更换密钥。"
  };
  const explain=e=>Object.hasOwn(messages,e?.message)?messages[e.message]:"暂时无法完成，请稍后重试。";
  const require=(ok,code="format")=>{if(!ok)throw Error(code);};
  const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
  const id=()=>hex(crypto.getRandomValues(new Uint8Array(16)));
  const cacheKey=async q=>hex(await crypto.subtle.digest("SHA-256",enc.encode(JSON.stringify(
    [q.v,q.task,q.text,q.start,q.end,q.choice,q.theme]))));
  function get(table,key){
    return new Promise((resolve,reject)=>{
      const r=db.transaction(table).objectStore(table).get(key);
      r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error("storage"));
    });
  }
  function write(fn,transferring=false){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(["state","results"],"readwrite");
      tx.oncomplete=()=>resolve();tx.onabort=()=>reject(Error("storage"));
      try{if(!transferring && ProgressGuard.transfer.pending()) throw Error("storage");fn(tx.objectStore("state"),tx.objectStore("results"),tx);}
      catch{tx.abort();reject(Error("storage"));}
    });
  }
  const usable=m=>m && ["calls","input","output","estimate","reserved"].every(k=>
    Number.isSafeInteger(m[k])&&m[k]>=0) && typeof m.halted==="boolean";
  const capped=m=>m.halted || m.calls>=MAX_CALLS || m.estimate+m.reserved>=MAX_COST;
  async function sync(){
    const [p,m,record]=await Promise.all([get("state","theme"),get("state",meterKey),
      configured?get("state",credentialKey):null]);
    savedId=record?.id||"";
    theme=p==="daily"?"daily":"studio";
    meter=m===undefined?fresh():usable(m)?m:{...fresh(),halted:true};
  }
  function init(){
    if(!opening)opening=(async()=>{
      require(window.isSecureContext && window.indexedDB && window.crypto?.subtle,"storage");
      db=await new Promise((resolve,reject)=>{
        const r=indexedDB.open(name,1);
        r.onupgradeneeded=()=>{r.result.createObjectStore("state");r.result.createObjectStore("results");};
        r.onsuccess=()=>resolve(r.result);r.onerror=r.onblocked=()=>reject(Error("storage"));
      });
      db.onversionchange=()=>{forget();db.close();opening=null;fault=true;};
      await sync();fault=false;
    })().catch(()=>{fault=true;opening=null;throw Error("storage");});
    return opening;
  }
  const ready=()=>init().catch(()=>null);
  const enabled=()=>configured && !!savedId && !fault;
  // This protects the stored bytes, not against code running on this origin.
  // A fresh non-exportable key and IV per replacement, in one atomic record.
  async function seal(value){
    try{
      const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const body=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:enc.encode(APP_PAGE)},key,enc.encode(value));
      return {id:id(),key,iv,body};
    }catch{throw Error("vault");}
  }
  async function credential(expected){
    require(configured,"service");
    const r=await get("state",credentialKey);
    require(expected && r?.id===expected,"changed");
    try{
      require(r.key.extractable===false && r.iv.length===12);
      const raw=await crypto.subtle.decrypt({name:"AES-GCM",iv:r.iv,additionalData:enc.encode(APP_PAGE)},r.key,r.body);
      const value=new TextDecoder().decode(raw);
      new Uint8Array(raw).fill(0);
      require(model.accepts(value));
      return value;
    }catch{throw Error("vault");}
  }
  // Read and reserve in ONE durable read/write transaction, including across tabs.
  // Never wait for the model before counting the attempt. A crash or uncertain
  // timeout leaves the entire upper estimate reserved, even after clearing cache.
  async function account(amount,result){
    let next,reason="";
    await write((state,_,tx)=>{
      const r=state.get(meterKey);
      r.onsuccess=()=>{
        const m=r.result===undefined?fresh():r.result;
        if(!usable(m)){reason="locked";tx.abort();return;}
        if(!result){
          if(capped(m)||m.estimate+m.reserved+amount>MAX_COST){reason="budget";tx.abort();return;}
          m.calls++;m.reserved+=amount;
        }else{
          if(m.reserved<amount){reason="locked";tx.abort();return;}
          if(result.unsent)m.calls--;
          if(Number.isSafeInteger(result.charge)&&result.charge>=0){
            m.reserved-=amount;
            m.estimate+=result.charge;m.input+=result.input||0;m.output+=result.output||0;
            if(result.charge>amount)m.halted=true;
          }
        }
        next=m;state.put(m,meterKey);
      };
    }).catch(()=>{throw Error(reason||"storage");});
    meter=next;
  }
  function clearFields(){
    for(const field of document.querySelectorAll("input.l-code"))field.value="";
  }
  function forget(){
    savedId="";showing=false;epoch++;clearFields();
    for(const c of active)c.abort();
  }
  let changes;
  // Some browsing modes permit local storage but restrict cross-tab channels.
  // Every send still checks the current record even without notifications.
  try{if(configured && window.BroadcastChannel)changes=new BroadcastChannel(name);}catch{}
  async function refresh(){
    forget();
    try{await init();await sync();}catch{fault=true;}
    await mount();
  }
  if(changes)changes.onmessage=refresh;
  window.addEventListener("pagehide",forget);
  window.addEventListener("pageshow",e=>{if(e.persisted)refresh();});
  function check(valid){
    require(configured,"service");require(enabled(),"disabled");
    require(navigator.onLine!==false,"offline");require(valid()&&!document.hidden,"changed");
  }
  async function send(q,valid){
    check(valid);
    const amount=model.ceiling(q);
    require(Number.isSafeInteger(amount)&&amount>0&&amount<=MAX_COST,"budget");
    const expected=savedId;
    await account(amount);
    let secret;
    try{secret=await credential(expected);check(valid);}
    catch(e){await account(amount,{unsent:true,charge:0});throw e;}
    const token=epoch,controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),30000);
    active.add(controller);
    let response;
    try{response=await model.generate(q,secret,controller.signal);}
    finally{active.delete(controller);clearTimeout(timer);}
    // If persistence now fails, the earlier reservation still counts.
    await account(amount,response).catch(()=>{});
    if(token!==epoch)throw Error("disabled");
    if(response.error)throw Error(response.error==="network"&&navigator.onLine===false?"offline":response.error);
    return response.result;
  }
  async function peek(q){
    await init();
    const record=await get("results",await cacheKey(q));
    const groups=[];
    for(const v of Array.isArray(record)?record:[]){
      try{
        require(typeof v.provider==="string" && /^[a-zA-Z0-9 -]{1,32}$/.test(v.provider));
        S.output({...q,round:v.round},v.result);groups.push(v);
      }catch{} // Do not paint a partial/corrupt result, even when it was previously cached.
    }
    return groups;
  }
  async function remember(key,item,turn){
    await write((state,results,tx)=>{
      const row=results.get(key),index=state.get("index"),generation=state.get("generation");
      generation.onsuccess=()=>{
        if(turn.epoch!==epoch || (generation.result||0)!==turn.generation){tx.abort();return;}
        const list=Array.isArray(row.result)?row.result.filter(v=>v?.round!==item.round):[];
        list.push(item);list.sort((a,b)=>a.round-b.round);
        const bytes=enc.encode(JSON.stringify(list)).length;
        if(bytes>5*1024*1024){tx.abort();return;}
        const entries=(index.result||[]).filter(e=>e.key!==key);
        entries.push({key,bytes,count:list.length});
        let size=entries.reduce((n,e)=>n+e.bytes,0);
        while(entries.length>1000 || size>5*1024*1024){
          const first=entries.shift();size-=first.bytes;results.delete(first.key);
        }
        results.put(list,key);state.put(entries,"index");
      };
    });
  }
  async function generate(q,valid){
    S.request(q);
    await init();
    const key=await cacheKey(q),jobKey=key+":"+q.round;
    if(jobs.has(jobKey))return jobs.get(jobKey);
    const run=async()=>{
      await sync();
      const turn={epoch,generation:(await get("state","generation"))||0};
      const old=await peek(q);
      const hit=old.find(r=>r.round===q.round);
      if(hit)return hit;
      require(enabled(),"disabled");
      const data=await send(q,()=>valid() && turn.epoch===epoch);
      require(turn.epoch===epoch && enabled(),"disabled");
      const result=S.output(q,data);
      if(q.task==="context"){
        const seen=new Set(old.flatMap(v=>v.result.examples.map(e=>S.key(e.sentence))));
        require(!result.examples.some(e=>seen.has(S.key(e.sentence))),"duplicate");
      }
      const item={provider:model.name,round:q.round,result,at:Date.now()};
      try{await remember(key,item,turn);}
      catch{return {...item,temporary:true};}
      return item;
    };
    const start=()=>navigator.locks?.request?navigator.locks.request(name+jobKey,run):run();
    const promise=Promise.resolve().then(start).finally(()=>jobs.delete(jobKey));
    jobs.set(jobKey,promise);
    return promise;
  }
  async function clear(){
    ++epoch;
    await write((state,results)=>{
      state.put(id(),"generation");state.delete("index");results.clear();
    });
  }

  const control=(act,text,c="")=>'<button type="button" class="l-control '+c+'" data-learn="'+act+'">'+text+'</button>';
  const money=n=>"¥"+(n/1000000).toFixed(4).replace(/(\.\d\d)00$/,"$1");
  const trial=()=>MAX_CALLS+' 次或 '+money(MAX_COST)+'，先到即停';
  function consent(inCard=false){
    if(fault)return '<p class="s-foot">'+messages.storage+'</p>';
    if(!configured)return '<p class="s-foot l-off">预览中不接收密钥。请在原图标里使用 DeepSeek。</p>';
    if(capped(meter))return '<p class="s-foot l-off">'+messages.budget+'</p>';
    return '<div class="l-consent"><p>仅主动拓展时发送选词、短句或义项和例句偏好给 DeepSeek。按量计费，本机试用 '+trial()+'。查词和发音免费。</p>'+
      '<label>DeepSeek API 密钥<input class="l-code" type="password" name="deepseek" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="132" placeholder="粘贴或用 iPhone「密码」填入"></label>'+
      '<small>加密保存在本机，下次自动使用。可在设置中移除。</small>'+
      control(inCard?"allow":"enable",inCard?"保存并拓展":"保存并启用","l-primary")+'</div>';
  }
  const panel=()=>'<section class="panel" id="learning-panel"><h3>语境拓展</h3><div id="l-settings"></div></section>';
  async function mount(note=""){
    const box=document.getElementById("l-settings");
    if(!box)return;
    await ready();
    let index;
    if(!fault)try{await sync();index=await get("state","index");}catch{fault=true;}
    if(!box.isConnected)return;
    const usage=!fault && configured?'<div class="l-meter"><strong>本机试用</strong><span>'+meter.calls+' / '+MAX_CALLS+' 次</span>'+
      '<span>估算 '+money(meter.estimate)+'</span><span>上限 '+money(MAX_COST)+'</span></div>'+
      '<p class="t-muted">'+(meter.reserved?'预留 '+money(meter.reserved)+'。':"")+
      (capped(meter)?'已停止新增调用。':"")+'输入 '+meter.input+' · 输出 '+meter.output+' tokens。仅统计本机，实际费用以 DeepSeek 账单为准。</p>':"";
    const count=(index||[]).reduce((n,x)=>n+x.count,0);
    box.innerHTML='<div class="t-between"><span class="t-strong">DeepSeek · '+(enabled()?"已保存到本机":!configured?"本机预览":"未启用")+'</span>'+
      (configured&&!fault&&!capped(meter)?control("consent",showing?"收起":enabled()?"更换密钥":"启用"):"")+'</div>'+
      (!configured || fault || showing?consent():"")+
      (enabled()?'<div class="t-between">'+control("test","检测连接")+control("pause","移除密钥")+'</div>':"")+usage+
      (configured?'<div class="t-between"><span>例句偏好</span><select class="l-theme" aria-label="例句偏好"><option value="studio">音乐与录音</option><option value="daily" '+(theme==="daily"?"selected":"")+'>日常生活</option></select></div>':"")+
      '<div class="t-between"><span class="t-muted">本机缓存 · '+count+' 份</span>'+(count?control("clear","清理缓存"):"")+'</div>'+
      '<p role="status" class="t-muted" id="l-notice">'+esc(note)+'</p>';
  }
  async function submit(button,valid){
    const field=button.parentNode.querySelector(".l-code");
    const value=(field?.value||"").trim();
    clearFields();
    require(configured,"service");
    require(model.accepts(value),"code");
    button.disabled=true;
    const token=epoch;
    try{
      await init();await sync();
      const record=await seal(value);
      require(valid() && !document.hidden && token===epoch,"changed");
      require(!capped(meter),"budget");
      await write(state=>state.put(record,credentialKey)).catch(()=>{throw Error("vault");});
      changes?.postMessage("changed");
      require(await credential(record.id)===value,"vault");
      require(token===epoch,"changed");
      savedId=record.id;showing=false;
      navigator.storage?.persist?.().catch(()=>{});
    }finally{button.disabled=false;}
  }
  async function test(){
    check(()=>true);
    const token=epoch,c=new AbortController(),timer=setTimeout(()=>c.abort(),9000);
    active.add(c);
    try{
      const value=await credential(savedId);
      check(()=>token===epoch);
      await model.test(value,c.signal);
      require(token===epoch,"disabled");
    }catch(e){
      if(token!==epoch)throw Error("disabled");
      if(Object.hasOwn(messages,e.message))throw e;
      throw Error(c.signal.aborted?"timeout":"network");
    }finally{active.delete(c);clearTimeout(timer);}
  }
  async function manage(b){
    const act=b.dataset.learn;
    b.disabled=true;
    let note="";
    try{
      if(act==="consent")showing=!showing;
      if(act==="enable"){await submit(b,()=>b.isConnected);note="已启用，下次自动使用。";}
      if(act==="pause" && confirm("移除本机的 DeepSeek 密钥？收藏、缓存和用量保留。")){
        await write(state=>state.delete(credentialKey));
        forget();changes?.postMessage("changed");note="已停用，已移除本机密钥。";
      }
      if(act==="test"){await test();note="连接正常。只核对了模型列表，没有生成内容。";}
      if(act==="clear" && confirm("清除拓展缓存？收藏、来源、笔记、进度和用量会保留。")){
        await clear();note="已清理缓存，收藏和用量未变。";
      }
    }catch(e){note=explain(e);}
    finally{b.disabled=false;await mount(note);}
  }
  document.addEventListener("click",e=>{
    const b=e.target.closest("#learning-panel [data-learn]");
    if(b && !b.disabled)manage(b).catch(()=>{});
  });
  document.addEventListener("keydown",e=>{
    if(e.target.matches?.(".l-code")){
      e.stopImmediatePropagation();
      if(e.key==="Enter"){e.preventDefault();e.target.blur();}
    }
  },true);
  document.addEventListener("change",e=>{
    if(e.target.matches("#learning-panel .l-theme")){
      const value=e.target.value==="daily"?"daily":"studio";
      write(state=>state.put(value,"theme")).then(()=>mount()).catch(e=>mount(explain(e)));
    }
  });
  // Transfer only cached lesson groups, their display preference and the
  // spent meter. Never enumerate state (it also contains the device vault).
  const transferKey="full-restore-id";
  function checkArchive(data) {
    const ok=x=>{if(!x) throw Error("精读拓展缓存不完整，已停止。");};
    ok(data && ["studio","daily"].includes(data.theme) && usable(data.meter) &&
      Array.isArray(data.rows) && data.rows.length<=1000);
    const seen=new Set();
    let total=0;
    return data.rows.map(({key,items})=>{
      ok(/^[a-f0-9]{64}$/.test(key) && !seen.has(key) && Array.isArray(items) && items.length);
      seen.add(key);
      // As on first read, peek() checks the lesson against its actual query
      // with LessonSchema.output before rendering anything from this store.
      for (const v of items) ok(v && typeof v.provider==="string" && /^[a-zA-Z0-9 -]{1,32}$/.test(v.provider) &&
        Number.isSafeInteger(v.round) && v.round>=0 && v.round<=1000000 &&
        Number.isSafeInteger(v.at) && v.at>0 && v.result && typeof v.result==="object" && !Array.isArray(v.result));
      const bytes=enc.encode(JSON.stringify(items)).length;
      total+=bytes;ok(total<=5*1024*1024);
      return {key,bytes,count:items.length};
    });
  }
  const transfer={
    async capture(){
      await init();
      if(jobs.size || active.size)throw Error("请等精读拓展结束后再备份。");
      const index=(await get("state","index"))||[];
      const rows=await Promise.all(index.map(async({key})=>({key,items:await get("results",key)})));
      const current=(await get("state",meterKey))??fresh();
      const data={rows,theme:(await get("state","theme"))??"studio",meter:current};
      checkArchive(data);
      return data;
    },
    validate:checkArchive,
    async assertEmpty(){
      await init();
      if(jobs.size || active.size || (await get("state","index"))?.length || await get("state",meterKey) ||
          await get("state",credentialKey) || await get("state",transferKey))
        throw Error("这里已有拓展记录或密钥，请在新图标里恢复。");
    },
    async restore(data,token){
      const index=checkArchive(data);
      await transfer.assertEmpty();
      await write((state,results,tx)=>{
        const count=results.count(), cred=state.get(credentialKey),usage=state.get(meterKey),
          marker=state.get(transferKey),theme=state.get("theme");
        theme.onsuccess=()=>{
          if(count.result || cred.result || usage.result || marker.result){tx.abort();return;}
          state.put({token,theme:theme.result},transferKey);
          for (const row of data.rows)results.add(row.items,row.key);
          state.put(data.theme,"theme");
          state.put(index,"index");
          if(Object.keys(fresh()).some(k=>data.meter[k]!==fresh()[k]))state.put(data.meter,meterKey);
        };
      },true);
    },
    async settle(token,rollback){
      await init();
      await write((state,results,tx)=>{
        const r=state.get(transferKey);
        r.onsuccess=()=>{
          if(!r.result)return;
          if(r.result.token!==token){tx.abort();return;}
          if(rollback){
            results.clear();state.delete("index");state.delete(meterKey);
            if(r.result.theme===undefined)state.delete("theme");else state.put(r.result.theme,"theme");
          }
          state.delete(transferKey);
        };
      },true);
      await sync();
    }
  };
  window.Learning=Object.freeze({transfer,ready,enabled,peek,generate,explain,control,consent,submit,panel,mount,
    get theme(){return theme;},get configured(){return configured;}});
})();
