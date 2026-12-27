/* Single study dialog for all entry points, backed by the existing progress and player.
   Local lookup is synchronous. Optional contextual study is always gesture driven. */
(() => {
  "use strict";
  const get=id=>document.getElementById(id);
  const voices=["ryan","aiden","heart"], name=v=>v[0].toUpperCase()+v.slice(1);
  const lower=s=>s.toLowerCase().replace(/[’‘ʼ＇]/g,"'").replace(/[‑‐]/g,"-");
  const ipa=s=>(s||"").trim().replace(/^[/\[]|[/\]]$/g,"");
  const eqSound=s=>ipa(s).replace(/[ˈˌ.ː\s]/g,"").replaceAll("ɹ","r").replaceAll("ɡ","g").replaceAll("ər","ɚ").replace(/e(?!ɪ)/g,"ɛ");
  const ranges=LessonSchema.ranges;
  function words(text,selected=-1,hint=null) {
    let out="",end=0;
    for(const m of ranges(text)) {
      out+=esc(text.slice(end,m.index));
      end=m.index+m[0].length;
      const hot=m.index===selected?" hot":hint && m.index>=hint.start && end<=hint.end?" clue":"";
      out+='<span class="s-token'+hot+'" role="button" tabindex="0" data-start="'+m.index+'">'+esc(m[0])+'</span>';
    }
    return out+esc(text.slice(end));
  }
  const glyphs={
    sound:'<path d="M3 9v6h4l5 4V5L7 9H3Z M16 8a6 6 0 0 1 0 8 M19 5a10 10 0 0 1 0 14"/>',
    star:'<path d="m12 3 2.9 5.8 6.4.9-4.7 4.6 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.7-4.6 6.4-.9z"/>',
    close:'<path d="m6 6 12 12M6 18 18 6"/>',back:'<path d="m15 5-7 7 7 7"/>',
    arrow:'<path d="m6 9 6 6 6-6"/>',wave:'<path d="M3 10v4m4-8v12m5-15v18m5-15v12m4-8v4"/>',
    quotes:'<path d="M4 6h16v12H9l-5 3V6zm4 4h8m-8 4h5"/>',
    hint:'<path d="M9 17c0-3-4-3.5-4-8a7 7 0 1 1 14 0c0 4.5-4 5-4 8ZM10 21h4"/>',
    refresh:'<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>'
  };
  const icon=(id,size=20)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+glyphs[id]+'</svg>';
  const button=(act,title,content,attrs="")=>'<button type="button" data-study="'+act+'" aria-label="'+esc(title)+'" '+attrs+'>'+content+'</button>';
  const mediaOf=(r,k)=>Object.fromEntries(voices.flatMap(v=>{
    const m=r.audio[k]?.[v];
    return m?.state==="ready"?[[v,{sha256:m.sha256,bytes:m.bytes}]]:[];
  }));
  const sourceOf=(r,k)=>({id:r.id,scope:k,sentence:r[k],translation:k==="text"?r.meaning:r.translation,media:mediaOf(r,k)});
  const exSource=(id,e)=>({id,scope:"example",sentence:e.sentence,translation:e.translation||"",media:{},parent:e.parent});
  let origin, suspend, notifyClose, root, frames=[], voice, firstFocus, scrollY;
  const top=()=>frames.at(-1);
  const saved=()=>progress.listening?.study||[];
  const same=(a,b)=>a.type===b.type && a.id===b.id && a.scope===b.scope && a.sentence===b.sentence &&
    a.start===b.start && a.end===b.end && a.sense===b.sense;
  const references=()=>saved().flatMap(s=>Object.values(s.media).map(m=>m.sha256));
  function record(f) {
    const {id,scope,sentence,translation,media}=f.source;
    const item={type:f.word?"word":"example",id,scope,sentence,translation,media,at:Date.now(),start:f.start||0,end:f.end||0};
    for(const key of ["word","meaning","lemma","sense","phrase","note","ipa","pos"])item[key]=f[key]||"";
    if(f.choice)item.choice=f.choice;
    if(f.source.parent)item.parent=f.source.parent;
    if(f.current){
      const {meaning,pattern,usage}=f.current.result;
      item.insight={meaning,pattern,usage,provider:f.current.provider};
    }else if(f.insight)item.insight=f.insight;
    return item;
  }
  const exampleRecord=(id,e)=>record({source:exSource(id,e)});
  function starButton(item,index="") {
    const on=saved().some(s=>same(s,item));
    const label=(on?"取消收藏":"收藏")+(item.type==="word"?"单词":"例句");
    return button("star",label,icon("star",index===""?24:19),'class="s-star" aria-pressed="'+on+'" data-index="'+index+'"');
  }
  function changeStar(item,b) {
    const before=saved(), next=before.filter(s=>!same(s,item));
    const add=before.length===next.length;
    if(add)next.unshift(item);
    // One backwards-readable value under ProgressGuard's write barrier and
    // encrypted backup journal. Commit before painting the new star.
    const candidate={...progress,listening:{...progress.listening,study:next}};
    let valid=true;
    try{ProgressGuard.compose(candidate);}catch{valid=false;}
    if(!valid || !ProgressGuard.save(candidate)){
      const msg="未保存，原收藏仍在。请检查空间或重新打开。";
      if(root)get("s-error").textContent=msg;else voiceNotice(msg);
      return;
    }
    progress.listening=candidate.listening;
    if(root)get("s-error").textContent="";
    const i=b.dataset.index;
    b.outerHTML=starButton(item,i);
    if(add)navigator.storage?.persist?.().catch(()=>{});
    if(top()?.word && i==="")top().starred=add;
    updateExamples();
  }
  function exactEntry(word) {
    const key=lower(word);
    return window.WORDS?.find(w=>lower(w.word)===key);
  }
  function findSource(source,start,word) {
    if(source.scope!=="text" || lower(source.sentence)!==lower(word))return null;
    const card=PrivateStore.list().find(r=>r.id===source.id && r.text===source.sentence && r.kind==="word");
    if(!card?.sentence)return null;
    const matches=ranges(card.sentence).filter(m=>lower(m[0])===lower(word));
    if(matches.length!==1)return null;
    return {source:sourceOf(card,"sentence"),start:matches[0].index};
  }
  function analyze(source,start,snapshot) {
    const target=ranges(source.sentence).find(m=>m.index===start);
    if(!target)return;
    const alt=!snapshot && findSource(source,start,target[0]);
    if(alt){source=alt.source;start=alt.start;}
    const sentence=source.sentence;
    const word=ranges(sentence).find(m=>m.index===start)[0], end=start+word.length;
    const facts=WordContext.analyze(sentence,start,end)||{};
    if(lower(word)==="before" && ranges(S.excerpt(sentence,start,end).text).length>1){
      const use=S.semantic(sentence,start,end);
      const pos=({noun:"介词",ing:"介词",clause:"连词",adverb:"副词"})[use];
      if(pos)Object.assign(facts,{pos,meaning:use==="adverb"?"以前，曾经":"在……之前",sense:"before."+use});
    }
    const row=PrivateStore.list().find(r=>r.id===source.id && r.kind==="word" && lower(r.text)===lower(word) &&
      (r.sentence===sentence || r.text===sentence || r.examples.some(e=>e.sentence===sentence)));
    const known=exactEntry(word);
    const entry=known?.senses?.find(s=>s.context===sentence || s.example===sentence) || known;
    const dict=Phones.gloss?.(word);
    const synced=row && (!facts.ipa || !row.ipa || eqSound(facts.ipa)===eqSound(row.ipa));
    const unconfirmed=!!facts.note && !facts.meaning && !snapshot?.ipa && !row?.ipa;
    const reading=ipa(snapshot?.ipa || facts.ipa || (synced && row.ipa) || (!unconfirmed && entry?.ipa));
    const sound=unconfirmed ? {} : Phones.lookup(word,reading)||{};
    const meaning=snapshot?.meaning || facts.meaning || (synced && row.meaning) || entry?.zh || dict?.meaning || sound.meaning || "";
    const f={source,start,end,word,reading,sound,entry,unconfirmed,
      ipa:reading||sound.ipa||"",sense:snapshot?.sense || facts.sense || meaning,
      lemma:snapshot?.lemma || facts.lemma || dict?.lemma || "",
      meaning,pos:snapshot?.pos || facts.pos || dict?.pos || sound.pos || "",
      note:snapshot?.note || (synced && row.ipa && !facts.meaning?"":facts.note) || "",phrase:snapshot?.phrase || facts.phrase || "",
      origin:snapshot?"收藏":facts.meaning?"本句":synced && row.meaning?"随句同步":entry?.zh?"词库":"词典",
      group:0,tab:"",bySound:false,selected:-1,shown:new Set(),scroll:0,
      localSense:facts.sense||"",prior:synced?row.examples:[],turn:0,choice:snapshot?.choice||"",insight:snapshot?.insight};
    if(f.choice){
      const choices=localChoices(f);
      if(choices.length)f.choices=[...new Set([f.choice,...choices])];
    }
    return f;
  }
  const S=LessonSchema, learn=Learning;
  let phonesReady=false;
  Phones.ready.then(()=>{phonesReady=true;}).catch(()=>{});
  // Use the progress v3 shape for words outside SpeakFlow. Full identity is the
  // source text, scope, sense and range. This namespace is never sent to a service.
  const libraryId="00000000-0000-4000-8000-000000000000";
  function passage(text,{translation="",highlight="",upper=false,term=false,breakdown=false,sourceIndex}={}){
    if(!text || !ranges(text).length)return esc(text||"");
    let html=words(text);
    const attributes=' data-passage="1" data-zh="'+esc(translation)+'" data-kind="'+(term?"text":"sentence")+'"'+
      (Number.isSafeInteger(sourceIndex)&&sourceIndex>=0?' data-source-index="'+sourceIndex+'"':"");
    if(highlight){
      const targets=ranges(highlight).map(m=>lower(m[0])),all=ranges(text),hits=new Set();
      if(targets.length)for(let i=0;i<all.length;i++){
        if(targets.every((v,j)=>all[i+j] && lower(all[i+j][0])===v))
          for(const m of all.slice(i,i+targets.length))hits.add(m.index);
      }
      html=html.replace(/class="s-token" role="button" tabindex="0" data-start="(\d+)"/g,(m,i)=>hits.has(+i)?m.replace("s-token","s-token clue"):m);
    }
    return '<span class="s-passage'+(term?" s-term":"")+(upper?" s-upper":"")+'" lang="en"'+attributes+'>'+html+'</span>'+
      (breakdown && ranges(text).length>1?button("analyze-text","拆解这句","拆解这句",'class="s-break"'):"");
  }
  function fromPassage(el){
    return {id:libraryId,scope:el.dataset.kind,sentence:el.textContent,translation:el.dataset.zh||"",media:{}};
  }
  function openText(text){
    const first=ranges(text)[0];
    if(!first)return;
    const source={id:libraryId,scope:"text",sentence:text,translation:"",media:{}};
    if(ranges(text).length===1)display(analyze(source,first.index));
    else display({source,word:"",scroll:0,tab:"",heading:"点词精读"},false,false);
  }
  function available(f) {
    const {sentence}=f.source,w=f.entry;
    const authored=WordContext.all(sentence,f.start,f.end);
    const existing=f.prior.filter(e=>e.sentence && e.sentence!==sentence);
    if(!authored.length && !existing.length && w?.context && w?.contextZh && w.context!==sentence && !w.senses?.length){
      const m=ranges(w.context).find(m=>lower(m[0])===lower(f.word));
      const facts=m && WordContext.analyze(w.context,m.index,m.index+m[0].length);
      if(m && (!facts.sense || !f.localSense || facts.sense===f.localSense))
        existing.push({sentence:w.context,translation:w.contextZh,reference:true});
    }
    const seen=new Set([S.key(sentence)]);
    const verified=authored.length>=3 && !!f.localSense;
    const rows=verified?[...authored,...existing]:[...existing,...authored];
    f.local=rows.filter(e=>{
      const key=S.key(e.sentence);
      if(!key||seen.has(key))return false;
      seen.add(key);return true;
    });
    f.complete=verified || (f.origin==="随句同步" && f.local.filter(e=>!e.reference && e.translation).length>=3);
    f.localGroups=Math.ceil(f.local.length/3);
    f.generated||=[];
    setPage(f,0);
  }
  function setPage(f,n){
    f.groupCount=Math.max(1,f.localGroups+f.generated.length);
    f.group=(n+f.groupCount)%f.groupCount;
    const item=f.generated[f.group-f.localGroups];
    f.current=item;
    if(item){
      const r=item.result;
      const parent={word:f.word,scope:f.source.scope,sentence:f.source.sentence,start:f.start,end:f.end,meaning:r.meaning,
        pattern:r.pattern,usage:r.usage,provider:item.provider,choice:f.choice||""};
      f.examples=r.examples.map(e=>({...e,parent}));
    }else f.examples=f.local.slice(f.group*3,f.group*3+3);
  }
  const senseMap={
    bass:[["名词 · 低音、低频声部","beɪs"],["名词 · 贝斯乐器","beɪs"],["名词 · 鲈鱼","bæs"]],
    read:[["动词 · 现在时或原形，阅读","riːd"],["动词 · 过去式，读了","rɛd"],["动词 · 过去分词，读过","rɛd"]],
    before:[["介词 · 在……之前，后接名词"],["连词 · 在……之前，后接从句"],["副词 · 以前"]]
  };
  function localChoices(f){
    const word=lower(f.word),fixed=Object.hasOwn(senseMap,word)?senseMap[word]:null;
    if(fixed)return fixed.map(x=>x[0]);
    const senses=exactEntry(f.word)?.senses?.map(v=>v.zh)||[];
    if(senses.length>1)return [...new Set(senses.filter(t=>t && t.length<=42 && /\p{Script=Han}/u.test(t)))].slice(0,5);
    return [];
  }
  function chooseSense(f,choice){
    f.choice=choice;f.generated=[];f.current=f.depth=null;f.error="";f.shown.clear();
    const fixed=senseMap[lower(f.word)];
    const selected=Array.isArray(fixed) && fixed.find(x=>x[0]===choice);
    if(selected?.[1]){
      f.unconfirmed=false;f.ipa=f.reading=selected[1];
      f.sound=Phones.lookup(f.word,f.ipa)||{};
    }
    f.sense=choice;f.note="";f.insight=null;
    const bits=choice.split(" · ");
    if(bits.length>1)f.pos=bits.shift();
    f.meaning=bits.join(" · ");f.origin="所选";
    // Older imported examples don't carry a stable sense identifier. Keep
    // them available as references without asserting they match this choice.
    f.local=(f.local||[]).map(e=>({...e,reference:true}));
    f.localGroups=Math.ceil(f.local.length/3);f.complete=false;setPage(f,0);
  }
  function requestFor(f,task,round=0){
    const index=f.word?f.start:f.anchor??ranges(f.source.sentence)[0]?.index;
    const end=f.word?f.end:index+ranges(f.source.sentence).find(m=>m.index===index)?.[0].length;
    return S.make(task,f.source.sentence,index,end,{choice:["context","depth"].includes(task)?f.choice||"":"",
      theme:learn.theme,round});
  }
  function isTerm(f){
    if(!f.word)return false;
    try{return ranges(S.excerpt(f.source.sentence,f.start,f.end).text).length===1;}catch{return false;}
  }
  function adjust(f,reset=false){
    if(top()!==f || !root || document.hidden)return;
    redraw();
    if(!f.tab)return;
    const section=get("s-content").querySelector('[aria-expanded="true"].s-disclose')?.parentNode,box=get("s-content");
    if(!section)return;
    const dy=section.getBoundingClientRect().top-box.getBoundingClientRect().top;
    if(reset || dy<0 || section.getBoundingClientRect().bottom>box.getBoundingClientRect().bottom){
      // Keep full lines above the open section when there is room for them.
      box.scrollTop+=dy;
      const gloss=box.querySelector(".s-gloss");
      if(gloss && gloss.getBoundingClientRect().top<box.getBoundingClientRect().top &&
         gloss.getBoundingClientRect().bottom>box.getBoundingClientRect().top)box.scrollTop=0;
    }
  }
  function accept(f,task,groups,cache=false){
    const last=groups.at(-1);
    f.cached=cache;
    f.temporary=!!last.temporary;
    if(task==="context"){
      f.generated=groups;setPage(f,f.localGroups+groups.length-1);
    }else if(task==="senses")f.choices=last.result.senses;
    else f[task]=last;
  }
  // Read-through only on an explicit expansion. Re-rendering, returning to a
  // parent, scrolling, restoring a star and changing a voice never invoke a model.
  async function explore(f,{more=false,auto=true}={}){
    if(!f.tab || f.tab==="practice" || f.busy)return;
    const tab=f.tab,turn=++f.turn;
    const valid=()=>root && top()===f && !document.hidden && f.tab===tab && f.turn===turn;
    if(f.word&&!f.local)available(f);
    f.term=isTerm(f);
    let task=tab==="examples"?"context":tab;
    f.error="";f.consent=false;f.retryMore=more;f.wantMore=false;
    if(task!=="sentence" && f.term && !f.choice){
      f.choices||=localChoices(f);
      if(f.choices.length){adjust(f);return;}
      task="senses";
    }
    if(!more && (task==="context"?f.generated.length:f[task])){adjust(f);return;}
    let paint=true;
    f.busy="cache";
    try{
      await learn.ready();
      if(!valid())return;
      const q=requestFor(f,task);
      const groups=await learn.peek(q);
      if(!valid())return;
      if(groups.length && !more){accept(f,task,groups,true);return;}
      if(task==="context" && !more && f.complete && !f.term){paint=false;return;}
      if(navigator.onLine===false)throw Error("offline");
      if(!learn.enabled()){
        f.consent=true;f.wantMore=more;return;
      }
      if(!auto)return;
      if(more)q.round=Math.max(-1,...groups.map(v=>v.round),...f.generated.map(v=>v.round))+1;
      f.busy=task;adjust(f);
      const item=await learn.generate(q,valid);
      if(!valid())return;
      const previous=[...groups];
      if(task==="context")for(const v of f.generated)if(!previous.some(x=>x.round===v.round))previous.push(v);
      accept(f,task,[...previous.filter(v=>v.round!==item.round),item]);
    }catch(e){
      if(valid()){
        f.error=learn.explain(e);
        if(!learn.enabled() && learn.configured && e.message!=="offline")f.consent=true;
      }
    }finally{
      if(f.turn===turn){f.busy="";if(paint && valid())adjust(f,!f.error && (more||task==="senses"));}
    }
  }
  function resetJob(f){
    if(!f)return;
    f.turn=(f.turn||0)+1;f.busy="";f.error="";f.consent=false;
  }
  function information(f){
    if(f.busy && f.busy!=="cache")return '<div class="l-wait" role="status"><i></i>'+({
      context:"正在整理用法与例句…",senses:"正在区分常用义项…",depth:"正在梳理搭配…",sentence:"正在拆解这句…",authorize:"正在启用…"
    }[f.busy]||"正在读取…")+'</div>';
    const fail=f.error?'<div class="l-error" role="alert">'+esc(f.error)+(f.consent?"":learn.control("retry","手动重试"))+'</div>':"";
    if(f.consent)return fail+learn.consent(true);
    if(f.busy)return "";
    if(fail)return fail;
    if(f.temporary)return '<p class="s-foot">储存空间不足，本次结果仅在这张卡中显示。</p>';
    return "";
  }
  function choices(f){
    if(!f.term)return "";
    if(f.choice)return '<div class="l-selected"><span>'+esc(f.choice)+'</span>'+learn.control("choose","换义项")+'</div>';
    if(!f.choices?.length)return "";
    return '<div class="l-options"><p class="s-foot">这是一个单独的词。选择你想学的用法。</p>'+
      f.choices.map((t,i)=>'<button type="button" data-learn="sense" data-i="'+i+'">'+esc(t)+icon("back",14)+'</button>').join("")+'</div>';
  }
  function byline(item,cache=false){
    return '<small class="l-by">'+esc(item.provider)+(item.temporary?" · 本次":cache?" · 本机缓存":"")+'</small>';
  }
  function focusedPhrase(f,pattern){
    const text=f.source.sentence;
    const i=text.lastIndexOf(pattern,f.start);
    if(i>=0 && i+pattern.length>=f.end){
      const index=ranges(text).findIndex(m=>m.index>=i);
      if(index>=0)return passage(pattern,{sourceIndex:index});
    }
    return passage(pattern);
  }
  function examples(f){
    if(!f.local)available(f);
    const choice=choices(f);
    const item=f.current,r=item?.result;
    const lead=r?'<div class="l-intro"><div class="l-caption"><strong>'+(f.term?"这个用法":"在这句里")+'</strong>'+byline(item,f.cached)+'</div>'+
      '<div class="l-focus">'+focusedPhrase(f,r.pattern)+'<span>'+esc(r.meaning)+'</span></div><p>'+esc(r.usage)+'</p></div>':"";
    const rows=f.examples.map((e,i)=>example(e,i,f.source.id,f.shown.has(f.group+":"+i))).join("");
    const pages=f.groupCount>1?button("refresh","换一组例句",icon("refresh",16)+" 换一组 · "+(f.group+1)+"/"+f.groupCount,'class="s-refresh"'):"";
    const more=(!f.term || f.choice) && !f.busy && !f.consent && !f.error && (f.complete||f.generated.length)?
      learn.control("more","AI 再给三句","l-more"):"";
    const label=rows?'<div class="l-caption"><strong>'+(r?"同用法例句":f.examples.some(v=>v.reference)?"本机参考 · 义项待核对":"本机例句")+'</strong>'+
      (f.localGroups && f.generated.length?learn.control("local",r?"本机例句 · "+f.local.length:"回到拓展"):"")+'</div>':"";
    return choice+lead+information(f)+label+'<div class="s-rows">'+rows+
      '<div class="l-actions">'+pages+more+'</div></div>';
  }
  function deep(f){
    const item=f.depth,r=item?.result,choice=choices(f);
    if(!r)return choice+information(f);
    let i=0;f.phrases=[];
    const list=(title,rows)=>!rows.length?"":'<h4>'+title+'</h4>'+rows.map(row=>{
      const e={sentence:row.en,translation:row.zh,parent:{word:f.word,scope:f.source.scope,sentence:f.source.sentence,start:f.start,
        end:f.end,meaning:r.meaning,pattern:f.word,usage:"",provider:item.provider,choice:f.choice||""}};
      f.phrases.push(e);
      return example(e,i,f.source.id,f.shown.has("d:"+i++),true);
    }).join("");
    return choice+information(f)+'<div class="l-deep"><div class="l-caption"><strong>'+esc(r.meaning)+'</strong>'+byline(item,f.cached)+'</div>'+
      list("常用搭配",r.pairs)+list("近义词区别",r.near)+list("词形",r.forms)+
      (r.formation?'<h4>构词</h4><p>'+esc(r.formation)+'</p>':"")+
      (r.pronunciation?'<h4>发音提示</h4><p>'+esc(r.pronunciation)+'</p>':"")+'</div>';
  }
  function sentenceBody(f){
    const item=f.sentence;
    if(!item)return information(f);
    const r=item.result;
    let offset=0;
    const parts=r.parts.map(part=>{
      const line=passage(part.en,{sourceIndex:offset});
      offset+=ranges(part.en).length;
      return '<div class="l-part">'+line+'<p>'+esc(part.zh)+'</p></div>';
    }).join("");
    return information(f)+'<div class="l-intro"><div class="l-caption"><strong>主干</strong>'+byline(item,f.cached)+'</div>'+
      '<p>'+esc(r.core)+'</p>'+parts+
      (r.expression?'<h4>表达与修饰</h4><p>'+esc(r.expression)+'</p>':"")+'</div>';
  }
  function expand(f,tab){
    resetJob(f);
    // Reading a definition must not cancel a just-tapped word, including
    // while its recording is loading. Sounds from a collapsed row can stop.
    if(repeat?.button!==get("s-hear"))silence();
    f.tab=f.tab===tab?"":tab;
    adjust(f);
    if(f.tab && f.tab!=="practice")explore(f);
  }
  function sentenceCard(source,push=false,anchor){
    const first=ranges(source.sentence).find(m=>m.index===anchor)||ranges(source.sentence)[0];
    if(!first)return;
    const part=S.excerpt(source.sentence,first.index,first.index+first[0].length,520);
    if(ranges(part.text).length<2)return display(analyze(source,first.index),push);
    const actual=part.text===source.sentence?source:exSource(source.id,{sentence:part.text});
    const f={source:actual,word:"",scroll:0,tab:"",heading:"句子精读",anchor:part.start};
    display(f,push,false);expand(f,"sentence");
  }
  async function lessonAction(b,f){
    if(!f || f.busy)return;
    const act=b.dataset.learn;
    if(repeat?.button!==get("s-hear") || act==="sense" || act==="choose")silence();
    switch(act){
      case "allow":{
        const turn=++f.turn;
        const valid=()=>top()===f && f.turn===turn && !document.hidden;
        f.busy="authorize";
        try{await learn.submit(b,valid);}
        catch(e){if(valid()){f.error=learn.explain(e);f.busy="";adjust(f);}return;}
        if(!valid())return;
        f.busy="";return explore(f,{more:f.wantMore});
      }
      case "sense":{
        const selected=f.choices[Number(b.dataset.i)];
        if(!selected)return;
        chooseSense(f,selected);adjust(f,true);return explore(f);
      }
      case "choose":{
        const fresh=analyze(f.source,f.start);
        Object.assign(fresh,{tab:f.tab,choices:f.choices,term:true,turn:0,scroll:f.scroll});
        frames[frames.length-1]=fresh;available(fresh);adjust(fresh,true);
        if(!fresh.choices?.length)return explore(fresh);
        return;
      }
      case "more":return explore(f,{more:true});
      case "retry":return explore(f,{more:f.retryMore});
      case "local":setPage(f,f.current?0:f.localGroups+f.generated.length-1);adjust(f,true);return;
    }
  }

  // Never use a remote speech-synthesis voice for a private passage. A browser
  // that cannot identify an installed English voice gets an explicit fallback.
  let utterance,systemTimer,systemRetry=false;
  // The document declares user-initiated media playback to Safari. No device
  // volume, silent switch, output route or microphone access is changed.
  function preparePlayback(){
    try{
      const audio=navigator.audioSession;
      if(audio && (audio.type==="auto" || audio.type==="ambient"))audio.type="playback";
    }catch{}
  }
  function localVoices(){
    try{
      return speechSynthesis.getVoices().filter(v=>v.localService===true && /^en(?:[-_]|$)/i.test(v.lang))
        .sort((a,b)=>Number(/^en[-_]US$/i.test(b.lang))-Number(/^en[-_]US$/i.test(a.lang)));
    }catch{return [];}
  }
  const localVoice=()=>localVoices()[0];
  // Allow the OS to populate its installed voice list before the first tap.
  localVoices();
  function systemText(job){
    if(job.unit || job.sequence || job.frame?.unconfirmed)return "";
    const f=job.frame;
    let text=job.source?.sentence||f?.word;
    if(!text)return "";
    if(!job.source){
      if(lower(text)==="read"){
        const sound=eqSound(f.ipa);
        if(![eqSound("rɛd"),eqSound("riːd")].includes(sound))return "";
        text=sound===eqSound("rɛd")?"red":"reed";
      }else if(lower(text)==="bass"){
        if(eqSound(f.ipa)!==eqSound("beɪs"))return "";
        text="base";
      }else if(/^(live|lead|wind|tear|bow|record|close|present|use|content|minute)$/i.test(text))return "";
    }
    return text;
  }
  function speakSystem(job,valid,events=null){
    if(!valid() || !window.SpeechSynthesisUtterance)return false;
    const text=systemText(job),choices=localVoices();
    if(!text || !choices.length)return false;
    const offset=events?.offset>0 && events.offset<text.length?events.offset:0;
    function attempt(index){
      if(!valid())return;
      const selected=choices[index],u=new SpeechSynthesisUtterance(text.slice(offset));
      u.voice=selected;u.lang=selected.lang;u.rate=.91;
      let started=0;
      const current=()=>valid() && utterance===u;
      const finish=(failed,cancel=false)=>{
        if(!current())return;
        clearTimeout(systemTimer);utterance=null;
        u.onstart=u.onboundary=u.onend=u.onerror=null;
        if(cancel)try{speechSynthesis.cancel();}catch{}
        // A second installed voice may be available if the default was removed.
        // Do not replay anything once reading has begun.
        if(failed && !started && !index && choices[1])return attempt(1);
        job.button?.classList.remove("s-speaking");
        if(events)return events.end(failed);
        if(failed){systemRetry=true;status("朗读未启动，请检查本机英语声音",true);}
        else status("系统朗读");
      };
      u.onstart=()=>{
        if(!current())return;
        started=performance.now();
        clearTimeout(systemTimer);
        systemTimer=setTimeout(()=>finish(true,true),Math.max(12000,u.text.length*250+4000));
        if(events)events.start();else status("系统朗读");
      };
      u.onboundary=e=>{
        if(current() && events && Number.isInteger(e.charIndex) && e.charIndex>=0 && e.charIndex<u.text.length)
          events.boundary(e.charIndex+offset);
      };
      u.onend=()=>finish(!started || performance.now()-started<55);
      u.onerror=()=>finish(true);
      try{
        preparePlayback();
        utterance=u;systemRetry=false;
        job.button?.classList.add("s-speaking");
        if(!events)status("正在启动系统朗读…");
        systemTimer=setTimeout(()=>finish(true,true),events?3300:1400);
        if(speechSynthesis.paused)speechSynthesis.resume();
        speechSynthesis.speak(u);
      }catch{finish(true,true);}
    }
    attempt(0);
    return true;
  }

  let context,node,ticket=0,watch,repeat=null,waiting=false;
  function status(text,again=false) {
    const target=get("s-status")||get("s-outside");
    if(!target)return;
    target.textContent=text;
    if(again && repeat)target.insertAdjacentHTML("beforeend",button("retry","重试发音","重试"));
  }
  function silence() {
    ++ticket;clearInterval(watch);clearTimeout(systemTimer);systemRetry=false;waiting=false;
    if(utterance){
      utterance.onstart=utterance.onboundary=utterance.onend=utterance.onerror=null;utterance=null;
      try{speechSynthesis.cancel();}catch{}
    }
    if(node){node.onended=null;try{node.stop();}catch{}node.disconnect();node=null;}
    repeat=null;
    status("");
    document.querySelectorAll(".s-speaking").forEach(el=>el.classList.remove("s-speaking"));
  }
  function publicPath(f,v,source) {
    if(!window.caches || !window.LibraryAssets)return;
    if(source){
      // Only the immutable URL of an exact public match is ever looked up.
      // A private string never becomes a public URL or cache entry.
      if(ranges(source.sentence).length>1)return LibraryAssets.clip(source.sentence,v);
      return;
    }
    if(!f?.entry)return;
    const w=f.entry;
    if(w.senses?.length>1 || (f.ipa && w.ipa && eqSound(f.ipa)!==eqSound(w.ipa)) ||
       /^(bass|read|live|lead|wind|tear|bow|record|close|present|use)$/i.test(f.word) && (!f.ipa||!w.ipa))return;
    return LibraryAssets.clip(w.word,v,w,"word");
  }
  async function publicBytes(f,v,source) {
    const path=publicPath(f,v,source);
    if(!path)return;
    const hit=await caches.match(new URL(path,location.href).href,{cacheName:"huohuo-public-sound-v1:"+new URL("./",location.href).pathname});
    if(!hit?.ok)return;
    const data=await hit.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),b=>b.toString(16).padStart(2,"0")).join("");
    if(path.endsWith("?h="+hash))return data;
  }
  function storedAudio(f,v,source){
    if(PrivateStore.has(source?.media?.[v]))return source.media[v];
    for(const r of PrivateStore.list()){
      if(source){
        const field=r.kind==="sentence" && r.text===source.sentence?"text":
          r.sentence && r.sentence===source.sentence?"sentence":"";
        const m=r.audio[field]?.[v];
        if(field && PrivateStore.has(m))return m;
      }else if(r.kind==="word" && lower(r.text)===lower(f.word) &&
        (!f.ipa || !r.ipa || eqSound(r.ipa)===eqSound(f.ipa)) &&
        (r.id===f.source.id && (!r.sentence || r.sentence===f.source.sentence) ||
         (r.ipa && eqSound(r.ipa)===eqSound(f.ipa))) && PrivateStore.has(r.audio.text[v])){
        return r.audio.text[v];
      }
    }
  }
  // Shared, strictly offline sources for the Today player. An arbitrary private
  // string never becomes a public URL, and an ambiguous isolated reading never
  // inherits a different pronunciation just because the spelling matches.
  function todayAudio(r,scope,v){
    const text=r[scope],tokens=ranges(text);
    const isolated=tokens.length===1 && tokens[0][0]===text.trim();
    const f=isolated?analyze(sourceOf(r,scope),tokens[0].index):null;
    const source=isolated?null:sourceOf(r,scope);
    const job={source,frame:f,voice:v};
    const safe=!f?.unconfirmed && !!tokens.length;
    const spec={voice:v,text,ipa:f?.ipa||""};
    const sound=f?.sound.sound;
    const wordSample=safe && !!sound && Phones.audio(sound);
    const local=safe && storedAudio(f,v,source);
    const path=safe && publicPath(f,v,source);
    const read=async()=>{
      if(local){
        const data=await PrivateStore.snapshot(local).catch(()=>null);
        if(data)return {data,label:name(v)+" · 收藏录音"};
      }
      if(path){
        const data=await publicBytes(f,v,source).catch(()=>null);
        if(data)return {data,label:name(v)+" · 词库离线"};
      }
      if(safe && PrivateStore.studyAvailable(spec)!==false){
        const hit=await PrivateStore.studySound(spec,false).catch(()=>null);
        if(hit)return {data:hit.data,label:name(v)+" · 本机缓存"};
      }
      if(wordSample){
        const data=await Phones.bytes(sound).catch(()=>null);
        if(data)return {data,label:"Heart · 整词示范"};
      }
    };
    return {read,possible:!!(local || path || wordSample || safe && PrivateStore.studyAvailable(spec)!==false),
      canSpeak:safe && !!systemText(job) && !!localVoice() && !!window.SpeechSynthesisUtterance,
      speak:(valid,events)=>safe && speakSystem(job,valid,events)};
  }
  const away=()=>navigator.connection?.type==="cellular" || !PrivateStore.homeAvailable;
  // When all clip sources are known misses, avoid losing WebKit's first user
  // gesture to an IndexedDB read or a timer. Never displace a matching clip.
  function directSpeech(job){
    const {unit,frame:f,source,voice:v}=job;
    if(unit || job.sequence || f?.unconfirmed || !localVoice() ||
      !away() ||
      !source && (!phonesReady || f.sound.sound && Phones.audio(f.sound.sound)) ||
      storedAudio(f,v,source) || publicPath(f,v,source))return false;
    return PrivateStore.studyAvailable({text:source?source.sentence:f.word,voice:v,ipa:source?"":f.ipa})===false;
  }
  async function resolveAudio(job,valid) {
    const {unit,frame:f,source,voice:v}=job;
    if(!source && f?.unconfirmed)throw Error("uncertain");
    if(job.sequence) {
      await Phones.ready;
      const data=await Promise.all(job.sequence.map(x=>Phones.bytes(x.sound)));
      if(!data.every(Boolean))throw Error("missing");
      return {data,label:"独立示范音"};
    }
    if(unit && !Phones.audio(unit.sound))await Phones.ready;
    if(unit && Phones.audio(unit.sound))return {data:await Phones.bytes(unit.sound),label:unit.variant?"独立音节示范":"独立示范音"};
    if(unit && !unit.variant)throw Error("missing");
    const spec=unit?{text:f.word,voice:"heart",ipa:"",syllable:unit.variant}:
      {text:source?source.sentence:f.word,voice:v,ipa:source?"":f.ipa};
    const label=unit?"Heart 音节示范":name(v);
    if(!unit) {
      const m=storedAudio(f,v,source);
      if(m && PrivateStore.has(m)) {
        const data=await PrivateStore.snapshot(m).catch(()=>null);
        if(data)return {data,label:label+" · 离线"};
      }
      const bytes=await publicBytes(f,v,source).catch(()=>null);
      if(bytes)return {data:bytes,label:label+" · 词库离线"};
    }
    const cached=await PrivateStore.studySound(spec,false);
    if(cached)return {data:cached.data,label:label+" · 离线"};
    if(!valid())throw Error();
    if(!unit && !source && f.sound.sound && !Phones.audio(f.sound.sound))await Phones.ready;
    const sample=!unit && !source && f.sound.sound && Phones.audio(f.sound.sound);
    if(sample && (v==="heart" || !PrivateStore.paired || navigator.onLine===false))
      return {data:await Phones.bytes(f.sound.sound),label:v==="heart"?"Heart · 整词示范":"Heart 示范 · "+name(v)+" 未缓存"};
    if(!valid())throw Error();
    if(!PrivateStore.paired || navigator.onLine===false || away() && !unit && localVoice()){
      if(sample)return {data:await Phones.bytes(f.sound.sound),label:"Heart · 整词示范"};
      throw Error("offline");
    }
    status("正在向 Mac 请求 "+label+"…");
    try {
      // The caller bounds the whole operation. A slow recording may still fill
      // the private cache for next time, but can never interrupt a fallback.
      const result=await PrivateStore.studySound(spec,true,sample?3700:!unit && localVoice()?1700:8000);
      return {data:result.data,label:label+" · "+result.origin};
    } catch(e) {
      if(sample && valid())return {data:await Phones.bytes(f.sound.sound),label:"Heart 示范 · "+name(v)+" 暂不可用",retry:true};
      throw e;
    }
  }
  function pauseOther(){
    if(window.Today?.active)suspend?.();
    else if(typeof stopPublicAudio==="function")stopPublicAudio();
  }
  function audition(job,manual=false) {
    const impatient=repeat?.button===job.button && repeat?.voice===job.voice && (waiting||systemRetry);
    pauseOther();silence();
    if(document.hidden)return;
    const turn=ticket,valid=()=>turn===ticket && !document.hidden;
    repeat=job;
    preparePlayback();
    if((manual || impatient || directSpeech(job)) && speakSystem(job,valid))return;
    try {
      if(!context || context.state==="closed")context=new (window.AudioContext||window.webkitAudioContext)();
      if(context.state!=="running")context.resume().catch(()=>{});
    } catch {if(!speakSystem(job,valid))status("请轻点喇叭重试",true);return;}
    const word=!!job.frame?.word && !job.unit && !job.sequence;
    const fast=word && !!systemText(job) && !!localVoice();
    const owner=context,loading=()=>valid() && waiting;
    waiting=true;
    job.button?.classList.add("s-speaking");
    const prepare=async()=>{
        const {data,label,retry}=await resolveAudio(job,loading);
        if(!loading())return;
        const parts=Array.isArray(data)?data:[data];
        const buffers=await Promise.all(parts.map(bytes=>owner.decodeAudioData(bytes.slice(0))));
        let buffer=buffers[0];
        if(buffers.length>1){
          // Keep independently recorded phonemes separate, never slice the word.
          const gap=Math.round(owner.sampleRate*.075);
          buffer=owner.createBuffer(1,buffers.reduce((n,x)=>n+x.length,0)+gap*(buffers.length-1),owner.sampleRate);
          let at=0;
          for(const part of buffers){buffer.copyToChannel(part.getChannelData(0),0,at);at+=part.length+gap;}
        }
        if(!loading())return;
        if(owner.state!=="running")await owner.resume();
        if(owner.state!=="running" || !buffer.duration)throw Error("tap");
        return {buffer,label,retry};
    };
    const fail=e=>{
      if(!valid())return;
      waiting=false;
      clearInterval(watch);
      if(node){node.onended=null;try{node.stop();}catch{}node.disconnect();node=null;}
      job.button?.classList.remove("s-speaking");
      if(!["uncertain","missing"].includes(e.message) && speakSystem(job,valid))return;
      status(e.message==="uncertain"?"读法未确定，可听原句":e.message==="missing"?"暂无单独示范，可听整词":
        e.message==="offline"?"暂无匹配的本机英语朗读或缓存，可连接 Mac 重试":"暂未取到发音，可检查 Mac 后重试",!["uncertain","missing"].includes(e.message));
    };
    // Bound storage, the home renderer, decoding and resume together. A word
    // with a safe local reading should never wait for a cold sentence renderer.
    let late;
    const timeout=new Promise((_,reject)=>{
      late=setTimeout(()=>reject(Error("late")),fast?850:word?3600:12000);
    });
    Promise.race([prepare(),timeout]).then(result=>{
      if(!loading() || !result)return;
      waiting=false;
      const {buffer,label,retry}=result;
      const current=node=owner.createBufferSource();
      current.buffer=buffer;current.connect(owner.destination);
      const start=owner.currentTime;
      let last=start,tick=performance.now();
      current.onended=()=>{
        if(!valid() || node!==current)return;
        if(owner.currentTime-start+.09<buffer.duration)return fail(Error("early"));
        clearInterval(watch);
        job.button?.classList.remove("s-speaking");current.disconnect();node=null;
      };
      current.start();
      status(label,!!retry);
      watch=setInterval(()=>{
        if(!valid() || node!==current)return;
        if(owner.currentTime>last){last=owner.currentTime;tick=performance.now();}
        // A lost end event after a complete clip must not trigger a second reading.
        if(last>start+buffer.duration+.5)current.onended();
        else if(performance.now()-tick>800)fail(Error("stalled"));
      },200);
    }).catch(fail).finally(()=>clearTimeout(late));
  }
  function readWord(f=top()) {
    if(f?.word)audition({frame:f,voice,button:get("s-hear")});
    else if(f)audition({source:f.source,voice,button:get("s-hear")});
  }
  function example(e,i,id,visible=false,deepRow=false) {
    PrivateStore.studyAvailable({text:e.sentence,voice:root?voice:preferredVoice(),ipa:""});
    return '<div class="s-example'+(deepRow?" l-phrase":"")+'" data-example="'+i+'"><div class="s-extext" lang="en">'+words(e.sentence)+'</div>'+
      (visible && e.translation?'<div class="s-translation">'+esc(e.translation)+'</div>':"")+
      '<div class="s-actions">'+button("hear-example","朗读例句",icon("sound",17)+" 朗读")+
      (e.translation?button("ex-zh","切换本条译文",deepRow?(visible?"收起解释":"看解释"):(visible?"收起译文":"看译文"),'aria-expanded="'+visible+'"'):"")+
      starButton(exampleRecord(id,e),String(i))+'</div></div>';
  }
  function updateExamples() {
    document.querySelectorAll(".t-examples .s-example").forEach(el=>{
      const i=+el.dataset.example,e=origin?.row.examples[i];
      if(e)el.querySelector(".s-star").outerHTML=starButton(exampleRecord(origin.row.id,e),String(i));
    });
  }
  function practice(f) {
    const units=f.bySound?f.sound.groups:f.sound.syllables;
    if(!units?.length)return '<p class="s-foot">暂无可靠切分，可点喇叭重听整词。</p>';
    const rows=units.map((u,i)=>{
      const label=u.letters??u.text, accent=u.stress===1 && !f.bySound && units.length>1;
      if(u.separator)return '<span class="s-separator">'+esc(u.letters)+'</span>';
      const parts=u.sounds?.length?u.sounds:[u];
      const mark=f.selected===i;
      const attrs=' data-unit="'+i+'" aria-pressed="'+mark+'"';
      return '<div class="s-unit'+(mark?" active":"")+(accent?" stress":"")+'">'+
        button("unit",label+(accent?"，重读":""),esc(label),attrs)+
        '<div>'+parts.map((p,j)=>button("unit",p.ipa||"不发音",
          p.ipa?esc((accent?"ˈ":"")+p.ipa):"静音",attrs+' data-part="'+j+'"')).join("")+'</div></div>';
    });
    return '<div class="s-practice"><div class="s-mode">'+[false,true].map((x,i)=>button(x?"phones":"syllables",x?"音素":"音节",x?"音素":"音节",'aria-pressed="'+(f.bySound===x)+'"')).join("")+
      '<small>'+(f.bySound?"点字母或音标":"美式发音")+'</small></div><div class="s-units">'+rows.join("")+'</div>'+
      '<p class="s-foot">'+(f.bySound?"音素使用独立示范音":units.length>1?"ˈ 表示重读音节 · 轻点分开听":"单音节词 · 轻点重听整词")+'</p></div>';
  }
  function detail(f,key,title,glyph,body) {
    const on=f.tab===key;
    return '<section class="s-section">'+button(key,title,icon(glyph,19)+title+icon("arrow",17),
      'class="s-disclose" aria-expanded="'+on+'"')+(on?body(f):"")+'</section>';
  }
  function draw(reset=false,partial=false) {
    const f=top(),parent=frames.at(-2);
    const back=parent?button("parent","返回上一个词",icon("back",16)+esc(parent.word||"例句"),'class="s-parent"'):"";
    const source=f.source, excerpt=source.scope==="example";
    const multi=ranges(source.sentence).length>1;
    const statusLabel=excerpt?"例句":multi?"原句":"单词";
    const savedInsight=f.insight||(!f.word && source.parent);
    const stamp=savedInsight?'<div class="l-snapshot"><small>'+esc(savedInsight.provider)+' · 收藏时</small>'+
      '<p>'+esc(savedInsight.pattern)+' · '+esc(savedInsight.meaning)+'</p>'+
      (savedInsight.usage?'<p>'+esc(savedInsight.usage)+'</p>':"")+'</div>':"";
    const original=source.parent && !(parent && parent.start===source.parent.start && parent.source.sentence===source.parent.sentence)?
      button("original","查看收藏来源","查看来源 · "+esc(source.parent.word),'class="s-reveal"'):"";
    const term=f.word?'<div class="s-title"><h2 lang="en" id="s-word">'+esc(f.word)+'</h2>'+
      button("word","重听整词",icon("sound",23),'id="s-hear"')+starButton(record(f))+'</div>'+
      '<div class="s-meta">'+(f.ipa?'<span lang="en">/'+esc(f.ipa)+'/</span>':"")+
      (f.pos?'<small>'+esc(f.pos)+'</small>':"")+
      (f.lemma && lower(f.lemma)!==lower(f.word)?'<small>原形 '+esc(f.lemma)+'</small>':"")+'</div>':
      '<div class="s-title"><h2 id="s-word">'+esc(f.heading||"收藏的例句")+'</h2>'+button("word","朗读例句",icon("sound",22),'id="s-hear"')+starButton(record(f))+'</div>';
    const meaning=f.word?'<div class="s-gloss">'+
      (f.phrase?'<div class="s-phrase" lang="en">'+esc(f.phrase)+'</div>':"")+
      (f.meaning?'<div>'+(["词典","词库"].includes(f.origin)?'<small>'+f.origin+'义</small> ':"")+esc(f.meaning)+'</div>':
        '<div class="s-foot">词典暂未收录，可展开语境拓展。</div>')+
      (f.note?'<p>'+esc(f.note)+'</p>':"")+'</div>':
      source.translation?button("show","切换例句译文",f.reveal?esc(source.translation):"显示译文",'class="s-reveal"'):"";
    const content=term+'<div role="alert" id="s-error"></div>'+meaning+
      stamp+original+(f.word?detail(f,"practice","拆开练发音","wave",practice)+
        detail(f,"examples","语境拓展","quotes",examples)+detail(f,"depth","深入了解","hint",deep):
        '<p class="s-foot">轻点上方英文，继续查词。</p>')+
      (multi && (!f.word || f.tab==="sentence")?detail(f,"sentence","拆解这句","quotes",sentenceBody):"");
    // Keep the close button, voice picker and highlighted line stable across remote
    // responses, including taps that start before the IndexedDB read completes.
    if(partial){
      const box=get("s-content");
      const previous=root.querySelector(".s-title");
      const error=get("s-error")?.textContent;
      box.innerHTML=content;
      const updated=box.querySelector(".s-title");
      if(previous.querySelector("#s-hear")?.classList.contains("s-speaking"))
        updated.querySelector("#s-hear")?.classList.add("s-speaking");
      if(previous.outerHTML!==updated.outerHTML){
        if(repeat?.button===previous.querySelector("#s-hear"))repeat.button=updated.querySelector("#s-hear");
        previous.replaceWith(updated);
      }
      else updated.remove();
      if(error)get("s-error").textContent=error;
      box.scrollTop=f.scroll;
      return;
    }
    root.classList.toggle("s-settled",!reset);
    root.innerHTML='<section id="s-wrap"><div class="s-top"><div class="s-topline">'+
      (back||'<span>'+statusLabel+'</span>')+
      (multi && f.word?button("split","拆解这句","拆解这句",'class="s-split"'):"")+
      (multi?button("source","听来源句",icon("sound",16)+(excerpt?" 听例句":" 听原句"),'class="s-listen"'):"")+'</div>'+
      '<div id="s-line" lang="en">'+words(source.sentence,f.word?f.start:-1)+'</div></div>'+
      '<section id="s-sheet"><div class="s-grip" aria-hidden="true"><i></i></div>'+
      '<div class="s-bar"><label><select id="s-voice" aria-label="切换声线重听">'+
      voices.map(v=>'<option value="'+v+'" '+(v===voice?"selected":"")+'>'+name(v)+'</option>').join("")+'</select>'+icon("arrow",14)+'</label>'+
      '<span id="s-status" role="status"></span>'+button("close","收起学习卡",icon("close",21),'id="s-close"')+'</div>'+
      '<div id="s-content">'+content+
      '</div></section></section>';
    const head=root.querySelector(".s-title");
    get("s-sheet").insertBefore(head,get("s-content"));
    const line=get("s-line"),hot=line.querySelector(".hot");
    if(hot)line.scrollTop=Math.max(0,hot.offsetTop-line.clientHeight/2+hot.offsetHeight/2);
    get("s-content").scrollTop=reset?0:f.scroll;
    if(reset)get("s-close").focus({preventScroll:true});
  }
  function revealTarget() {
    const line=get("s-line"),hot=line?.querySelector(".hot");
    if(hot && (hot.offsetTop<line.scrollTop || hot.offsetTop+hot.offsetHeight>line.scrollTop+line.clientHeight))
      line.scrollTop=hot.offsetTop+(hot.offsetHeight-line.clientHeight)/2;
  }
  window.addEventListener("resize",()=>{if(root)requestAnimationFrame(revealTarget);});
  function redraw() {
    const f=top(), line=get("s-line").scrollTop, info=get("s-status").textContent;
    f.scroll=get("s-content").scrollTop;
    draw(false,true);get("s-line").scrollTop=line;revealTarget();
    if(info)status(info.replace(/重试$/,""),info.endsWith("重试"));
  }
  function display(f,push=false,play=true) {
    if(!f)return;
    pauseOther();silence();
    if(push && top()){
      const previous=top();
      previous.turn++;
      if(previous.busy){
        previous.busy="";
        previous.error="已切换到其他词。继续时会先查本机缓存。";
      }
    }else resetJob(top());
    f.turn||=0;
    learn.ready();
    if(!root) {
      voice=preferredVoice();
      scrollY=window.scrollY;
      firstFocus=document.activeElement;
      root=document.createElement("dialog");
      root.id="study-card";root.setAttribute("aria-labelledby","s-word");
      root.oncancel=e=>{e.preventDefault();close();};
      root.onclose=e=>{if(e.target===root)close();};
      document.body.append(root);
      document.documentElement.classList.add("studying");
      root.showModal();
    }
    if(push && top()) {
      top().voice=voice;
      top().scroll=get("s-content").scrollTop;
      top().lineScroll=get("s-line").scrollTop;
      if(frames.length>=32)frames.splice(1,1);
    } else frames.pop();
    frames.push(f);
    draw(true);
    if(play)readWord(f);
    // Hydrate a first tap made while the local dictionary is still unpacking.
    if(f.word && !f.sound.ipa)Phones.ready.then(()=>{
      if(top()!==f || !root || f.tab || f.starred)return;
      const richer=analyze(f.source,f.start);
      if(!richer || (!richer.sound.ipa && !richer.meaning))return;
      if(!f.meaning){f.meaning=richer.meaning;f.pos=richer.pos;f.sense=richer.sense;}
      f.sound=richer.sound;f.ipa||=richer.ipa;
      redraw();
    }).catch(()=>{});
  }
  function close(restore=true) {
    silence();
    if(!root)return;
    const old=root;root=null;frames=[];
    old.close();old.remove();
    document.documentElement.classList.remove("studying");
    if(restore){
      firstFocus?.focus?.({preventScroll:true});
      window.scrollTo(0,scrollY);
      notifyClose?.();
      document.dispatchEvent(new Event("reader-closed"));
    }
    firstFocus=null;
  }
  function openSaved(item) {
    if(item.type==="word")display(analyze(item,item.start,item));
    else display({source:item,word:"",scroll:0});
  }
  function select(target,inspect=false) {
    if(!target?.isConnected || !window.getSelection()?.isCollapsed)return;
    const open=(source,index,push)=>{
      const next=analyze(source,index);
      if(!inspect)return display(next,push);
      if(next)PrivateStore.studyAvailable({text:next.word,voice:root?voice:preferredVoice(),ipa:next.ipa});
    };
    const start=+target.dataset.start,ex=target.closest(".s-example"),inside=target.closest("#study-card");
    const part=target.closest("[data-passage]");
    if(part){
      if(!!inside!==!!root || part.closest("[inert]"))return;
      if(inside && part.hasAttribute("data-source-index")){
        const f=top(),idx=ranges(part.textContent).findIndex(m=>m.index===start);
        const m=ranges(f.source.sentence)[Number(part.dataset.sourceIndex)+idx];
        if(idx<0 || !m || lower(m[0])!==lower(target.textContent))return;
        if(f.word && m.index===f.start)return !inspect && readWord();
        return open(f.source,m.index,true);
      }
      return open(fromPassage(part),start,!!inside);
    }
    const f=top(),rows=inside?(ex?.classList.contains("l-phrase")?f?.phrases:f?.examples):origin?.row?.examples;
    const selected=inside?f.source:origin?.source;
    if(!selected || (!!inside!==!!root))return;
    const src=ex?exSource(selected.id,rows[+ex.dataset.example]):selected;
    if(!ex && f?.word && f.start===start)return !inspect && readWord();
    open(src,start,!!inside && (!!ex||!f.word));
  }
  function touchUnit(f,b) {
    const idx=+b.dataset.unit;
    f.selected=idx;
    const list=f.bySound?f.sound.groups:f.sound.syllables;
    const unit=list[idx];
    for(const cell of get("s-content").querySelectorAll(".s-unit")){
      const i=+cell.firstElementChild.dataset.unit;
      cell.classList.toggle("active",i===idx);
      for(const part of cell.querySelectorAll("button"))part.setAttribute("aria-pressed",String(i===idx));
    }
    if(!f.bySound && list.length===1)return readWord();
    if(!unit.ipa){silence();status("这里不发音");return;}
    if(b.dataset.part==null && unit.sounds?.length>1)return audition({frame:f,sequence:unit.sounds,button:b,voice});
    const part=unit.sounds?.[Number(b.dataset.part||0)]||unit;
    audition({frame:f,unit:part,button:b,voice});
  }
  function action(b) {
    const act=b.dataset.study, f=top(),ex=b.closest(".s-example");
    if(act==="analyze-text" && !root)return sentenceCard(fromPassage(b.previousElementSibling));
    if(act==="analyze-today" && !root && origin)return sentenceCard(origin.source);
    if(act==="search" && !root)return openText(get("search").value.trim());
    if(act==="retry"){
      const job=repeat;
      if(job){
        Phones.retry().then(()=>{if(root && top()===f && f?.word && !f.sound.ipa){
          const refreshed=analyze(f.source,f.start);
          if(refreshed?.sound.ipa)display(refreshed);
        }}).catch(()=>{});
        audition(job,systemRetry);
      }
      return;
    }
    if(ex){
      const i=+ex.dataset.example, id=f?f.source.id:origin.row.id,deepRow=ex.classList.contains("l-phrase");
      const e=(f?(deepRow?f.phrases:f.examples):origin.row.examples)[i];
      if(act==="star")return changeStar(exampleRecord(id,e),b);
      if(act==="hear-example")return audition({source:exSource(id,e),voice:f?voice:preferredVoice(),button:b});
      if(act==="ex-zh"){
        const show=b.getAttribute("aria-expanded")!=="true";
        const key=(deepRow?"d":f?.group)+":"+i;
        if(f)show?f.shown.add(key):f.shown.delete(key);
        ex.outerHTML=example(e,i,id,show,deepRow);return;
      }
    }
    if(!f)return;
    switch(act) {
      case "close":return close();
      case "source":return audition({source:f.source,voice,button:b});
      case "star":return changeStar(record(f),b);
      case "parent":
        silence();resetJob(f);frames.pop();voice=top().voice||voice;draw();get("s-line").scrollTop=top().lineScroll||0;return;
      case "word":return readWord();
      case "unit":return touchUnit(f,b);
      case "show":f.reveal=!f.reveal;redraw();return;
      case "practice":case "examples":case "depth":case "sentence":return expand(f,act);
      case "split":return sentenceCard(f.source,true,f.start);
      case "original":{
        const p=f.source.parent;
        if(p){
          const prior=analyze({id:f.source.id,scope:p.scope||"sentence",sentence:p.sentence,translation:"",media:{}},p.start);
          if(!prior)return;
          if(p.choice){
            const local=localChoices(prior);
            if(local.length)prior.choices=[...new Set([p.choice,...local])];
            chooseSense(prior,p.choice);
          }
          prior.insight={pattern:p.pattern,usage:p.usage,meaning:p.meaning,provider:p.provider};
          return display(prior,true);
        }
        return;
      }
      case "syllables":case "phones":silence();f.bySound=act==="phones";f.selected=-1;redraw();return;
      case "refresh":silence();setPage(f,f.group+1);adjust(f,true);return;
    }
  }
  let press,drag;
  document.addEventListener("pointerdown",e=>{
    press={x:e.clientX,y:e.clientY,at:performance.now(),target:e.target.closest(".s-token"),bad:!e.isPrimary};
    // Inspect only this pressed token's local audio index. No sound, cache
    // download, lookup UI, word selection or model request until a real click.
    if(press.target && !press.bad && PrivateStore.hasStudyCache)select(press.target,true);
    if(!root||!e.isPrimary||!e.target.closest(".s-grip,.s-bar")||e.target.closest("button,select,label"))return;
    drag={y:e.clientY,id:e.pointerId,at:performance.now()};
    e.target.setPointerCapture(e.pointerId);
  },true);
  document.addEventListener("pointermove",e=>{
    if(press && Math.hypot(e.clientX-press.x,e.clientY-press.y)>8)press.bad=true;
    if(drag && root && drag.id===e.pointerId){
      drag.dy=Math.max(0,e.clientY-drag.y);
      get("s-sheet").style.transform="translateY("+drag.dy+"px)";
    }
  },true);
  function finish(e) {
    if(e.type==="pointercancel"&&press)press.bad=true;
    if(!drag||drag.id!==e.pointerId)return;
    const {dy,at}=drag;drag=null;
    if(!root)return;
    if(e.type!=="pointercancel" && (dy>85 || dy>32 && dy/(performance.now()-at)>.5))close();
    else get("s-sheet").style.transform="";
  }
  document.addEventListener("pointercancel",finish,true);
  document.addEventListener("pointerup",finish,true);
  document.addEventListener("keydown",e=>{
    if(e.target.matches(".s-token") && ["Enter"," "].includes(e.key)){e.preventDefault();select(e.target);}
  });
  document.addEventListener("click",e=>{
    const token=e.target.closest(".s-token"),b=e.target.closest("[data-study]");
    const lesson=e.target.closest("#study-card [data-learn]");
    if(lesson){if(!lesson.disabled)lessonAction(lesson,top());return;}
    if(token){
      if(e.detail && press && (press.bad||press.target!==token||performance.now()-press.at>625))return;
      select(token);
    } else if(b)action(b);
  });
  document.addEventListener("change",e=>{
    if(e.target.id!=="s-voice" || !top())return;
    voice=e.target.value;
    if(repeat?.source)return audition({...repeat,voice});
    readWord();
  });
  function background(){
    silence();
    if(top()?.busy){
      const f=top();resetJob(f);f.error="已暂停显示。点重试会先查本机缓存。";redraw();
    }
  }
  document.addEventListener("visibilitychange",()=>{if(document.hidden)background();});
  window.addEventListener("pagehide",background);
  window.Reader={words,example,icon,close,silence,openSaved,saved,references,passage,openText,
    preparePlayback,todayAudio,
    get canReadLocally(){return !!localVoice() && !!window.SpeechSynthesisUtterance;},
    set(row,scope,pause,after){origin=row?{row,source:sourceOf(row,scope)}:null;suspend=pause;notifyClose=after;},
    get active(){return !!root;}};
})();
