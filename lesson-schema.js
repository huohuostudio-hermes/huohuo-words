/* Shared by the card and the model adapter. No network, storage or credentials.
   All ranges refer to the actual UTF-16 string, never to a case-folded copy. */
(() => {
  "use strict";
  const version=1;
  const normal=s=>s.normalize("NFC").toLowerCase().replace(/[’‘ʼ＇]/g,"'").replace(/[‑‐]/g,"-");
  const ranges=text=>Array.from(text.matchAll(/[\p{Script=Latin}0-9][\p{Script=Latin}\p{M}0-9]*(?:['’‘ʼ＇‑‐-][\p{Script=Latin}0-9][\p{Script=Latin}\p{M}0-9]*)*/gu))
    .filter(m=>/\p{Script=Latin}/u.test(m[0]));
  const key=text=>ranges(text).map(m=>normal(m[0])).join(" ");
  const check=ok=>{if(!ok)throw Error("format");};
  const exact=(x,names)=>x && typeof x==="object" && !Array.isArray(x) &&
    Object.keys(x).length===names.length && names.every(k=>Object.hasOwn(x,k));
  const plain=(s,n)=>typeof s==="string" && s.length>0 && s.length<=n && !!s.trim() &&
    !/\bsk-[a-z0-9_-]{16,}/i.test(s) &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(s);
  const safe=(s,n)=>plain(s,n) && !/[<>\r\n\t`]|(?:https?:|www\.|javascript:|data:|\]\()/iu.test(s);
  const zh=(s,n=130)=>safe(s,n) && /\p{Script=Han}/u.test(s);
  const en=(s,n=180)=>safe(s,n) && /[a-z]/i.test(s) && !/[^\p{Script=Latin}\p{M}\p{N}\p{P}\p{Zs}+$=~]/u.test(s);
  const focus=q=>q.text.slice(q.start,q.end);
  const isolated=q=>q.task!=="sentence" && ranges(q.text).length===1;
  const tasks=["context","depth","senses","sentence"];
  // Isolated terms use the existing choice UI. A stable choice also fixes
  // the pronunciation and lets cached/model examples be checked on replay.
  const senses=new Map(Object.entries({
    bass:[["名词 · 低音、低频声部","beɪs","bass.low"],["名词 · 贝斯乐器","beɪs","bass.instrument"],
      ["名词 · 鲈鱼","bæs","bass.fish"],["名词 · 男低音","beɪs","bass.voice"]],
    read:[["动词 · 现在时或原形，阅读","riːd","read.present"],["动词 · 过去式，读了","rɛd","read.past"],
      ["动词 · 过去分词，读过","rɛd","read.past"]],
    lead:[["形容词 · 主要的、领衔的","liːd","lead.main"],["动词 · 带领","liːd","lead.guide"],["名词 · 铅","lɛd","lead.metal"]],
    live:[["动词 · 生活、居住","lɪv","live.home"],["形容词或副词 · 现场的、实况的","laɪv","live.show"]],
    record:[["动词 · 录制、记录","rɪˈkɔrd","record.verb"],["名词 · 唱片","ˈrɛkərd","record.music"],["名词 · 记录、纪录","ˈrɛkərd","record.noun"]],
    minute:[["名词 · 分钟","ˈmɪnət","minute.time"],["形容词 · 极微小的","maɪˈnuːt","minute.tiny"]],
    content:[["名词 · 内容","ˈkɑntɛnt","content.media"],["形容词 · 满意的","kənˈtɛnt","content.happy"]],
    wind:[["名词 · 风","wɪnd","wind.air"],["动词 · 缠绕、上弦","waɪnd","wind.turn"]],
    close:[["形容词或副词 · 接近的、靠近","kloʊs","close.near"],["动词 · 关闭","kloʊz","close.shut"]],
    use:[["动词 · 使用","juːz","use.verb"],["名词 · 用途、使用","juːs","use.noun"]],
    before:[["介词 · 在……之前，后接名词"],["连词 · 在……之前，后接从句"],["副词 · 以前"]]
  }));
  const choices=word=>senses.get(normal(word))?.map(row=>[...row])||[];

  // Restrict a comment to the selected sentence. Never add other records, translations
  // or punctuation that would make a visible fragment look like a complete quote.
  function excerpt(text,start,end,limit=320) {
    check(typeof text==="string" && Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
      start>=0 && start<end && end<=text.length && end-start<=96);
    let lo=0,hi=text.length;
    for(const m of text.matchAll(/[。！？!?…]+[”’"')\]]*|\.+[”’"')\]]*(?=\s|$)|[\r\n]+/gu)){
      const after=m.index+m[0].length;
      if(after<=start)lo=after;
      else if(m.index>=end){hi=after;break;}
    }
    if(hi-lo>limit){
      const left=Math.min(hi-limit,Math.max(lo,start-Math.floor((limit-(end-start))/2)));
      const right=left+limit;
      const space=text.slice(left,start).search(/\s/u);
      if(left>lo)lo=space<0?start:left+space;
      if(right<hi){
        const last=/\s\S*$/u.exec(text.slice(end,right));
        hi=last?end+last.index:end;
      }
    }
    // Side-by-side translations are not English context. Exclude the Chinese
    // run, preserving the original index even when the English follows it.
    const base=lo;
    for(const ch of text.slice(lo,hi).matchAll(/\p{Script=Han}+/gu)){
      const index=ch.index+base;
      if(index<start)lo=index+ch[0].length;
      else if(index>=end){hi=index;break;}
    }
    const raw=text.slice(lo,hi),value=raw.trim();
    const offset=lo+raw.length-raw.trimStart().length;
    return {text:value,start:start-offset,end:end-offset};
  }
  function request(q){
    check(exact(q,["v","task","text","start","end","choice","theme","round"]) &&
      q.v===version && tasks.includes(q.task) && plain(q.text,q.task==="sentence"?520:320) &&
      Number.isSafeInteger(q.start) && Number.isSafeInteger(q.end) &&
      (q.choice==="" || zh(q.choice,42)) && Number.isSafeInteger(q.round) && q.round>=0 && q.round<=1000000 &&
      (q.task==="context"?["studio","daily"].includes(q.theme):q.theme==="" && q.round===0));
    const spans=ranges(q.text);
    if(q.task==="sentence"){
      check(q.start===0 && q.end===q.text.length && !q.choice && spans.length>=2);
    } else {
      check(spans.some(m=>m.index===q.start && m.index+m[0].length===q.end) && q.end-q.start<=96);
      if(q.task==="senses")check(spans.length===1 && !q.choice);
      else check(spans.length===1?!!q.choice:!q.choice);
    }
    return q;
  }
  function make(task,text,start,end,{choice="",theme="studio",round=0}={}){
    const part=excerpt(text,start,end,task==="sentence"?520:320);
    if(task==="sentence"){part.start=0;part.end=part.text.length;}
    else if(ranges(part.text).length===1){
      part.text=focus(part);part.start=0;part.end=part.text.length;
    }
    return request({v:version,task,...part,choice,theme:task==="context"?theme:"",round});
  }
  function beforeType(text,idx){
    const list=ranges(text),i=list.findIndex(m=>m.index===idx);
    if(i<0)return "";
    const tail=text.slice(idx+list[i][0].length);
    if(/^\s*(?:[.!?,;:]|$)/u.test(tail))return "adverb";
    const words=ranges(tail.split(/[,.:;!?，。；！？—]/u,1)[0]).slice(0,7).map(m=>normal(m[0]));
    if(words.length>1 && /^(i|we|you|he|she|it|they)(?:'\w+)?$/.test(words[0]))return "clause";
    if(words.some((w,j)=>j>0 && /^(?:am|are|is|was|were|has|have|had|begins?|starts?|ends?|arrives?|leaves?|comes?|opens?|closes?|returns?|finishes|runs?|plays?|breaks?|rings?|expires?|goes|gets?|can|will|could|would|did|left|rang|fell|went|came|began|got|ended|started|arrived|opened|closed|finished|stopped|broke|ran|won|turned|failed)$/.test(w)))return "clause";
    if(/ing$/.test(words[0]) && !/^(morning|evening|meeting|spring|recording)$/.test(words[0]))return "ing";
    if(words.length===1 || /^(?:the|an?|this|my|our|your|their|her|his|each|next|every|any)$/.test(words[0]))return "noun";
    return "";
  }
  function semantic(text,start,end,facts){
    const word=normal(text.slice(start,end));
    if(word==="before")return beforeType(text,start);
    const s=(facts||globalThis.WordContext?.analyze(text,start,end))?.sense||"";
    if(word==="bass" && s)return s==="bass.fish"?"fish":"music";
    if(word==="read" && s)return s.endsWith(".past")?"past":"present";
    if(senses.has(word) || /^(?:turn(?:s|ed|ing)?|up|down|cut(?:s|ting)?|through)$/.test(word))return s;
    return "";
  }
  function compatible(q,row){
    const target=normal(focus(q)),origin=!isolated(q) && globalThis.WordContext?.analyze(q.text,q.start,q.end);
    const s=isolated(q)?"":semantic(q.text,q.start,q.end,origin);
    const hits=ranges(row.sentence).filter(m=>normal(m[0])===target);
    if(!hits.length || hits.length>1)return false;
    const i=hits[0].index;
    const end=i+hits[0][0].length,facts=globalThis.WordContext?.analyze(row.sentence,i,end);
    const other=semantic(row.sentence,i,end,facts);
    const meaning=row.meaning;
    if(s && other && s!==other)return false;
    if(origin?.usage && origin.usage!==facts?.usage)return false;
    // "turned down" can reject an offer or lower a level. The spelling of
    // either half alone supplies no evidence for a phrasal example.
    if(/^(turn\.|cut\.through\.)/.test(s) && other!==s)return false;
    const selected=q.choice?senses.get(target)?.find(v=>v[0]===q.choice)?.[2]:
      /^(bass|read)$/.test(target) && origin?.sense;
    if(selected && facts?.sense && selected!==facts.sense)return false;
    if(target==="before"){
      const wanted=s||(/从句|连词/.test(q.choice)?"clause":/副词/.test(q.choice)?"adverb":/名词|介词/.test(q.choice)?"noun":"");
      if(wanted && other && wanted!==other)return false;
      if(wanted==="noun" && /从句|连词/.test(meaning) || wanted==="clause" && /介词/.test(meaning))return false;
    }
    if(target==="bass"){
      const wantsFish=s==="fish" || /鲈鱼|鱼类/.test(q.choice);
      const wantsMusic=s==="music" || /低音|贝斯/.test(q.choice);
      if(wantsFish && (other==="music" || !/鱼/.test(meaning) || !/鱼/.test(row.translation)))return false;
      if(wantsMusic && (other==="fish" || /鱼/.test(meaning+row.translation)))return false;
    }
    if(target==="read"){
      const wanted=s||(/过去/.test(q.choice)?"past":/现在时|原形/.test(q.choice)?"present":"");
      if(wanted && other && wanted!==other || wanted==="past" && /现在时|原形/.test(meaning) ||
        wanted==="present" && /过去式|过去分词/.test(meaning))return false;
    }
    return true;
  }
  function pairs(rows,min,max){
    check(Array.isArray(rows) && rows.length>=min && rows.length<=max);
    const seen=new Set();
    for(const row of rows){
      check(exact(row,["en","zh"]) && en(row.en,90) && zh(row.zh) && !seen.has(key(row.en)));
      seen.add(key(row.en));
    }
  }
  // Older depth results were checked for shape alone. Inspect the short
  // definition and collocations, never the contrasts or related word forms
  // (those may legitimately describe a different use). Do not rewrite storage.
  const opposite=new Map([
    ["lead.main",/^(?:金属)?铅/],["lead.guide",/^(?:金属)?铅/],
    ["lead.metal",/^(?:主音|主奏|主唱|领衔|带领)/],
    ["turn.down.reject",/^(?:调小|调低|降低|减小|调节).{0,5}(?:音量|声音|响度)/],
    ["turn.down",/^(?:拒绝|谢绝|婉拒|不接受)/],
    ["turn.up.arrive",/^(?:调大|调高|提高|增大|调节).{0,5}(?:音量|声音|响度)/],
    ["turn.up",/^(?:迟到|出现|到达|到场)/],
    ["minute.tiny",/^(?:(?:一|1)?分钟|时间单位|片刻)/],["minute.time",/^(?:(?:极其?|非常)?(?:细微|微小|细小)|极小)/],
    ["record.verb",/^(?:唱片|履历|纪录|记录、履历)/],
    ["cut.through.path",/^(?:在混音|在其他声音|切开|切穿)/]
  ]);
  function checkUse(q,r){
    const target=normal(focus(q));
    const expected=q.choice?senses.get(target)?.find(row=>row[0]===q.choice)?.[2]:
      globalThis.WordContext?.analyze(q.text,q.start,q.end)?.sense;
    if(!expected || target==="before")return;
    const gloss=r.meaning.trim().replace(/^(?:名词|动词|形容词|副词)\s*[·：:]\s*/u,"");
    check(!opposite.get(expected)?.test(gloss));
    if(q.task!=="depth" || !(senses.has(target) || /^(?:turn\.|cut\.through\.)/.test(expected)))return;
    for(const {en} of r.pairs){
      const matches=ranges(en).filter(m=>expected.startsWith("turn.")?/^turn(?:s|ed|ing)?$/i.test(m[0]):
        expected.startsWith("cut.through.")?/^cut(?:s|ting)?$/i.test(m[0]):normal(m[0])===target);
      if(matches.length!==1)continue;
      const {index:i,0:word}=matches[0];
      const actual=globalThis.WordContext?.analyze(en,i,i+word.length)?.sense;
      if(actual)check(actual===expected);
    }
  }
  function output(q,r){
    request(q);
    if(q.task==="sentence"){
      check(exact(r,["core","parts","expression"]) && zh(r.core,200) && (r.expression===""||zh(r.expression,160)) &&
        Array.isArray(r.parts) && r.parts.length>=1 && r.parts.length<=12);
      for(const p of r.parts)check(exact(p,["en","zh"]) && safe(p.en,260) && key(p.en) && zh(p.zh,180));
      check(key(r.parts.map(p=>p.en).join(" "))===key(q.text));
      return r;
    }
    const word=focus(q);
    check(r?.focus===word);
    if(q.task==="senses"){
      check(exact(r,["focus","senses"]) && Array.isArray(r.senses) && r.senses.length>=1 && r.senses.length<=5 &&
        new Set(r.senses).size===r.senses.length && r.senses.every(x=>zh(x,42)));
    } else if(q.task==="depth"){
      check(exact(r,["focus","meaning","pairs","near","forms","formation","pronunciation"]) &&
        zh(r.meaning,42) && (!q.choice || q.choice===r.meaning) &&
        (r.formation==="" || zh(r.formation)) && (r.pronunciation==="" || zh(r.pronunciation)) &&
        !/[\/\[\]ˈˌ]/u.test(r.pronunciation));
      pairs(r.pairs,1,4);pairs(r.near,0,3);pairs(r.forms,0,5);
      checkUse(q,r);
    } else {
      check(exact(r,["focus","meaning","pattern","usage","examples"]) && zh(r.meaning,42) &&
        (!q.choice || q.choice===r.meaning) && zh(r.usage,180) && safe(r.pattern,110) &&
        r.pattern.includes(word) && Array.isArray(r.examples) && r.examples.length===3);
      const positions=Array.from({length:q.start+1},(_,i)=>i);
      checkUse(q,r);
      check(positions.some(i=>i+r.pattern.length>=q.end && q.text.startsWith(r.pattern,i)));
      if(normal(word)==="before"){
        const type=isolated(q)?q.choice:semantic(q.text,q.start,q.end);
        if(type==="noun" || /名词/.test(type))check(!/是连词|作连词|接(?:的是)?(?:一个)?从句/.test(r.usage));
        if(type==="clause" || /从句/.test(type))check(!/是介词|作介词|接(?:的是)?(?:一个)?名词/.test(r.usage));
      }
      if(isolated(q))check(!/(?:在|根据|结合)(?:这句|本句|原文|原句)|本句中|这句话里/.test(r.usage));
      const seen=new Set([key(q.text)]);
      for(const row of r.examples){
        check(exact(row,["sentence","translation","meaning"]) && en(row.sentence) &&
          ranges(row.sentence).length>=2 && zh(row.translation,140) && row.meaning===r.meaning &&
          compatible(q,row) && !seen.has(key(row.sentence)));
        seen.add(key(row.sentence));
      }
    }
    return r;
  }
  globalThis.LessonSchema=Object.freeze({version,normal,ranges,key,make,request,output,focus,isolated,excerpt,semantic,choices,exact});
})();
