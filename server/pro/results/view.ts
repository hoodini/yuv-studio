// PRO results over MCP: the picture an agent's answer comes with. Chat apps that support MCP Apps (Claude, ChatGPT,
// VS Code...) show this page inside the conversation and hand it the tool's result; others show the text answer,
// which says the same and links to the dashboard. One file, no network, no libraries. Every value is written with
// textContent, because titles come from the networks. Protocol: ui/initialize, then ui/notifications/tool-result
// (SEP-1865, 2026-01-26).
export const RESULTS_VIEW = 'ui://yuv-studio/results.html';
export const resultsViewHtml = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
:root{color-scheme:dark;--bg:#14141b;--p:#1d1d26;--t:#fff;--m:#b9b9c9;--l:rgba(255,255,255,.12)}
*{box-sizing:border-box}body{margin:0;padding:18px;background:var(--bg);color:var(--t);font:400 15px/1.5 Assistant,Inter,system-ui,sans-serif}
h1{font-size:20px;margin:0 0 2px}h2{font-size:16px;margin:22px 0 8px}p{margin:0}.m{color:var(--m);font-size:13px}
.t{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:12px;margin:14px 0;padding:12px 0;border-block:1px solid var(--l)}.t b{display:block;font-size:26px;line-height:1.15}
.f{display:grid;gap:8px}.f>div{background:var(--p);border-radius:14px;padding:12px 14px}.f p{font-weight:600;white-space:pre-line}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer;text-align:start;padding:0}.chip{display:inline-block;margin:8px 0 0 6px;padding:4px 10px;border-radius:99px;background:rgba(255,255,255,.08);font-size:13px;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.chip:hover,.chip:focus-visible{background:rgba(23,188,207,.3)}
.plot{position:relative;direction:ltr}svg{display:block;width:100%}.g{stroke:var(--l)}.k{fill:var(--m);font-size:12px}.u{stroke:rgba(255,255,255,.55);stroke-dasharray:5 5}circle{stroke:var(--bg);stroke-width:2;cursor:pointer}circle:focus-visible{outline:none;stroke:#fff}
.tip{position:absolute;top:6px;pointer-events:none;background:#08080c;border:1px solid var(--l);border-radius:10px;padding:8px 10px;font-size:13px;max-width:240px}.tip b{font-size:16px}
.lg{display:flex;gap:14px;font-size:13px;margin-bottom:4px}.lg i{display:inline-block;width:10px;height:10px;border-radius:9px;margin-inline-end:6px}
table{width:100%;border-collapse:collapse;font-size:14px}td,th{padding:7px 6px;border-top:1px solid var(--l);text-align:start;vertical-align:top}th{color:var(--m);font-weight:600;font-size:13px;border:0}.w{color:#5de1ee;font-weight:700}td[dir=ltr]{text-align:start}[lang=he] td[dir=ltr]{text-align:right}td:not(:first-child){white-space:nowrap}
</style></head><body><div id="a"><p class="m">…</p></div><script>
(function(){
var NET={instagram:['#129FB1','Instagram'],youtube:['#8272FF','YouTube'],x:['#B5802A','X']},id=1,wait={},A=document.getElementById('a');
function send(m,p,q){var o={jsonrpc:'2.0',method:m,params:p||{}};if(q){o.id=id++;wait[o.id]=q===true?function(){}:q}parent.postMessage(o,'*')}
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e}
function n(v){return v==null?'–':v>=1e6?(v/1e6).toFixed(1).replace('.0','')+'M':v>=1e4?Math.round(v/1e3)+'K':v>=1e3?(v/1e3).toFixed(1).replace('.0','')+'K':String(Math.round(v))}
function pc(v){return v==null?'–':Math.round(v)+'%'}
function go(u){if(/^https:\\/\\//.test(u||'')||/^http:\\/\\/(127\\.0\\.0\\.1|localhost)[:/]/.test(u||''))send('ui/open-link',{url:u},true)}
function draw(d){
 var he=d.lang!=='en',L=function(h,e){return he?h:e},day=function(s){return new Date(s).toLocaleDateString(he?'he-IL':'en-GB',{day:'numeric',month:'numeric'})};
 document.documentElement.lang=he?'he':'en';document.documentElement.dir=he?'rtl':'ltr';A.textContent='';
 A.append(el('h1','',L('התוצאות שלך','Your results')),el('p','m',L(d.days+' הימים האחרונים, '+d.totals.posts+' פרסומים','The last '+d.days+' days, '+d.totals.posts+' posts')));
 var t=el('div','t');[[L('צפיות','Views'),n(d.totals.views)],[L('פרסום רגיל שלך','A usual post'),n(d.totals.typicalViews)],[L('נשארו אחרי 3 שניות','Stayed past 3 s'),pc(d.totals.stayed)],[L('כמה נצפה','Watched'),pc(d.totals.held)]].forEach(function(x){if(x[1]==='–')return;var c=el('div');c.append(el('span','m',x[0]),el('b','',x[1]));t.append(c)});A.append(t);
 var by={};d.items.forEach(function(i){by[i.key]=i});
 if(d.insights.length){A.append(el('h2','',L('מה עבד אצלך','What worked for you')));var f=el('div','f');d.insights.forEach(function(i){var c=el('div'),q=el('table'),z=el('tr');z.append(el('th','',''));(he?i.sides.he:i.sides.en).forEach(function(x){z.append(el('th','',x))});q.append(z);i.lines.forEach(function(y){var r=el('tr'),k1=el('td','',y.a),k2=el('td','',y.b);k1.dir=k2.dir='ltr';(y.better==='a'?k1:k2).className='w';r.append(el('td','',he?y.he:y.en),k1,k2);q.append(r)});c.append(q);if(i.trade)c.append(el('div','m',L('כל צד טוב במשהו אחר, אז זה תלוי במה שחשוב לך.','Each side is better at something else, so it depends on what you want.')));i.refs.forEach(function(r){var b=el('button','chip',n(r.views)+' · '+r.title);b.title=r.title;b.onclick=function(){go(r.url)};c.append(b)});f.append(c)});A.append(f,el('p','m',L('הלכו יחד, לא הוכחה שאחד גרם לשני.','They went together; not proof that one caused the other.')))}
 var s=d.items.filter(function(i){return i.views>0}).sort(function(a,b){return a.at<b.at?-1:1});
 if(s.length>1){A.append(el('h2','',L('כל הפרסומים (כל קו הוא פי 10 צפיות)','Every post (each line is ten times more views)')));
  var nets=s.map(function(i){return i.network}).filter(function(x,k,a){return a.indexOf(x)===k});if(nets.length>1){var g=el('div','lg');nets.forEach(function(x){var e=el('span'),k=el('i');k.style.background=NET[x][0];e.append(k,NET[x][1]);g.append(e)});A.append(g)}
  var P=el('div','plot'),W=Math.max(280,A.clientWidth),H=220,NS='http://www.w3.org/2000/svg',S=document.createElementNS(NS,'svg');S.setAttribute('viewBox','0 0 '+W+' '+H);
  function sv(t,a,x){var e=document.createElementNS(NS,t);for(var k in a)e.setAttribute(k,a[k]);if(x!==undefined)e.textContent=x;S.append(e);return e}
  var v=s.map(function(i){return i.views}),lo=Math.floor(Math.log10(Math.min.apply(0,v))),hi=Math.max(lo+1,Math.ceil(Math.log10(Math.max.apply(0,v)))),a=Date.parse(s[0].at),b=Date.parse(s[s.length-1].at),X=function(i){return 46+(Date.parse(i.at)-a)/Math.max(1,b-a)*(W-64)},Y=function(y){return 10+(1-(Math.log10(y)-lo)/(hi-lo))*(H-36)};
  for(var k=lo;k<=hi;k++){sv('line',{x1:40,x2:W-8,y1:Y(Math.pow(10,k)),y2:Y(Math.pow(10,k)),class:'g'});sv('text',{x:34,y:Y(Math.pow(10,k))+4,'text-anchor':'end',class:'k'},n(Math.pow(10,k)))}
  sv('text',{x:40,y:H-4,class:'k'},day(s[0].at));sv('text',{x:W-8,y:H-4,'text-anchor':'end',class:'k'},day(s[s.length-1].at));
  var mid=v.slice().sort(function(x,y){return x-y})[v.length>>1];sv('line',{x1:40,x2:W-8,y1:Y(mid),y2:Y(mid),class:'u'});
  var tip=null;function hide(){if(tip)tip.remove();tip=null}
  s.forEach(function(i){var c=sv('circle',{cx:X(i),cy:Y(i.views),r:6,fill:NET[i.network][0],tabindex:0,role:'button','aria-label':i.title+', '+n(i.views)});function show(){hide();tip=el('div','tip');tip.dir=he?'rtl':'ltr';tip.append(el('b','',n(i.views)),' '+L('צפיות','views')+(i.times!=null?' · ×'+i.times:''),el('div','m',i.title),el('div','m',NET[i.network][1]+' · '+day(i.at)));var x=X(i)/W*P.clientWidth;if(x>P.clientWidth/2)tip.style.right=P.clientWidth-x+12+'px';else tip.style.left=x+12+'px';P.append(tip)}c.onpointerenter=show;c.onfocus=show;c.onpointerleave=hide;c.onblur=hide;c.onclick=function(){go(i.url)};c.onkeydown=function(e){if(e.key==='Enter')go(i.url)}});
  P.append(S);A.append(P)}
 A.append(el('h2','',L('החזקים ביותר','The strongest')));var T=el('table'),hr=el('tr');[L('סרטון','Video'),L('צפיות','Views'),L('מול הרגיל','Against usual'),L('נשארו 3 שנ׳','Stayed 3 s')].forEach(function(x){hr.append(el('th','',x))});T.append(hr);
 d.items.slice().sort(function(a,b){return(b.views||0)-(a.views||0)}).slice(0,8).forEach(function(i){var r=el('tr'),c=el('td'),b=el('button','',i.title);b.onclick=function(){go(i.url)};c.append(b);r.append(c,el('td','',n(i.views)),el('td','',i.times==null?'–':'×'+i.times),el('td','',i.skipped==null?'–':pc(100-i.skipped)));T.append(r)});A.append(T);
 if(d.link){var o=el('button','chip',L('לדשבורד המלא','The full dashboard'));o.onclick=function(){go(d.link)};A.append(o)}
}
window.addEventListener('message',function(e){if(e.source!==parent)return;var m=e.data;if(!m||m.jsonrpc!=='2.0')return;if(m.id!==undefined&&!m.method){var w=wait[m.id];delete wait[m.id];if(w)w(m.result);return}if(m.method==='ui/notifications/tool-result'&&m.params&&m.params.structuredContent)draw(m.params.structuredContent);else if(m.id!==undefined&&m.method)parent.postMessage({jsonrpc:'2.0',id:m.id,result:{}},'*')});
new ResizeObserver(function(){send('ui/notifications/size-changed',{height:Math.ceil(document.documentElement.scrollHeight)})}).observe(document.body);
send('ui/initialize',{protocolVersion:'2026-01-26',appInfo:{name:'yuv-studio-results',version:'1.0.0'},appCapabilities:{}},function(){send('ui/notifications/initialized')});
})();
</script></body></html>`;
