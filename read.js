(() => {
"use strict";
const $=id=>document.getElementById(id);
const actions={
  search:"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
  close:"M6 6l12 12M6 18 18 6", go:"M4 12h16m-7-7 7 7-7 7",add:"M12 4v16M4 12h16",
  globe:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2a16 16 0 0 1 0 20 16 16 0 0 1 0-20Z",
  help:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4.4 2.7Q12 12.4 12 14m0 3v.1",
  book:"M6 3h12q1 0 1 1v17l-7-5-7 5V4q0-1 1-1Z",tune:"M3 7h4m6 0h8m-18 10h8m6 0h4M13 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm4 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  fire:"M12 2c1 5 8 8 8 13a8 8 0 0 1-16 0c0-3 1-5 3-7 0 3 2 4 2 4 3-3 4-6 3-10Zm-1 13c-4 5 0 7 1 7s5-4-1-7Z"
};
const icons={
  youtube:'<rect fill="#ff0033" x="1" y="8" width="38" height="25" rx="7"/><path fill="white" d="M17 14v13l11-6.5Z"/>',
  shorts:'<path fill="#f03" d="M8 9 23 1A7.5 7.5 0 0 1 30 14l-3 2a8 8 0 0 1 5 15l-15 8A7.6 7.6 0 0 1 9 26l4-2A8 8 0 0 1 8 9Z"/><path fill="white" d="M17 14v12l10-6Z"/>',
  x:'<path fill="white" d="M3 4h10l9 12 11-12h4L24 19l14 17H27L17 23 6 36H2l13-15Zm5 2.5 20.3 27H33l-21-27z" fill-rule="evenodd"/>',
  reddit:'<circle fill="#ff541e" cx="20" cy="20" r="20"/><g fill="white"><circle cx="8" cy="21" r="3.5"/><circle cx="32" cy="21" r="3.5"/><ellipse cx="20" cy="24" rx="13" ry="9"/><circle cx="29" cy="10" r="2.6"/></g><path stroke="white" stroke-width="2" fill="none" d="m20 16 2-8 7 2"/><g fill="#ff541e"><circle cx="15" cy="23" r="2.2"/><circle cx="25" cy="23" r="2.2"/></g><path stroke="#ff541e" stroke-width="1.4" stroke-linecap="round" fill="none" d="M15.8 27.7q4.2 3.5 8.4 0"/>',
  wiki:'<text fill="#1d2026" x="20" y="33" font-family="Georgia,serif" text-anchor="middle" font-size="37" font-weight="400">W</text>',
  git:'<circle fill="#1a1826" cx="20" cy="20" r="19.5"/><path fill="#fff" d="M13 19c0-4-1-6 0-10l6 3h4l6-3q1 3 0 7c5 7 1 12-5 12 1 2 1 8 1 11H15v-6q-5 1-7-4c-1-2-4-2-2-3q2-1 4 2 1 3 6 2l1-2c-6 0-10-6-6-11Z"/>',
  hn:'<path stroke="white" stroke-width="3.4" fill="none" d="M8 5 20 22 32 5M20 21v14"/>'
};
const glyph=(name,size=21)=>{
  const s=document.createElementNS("http://www.w3.org/2000/svg","svg");
  s.setAttribute("aria-hidden","true");s.setAttribute("width",size);s.setAttribute("height",size);
  if(Object.hasOwn(icons,name)){ s.setAttribute("viewBox","0 0 40 40");s.innerHTML=icons[name]; }
  else{s.setAttribute("viewBox","0 0 24 24");
    const path=document.createElementNS(s.namespaceURI,"path"); path.setAttribute("d",actions[name]);
    for(const [k,v] of Object.entries({fill:"none",stroke:"currentColor","stroke-width":1.85,"stroke-linecap":"round","stroke-linejoin":"round"}))path.setAttribute(k,v);
    s.append(path);
  }return s;
};
document.querySelectorAll("[data-icon]").forEach(n=>n.append(glyph(n.dataset.icon)));
const fixed=[
 ["YouTube","https://m.youtube.com/","youtube"],["Shorts","https://m.youtube.com/shorts/","shorts"],
 ["X","https://x.com/","x"],["Reddit","https://www.reddit.com/","reddit"],
 ["Wikipedia","https://en.wikipedia.org/","wiki"],["GitHub","https://github.com/","git"],["Hacker News","https://news.ycombinator.com/","hn"]
];
const supported=["YouTube","X","Reddit","Wikipedia","GitHub","Hacker News"];
const create=(tag,label,cls)=>{const n=document.createElement(tag);if(label)n.textContent=label;if(cls)n.className=cls;return n;};
const button=(label,cls,fn)=>{const b=create("button",label,cls);b.onclick=fn;return b;};
let timer,editing=false,mode="dual",state=null;
function toast(text){clearTimeout(timer);$("toast").textContent=text;timer=setTimeout(()=>$("toast").textContent="",2900);}
function load(k){try{const arr=JSON.parse(localStorage.getItem("hh.read."+k));return Array.isArray(arr)?arr:[];}catch{return [];}}
function put(k,data){try{localStorage.setItem("hh.read."+k,JSON.stringify(data));}catch{toast("当前浏览模式无法保存");}}
const show=(id,title)=>{
  $("sheetTitle").textContent=title;
  for(const name of ["guide","addForm","copyForm","options"])$(name).hidden=name!==id;
  if(!$("sheet").open)$("sheet").showModal();
};
const close=()=>$("sheet").close();
$("close").onclick=close;
$("sheet").addEventListener("close",()=>{$("manual").value="";});
$("help").onclick=() => show("guide","在 Safari 开始阅读");
// A tab that was already open during installation may have no content script.
// Give Userscripts a new document once on return. Never repeat on an ordinary tab switch.
let installing=false,away=false,connection="waiting",checks=[];
const stopChecks=()=>{for(const id of checks)clearTimeout(id);checks=[];};
const isStandalone=()=>navigator.standalone||matchMedia("(display-mode: standalone)").matches;
function reconnect(){
  close();
  if(state){tab("prefs");return;}
  stopChecks();
  const url=new URL("./read.html",location.href);
  url.searchParams.set("connect",String(Date.now()));
  url.hash="prefs";
  location.replace(url.href);
}
$("refresh").onclick=reconnect;
$("guide").querySelector("a[href$='.user.js']").addEventListener("click",()=>{
  installing=!state;away=false;
});
// The previous HTML can still be in Safari's HTTP cache for one navigation.
if(!$("linkTitle")){
  const title=create("h2"),hint=create("p"),retry=button("重新连接","primary wide",reconnect);
  title.id="linkTitle";hint.id="linkHint";retry.id="reconnect";
  const guide=$("setup");guide.className="minor";guide.textContent="第一次使用？查看安装步骤";
  $("prefsIntro").replaceChildren(title,hint,retry,guide);
}
$("reconnect").onclick=reconnect;
function urlFor(input,search=false){
  const q=input.trim();
  if(!q||q.length>2048||/[\u0000-\u001f\\]/.test(q))return;
  if(!/^[a-z][\w+.-]*:/i.test(q)&&!/^([^\s./]+\.)+[^\s./]+(\/.*)?$/.test(q)){
    if(search)return "https://www.google.com/search?q="+encodeURIComponent(q);
    return;
  }
  try{const u=new URL(/^[a-z][\w+.-]*:/i.test(q)?q:"https://"+q);
    if(u.protocol!=="https:"||u.username||u.password||!u.hostname.includes("."))return;
    if(u.hostname==="youtu.be"){const id=u.pathname.slice(1);if(!/^[\w-]{6,18}$/.test(id))return;
      u.hostname="m.youtube.com";u.pathname="/watch";u.searchParams.set("v",id);}
    if(["youtube.com","www.youtube.com"].includes(u.hostname))u.hostname="m.youtube.com";
    return u.href;
  }catch{return;}
}
function openSite(address){
  const u=urlFor(address);if(!u){toast("请输入有效的 HTTPS 网址");return;}
  const key=new URL(u).origin;
  put("recent",[key,...load("recent").filter(n=>n!==key)].slice(0,6));
  recent();
  // Direct top-level browser navigation. Do not use a native URL scheme or embed a login screen.
  location.assign(u);
}
function customize(row){
  const [title,link]=row;
  const opts=$("options");opts.replaceChildren();
  show("options",title);
  opts.append(button("在当前页打开","wide primary",()=>{close();openSite(link);}),
    button("复制网址","wide soft",async()=>{try{await navigator.clipboard.writeText(link);close();toast("已复制网址");}catch{show("copyForm","复制网址");$("copyForm").querySelector("p").textContent="长按选中网址并复制。";$("manual").value=link;$("manual").select();}}),
    button("从首页移除","wide danger",()=>{put("sites",sites().filter(s=>s[1]!==link));close();tiles();}));
}
function sites(){
  const list=load("sites");if(!list.length)return fixed;
  return list.filter(s=>Array.isArray(s)&&typeof s[0]==="string"&&typeof s[1]==="string"&&urlFor(s[1])).slice(0,24);
}
function tiles(){
  const box=$("sites");box.replaceChildren();box.classList.toggle("editing",editing);$("edit").textContent=editing?"完成":"编辑";
  for(const row of sites()){
    const [title,link]=row,kind=fixed.find(r=>r[1]===link)?.[2]||"custom";
    let held=false,hold;
    const b=button("","tile",()=>{if(held){held=false;return;}if(editing)customize(row);else openSite(link);});
    const badge=create("span","","badge "+kind);
    if(kind==="custom")badge.textContent=Array.from(title)[0];else badge.append(glyph(kind,40));
    b.append(badge,create("span",title));box.append(b);
    b.onpointerdown=e=>{if(e.button===0){held=false;hold=setTimeout(()=>{held=true;customize(row);},600);}};
    b.onpointerup=b.onpointercancel=b.onpointerleave=()=>clearTimeout(hold);
    b.oncontextmenu=e=>{e.preventDefault();};
  }
  const add=button("","tile",()=>{show("addForm","添加常用网站");$("addName").value=$("addUrl").value="";$("addName").focus();});
  const badge=create("span","","badge add");badge.append(glyph("add",28));add.append(badge,create("span","添加"));box.append(add);
  if(editing)box.append(button("恢复默认","minor",()=>{put("sites",fixed);editing=false;tiles();}));
}
$("edit").onclick=()=>{editing=!editing;tiles();};
$("addOk").onclick=()=>{
  const address=urlFor($("addUrl").value);if(!address){$("addUrl").setCustomValidity("请输入有效的 HTTPS 网址");$("addUrl").reportValidity();return;}
  const title=$("addName").value.trim()||new URL(address).hostname;
  const list=sites().filter(i=>i[1]!==address);if(list.length>=24){$("addUrl").setCustomValidity("最多添加 24 个网站");$("addUrl").reportValidity();return;}
  put("sites",[...list,[title,address]]);editing=false;tiles();close();
};
$("addUrl").oninput=e=>e.target.setCustomValidity("");
$("go").onsubmit=e=>{e.preventDefault();const u=urlFor($("address").value,true);if(u)openSite(u);else toast("请输入关键词或 HTTPS 网址");};
function recent(){
  const list=load("recent").filter(u=>typeof u==="string"&&urlFor(u));
  $("recentBox").hidden=!list.length;$("recent").replaceChildren();
  for(const link of list){
    const b=button(new URL(link).hostname,"listRow",()=>openSite(link));b.append(glyph("go",17));$("recent").append(b);
  }
}
$("clear").onclick=()=>{put("recent",[]);recent();};
function selectMode(value){
  mode=value;document.querySelectorAll("[data-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.mode===value)));
}
function loadForm(){
  $("prefsIntro").hidden=!!state;$("formBox").hidden=!state;
  if(!state)return;
  $("account").textContent=state.active?"已设置独立阅读密钥。移除后会停止新的翻译请求。":"不填密钥也可以听读和摘录。先勾选下方网站，保存后进入评论区即可。";
  $("authBox").hidden=state.active;$("remove").hidden=!state.active;
  $("model").value=state.model;$("voice").value=state.voice;selectMode(state.mode);
  $("grants").replaceChildren();
  for(const name of supported){
    const label=create("label",name);const check=create("input");check.type="checkbox";check.value=name;check.checked=state.allow.includes(name);
    label.append(check);$("grants").append(label);
  }
  $("apply").textContent=state.active?"保存并应用":"保存设置";
}
$("modes").onclick=e=>{if(e.target.dataset.mode)selectMode(e.target.dataset.mode);};
$("secret").oninput=()=>{$("apply").textContent=$("secret").value.trim()?"授权使用 DeepSeek 并保存":"保存设置";};
function send(action,params={}){
  document.dispatchEvent(new CustomEvent("hh-read-v1",{detail:JSON.stringify({action,...params})}));
}
function checkConnection(){
  if(state||isStandalone())return;
  stopChecks();
  // In a newly opened Safari tab, the script's first reply can precede this
  // listener while WebKit still reports the document hidden. Ask once now;
  // postpone retries until visible. No translation request is involved.
  if(document.hidden){send("hello");return;}
  if(connection!=="storage")connection="waiting";
  paint();
  // These messages read local settings only. Never resend Save or any API request.
  for(const delay of [900,2800,5400])checks.push(setTimeout(()=>{
    if(!state&&!document.hidden)send("hello");
  },delay));
  checks.push(setTimeout(()=>{
    if(state||connection==="storage")return;
    if(!document.hidden&&(location.search==="?connect=1"||new URLSearchParams(location.search).has("entry"))){reconnect();return;}
    connection="silent";paint();
  },8000));
  send("hello");
}
function restore(){
  if(document.hidden)return;
  if(!state&&installing&&away){installing=false;reconnect();return;}
  if(!state)checkConnection();
}
$("apply").onclick=()=>{
  const code=$("secret").value.trim();
  if(code&&!/^sk-[a-z0-9_-]{20,128}$/i.test(code)){toast("请核对 DeepSeek 专用密钥");return;}
  const allow=[...$("grants").querySelectorAll(":checked")].map(n=>n.value);
  if((code||state?.active)&&allow.length&& !confirm("允许在 "+allow.join("、")+" 使用 DeepSeek？"+(mode==="dual"?"进入所选网站后，自动发送可见的英文内容和相关标题。":"只在你点按翻译或查词时发送相关文本。")+"按 API 用量计费。"))return;
  send("settings",{mode,model:$("model").value,voice:$("voice").value,allow});$("secret").value="";
};
$("remove").onclick=()=>{if(confirm("移除脚本保存的阅读密钥？火火英语库的原密钥不受影响。"))send("remove");};
function paint(){
  const active=!!state?.active,ready=!!state?.allow?.length;
  const standalone=isStandalone();
  const [status,title,hint]=standalone?["用 Safari 打开","请在 Safari 打开阅读设置","主屏幕图标里无法连接扩展。点「网页」复制入口，在 Safari 里粘贴打开。"]:
    connection==="storage"?["读取失败","已连上脚本，读取设置或摘录失败","请点「重新连接」。如果仍然失败，请保留脚本和网站数据，记录这条提示。"]:
    connection==="silent"?["未连接","新版已打开，脚本还没回应","点 Safari 地址栏左边的页面菜单，选 Userscripts。若提示需要权限，允许访问此网站，再点蓝色 ✓ 和下方「重新连接」。已安装的脚本无需重装。"]:
    ["正在连接","正在连接火火脚本","请稍等几秒，连上后会自动显示阅读方式。"];
  $("stateName").textContent=!state?status:!ready?"选择网站":active?"已配置 AI":"听读已连接";
  $("linkTitle").textContent=title;$("linkHint").textContent=hint;
  $("reconnect").hidden=standalone||connection==="waiting";
  $("setup").hidden=standalone||connection==="storage";
  $("dot").classList.toggle("on",ready);$("notice").hidden=ready;
  $("noticeTitle").textContent=state?"选择要阅读的网站":title;
  $("noticeBody").textContent=state?"开启评论点读、收藏和 AI 翻译。":connection==="waiting"?"已安装请稍候，首次使用请看安装指引。":hint;
  $("noticeBtn").textContent=state?"去设置":connection==="waiting"?"安装指引":"去连接";
  if(standalone){
    $("notice").hidden=false;$("noticeTitle").textContent="在 Safari 中阅读";
    $("noticeBody").textContent="复制入口网址，在 Safari 打开才能启用网页脚本。";
    $("noticeBtn").textContent="复制入口";
    $("noticeBtn").onclick=async()=>{try{await navigator.clipboard.writeText(new URL("./read.html",location.href).href);toast("网址已复制");}catch{$("noticeBody").textContent=new URL("./read.html",location.href).href;}};
  }else $("noticeBtn").onclick=()=>state||connection!=="waiting"?tab("prefs"):$("help").click();
}
function selection(){
  const items=[];
  let size=100;
  for(const item of state?.items||[]){
    size+=JSON.stringify(item).length+1;
    if(size>980000 || items.length>=500)break;
    items.push(item);
  }
  if(items.length!==state.items.length&&!confirm("本次先导入最新的 "+items.length+" 条。确认入库后，请从阅读摘录移除这些条目再导入下一批。"))return "";
  return JSON.stringify({kind:"huohuo-reading-v1",items});
}
function drawClips(){
  const list=$("clips");list.replaceChildren();const rows=state?.items||[];$("saveActions").hidden=!rows.length;
  if(!rows.length){const box=create("article");
    box.append(create("b",state?"暂时没有摘录":"在 Safari 连接火火脚本"),create("p",state?"点评论或单词卡上的星标，就会出现在这里。":"启用脚本后，可把评论中的单词、短语和原句送到「我的收集」。"));
    if(!state)box.append(button("查看连接状态","minor",()=>tab("prefs")));
    list.append(box);return;
  }
  for(const item of rows){
    const card=create("article");
    card.append(create("small",item.site+" · "+new Date(item.at).toLocaleDateString("zh-CN")));
    if(item.word)card.append(create("b",item.word+(item.meaning?" · "+item.meaning:"")));
    card.append(create("div",item.text));
    if(item.zh)card.append(create("p",item.zh));
    card.append(button("移除摘录","minor",()=>{if(confirm("只移除这条阅读摘录？已导入英语库的内容会保留。"))send("delete",{id:item.id});}));
    list.append(card);
  }
}
$("import").onclick=()=>{
  const text=selection();if(!text)return;
  try{sessionStorage.setItem("huohuo-reading-import",text);location.assign("./index.html#read-import");}
  catch{toast("请改用复制导入");}
};
$("copy").onclick=async()=>{
  const text=selection();if(!text)return;try{await navigator.clipboard.writeText(text);toast("已复制，到原图标的「我的收集」粘贴");}
  catch{show("copyForm","复制摘录");$("copyForm").querySelector("p").textContent="复制下方全部摘录，到原图标的「我的收集 → 导入摘录」粘贴。";$("manual").value=text;$("manual").select();}
};
function tab(name,writing=true){
  const which=["saved","prefs"].includes(name)?name:"web";
  for(const id of ["web","saved","prefs"])$(id).hidden=which!==id;
  document.querySelectorAll("[data-tab]").forEach(b=>{if(b.dataset.tab===which)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");});
  if(writing&&location.hash.slice(1)!==which)history.replaceState(null,"","#"+which);
  if(which==="saved")drawClips();if(which==="prefs")loadForm();else $("secret").value="";
  scrollTo(0,0);
}
$("state").onclick=()=>tab("prefs");
$("setup").onclick=()=>$("help").click();
document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>tab(b.dataset.tab));
window.onhashchange=()=>tab(location.hash.slice(1),false);
document.addEventListener("hh-result-v1",e=>{
  try{
    const data=JSON.parse(e.detail);
    if(data.error){
      if(state){toast(data.error);return;}
      stopChecks();connection="storage";paint();return;
    }
    if(!Array.isArray(data.value?.allow)||!Array.isArray(data.value?.items))return;
    stopChecks();installing=false;
    const first=!state;
    state=data.value;paint();drawClips();
    if(first&&$("sheet").open&&!$("guide").hidden)close();
    if(first||data.message)loadForm();
    if(data.message)toast(data.message);if(data.updated)tab("web");
  }catch{toast("请更新火火脚本后重试");}
});
tiles();recent();paint();tab(location.hash.slice(1),false);
checkConnection();
window.addEventListener("pageshow",e=>{
  if(e.persisted)restore();
  if(state)send("hello");
  recent();
});
document.addEventListener("visibilitychange",()=>{
  if(document.hidden){stopChecks();if(installing)away=true;}
  else restore();
});
window.addEventListener("pagehide",()=>{stopChecks();if(installing)away=true;$("secret").value="";});
})();
