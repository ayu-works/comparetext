/* comparetext – page logic. Needs diff.js (global CT). Apache-2.0. */
(function(){
'use strict';
var $=function(id){return document.getElementById(id);};

/* ---------- libraries (bundled in the page, loaded on first use; the page never goes online) ---------- */
var GLOBAL={mammoth:'mammoth',docx:'docx'},loading={};
function have(name){var g=window[GLOBAL[name]];return g&&!(g instanceof Element)&&(name!=='docx'||g.Document)?g:null;}
function lib(name){
 if(have(name))return Promise.resolve(have(name));
 if(!loading[name])loading[name]=new Promise(function(res,rej){
  var el=document.getElementById('lib-'+name);
  if(!el){rej(new Error(name+' is not bundled in this page'));return;}
  /* the build puts U+E000 after "<" where a comment opener or a script tag starts, so the code can sit inside a script element */
  var code=el.textContent.replace(/<\uE000/g,'<');
  var s=document.createElement('script');s.src=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
  s.onload=function(){have(name)?res(have(name)):rej(new Error(name+' did not load'));};
  s.onerror=function(){loading[name]=null;rej(new Error(name+' did not load'));};
  document.head.appendChild(s);
 });
 return loading[name];
}

/* ---------- helpers ---------- */
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function msg(t){$('msg').textContent=t||'';}
function lsGet(k){try{return localStorage.getItem(k);}catch(e){return null;}}
function lsSet(k,v){try{localStorage.setItem(k,v);return true;}catch(e){return false;}}
function hash(s){var h1=0x811c9dc5,h2=0x9e3779b9;for(var i=0;i<s.length;i++){var c=s.charCodeAt(i);h1=Math.imul(h1^c,16777619);h2=Math.imul(h2^c,2246822519);h2^=h2>>>15;}return (h1>>>0).toString(16)+(h2>>>0).toString(16)+s.length.toString(16);}
function base(n){return String(n).replace(/\.(md|markdown|txt|docx)$/i,'');}
function download(blob,name){var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},4000);}
function fileBase(){return ('comparetext – '+base(A.name)+' vs '+base(B.name)).replace(/[\/\\:*?"<>|]+/g,'-');}

function cellHTML(p,d,cls){
 if(p.cls==='hr')return '<div class="hr"></div>';
 if(!p.tk.length&&!p.pre)return '';
 var o='',open=false;
 for(var i=0;i<p.tk.length;i++){
  var t=p.tk[i],h=esc(t.t);
  if(t.b)h='<strong>'+h+'</strong>';if(t.i)h='<em>'+h+'</em>';
  var on=!!(d&&d.has(i));
  if(on&&!open){o+='<span class="'+cls+'">';open=true;}
  if(!on&&open){o+='</span>';open=false;}
  o+=h;
 }
 if(open)o+='</span>';
 return '<div class="'+p.cls+'"'+(p.ind?' style="margin-left:'+p.ind+'em"':'')+'>'+esc(p.pre)+o+'</div>';
}

/* ---------- state ---------- */
var A=null,B=null,rows=[],nBlocks=0,cur=0,store={},SK='',embNotes=null,counts={a:0,r:0,c:0},coarse=false;
var NS='comparetext:';
function remember(){return lsGet(NS+'remember')==='1';}
var parse=CT.parse,plain=CT.plain,wsets=CT.wordDiff;
function mkDoc(name,text){text=String(text).replace(/^﻿/,'').replace(/\r\n?/g,'\n');var lines=text.split('\n');if(lines.length>1&&lines[lines.length-1]==='')lines.pop();return {name:name,text:text,lines:lines};}

function compare(){
 var r=CT.diffLines(A.lines,B.lines);
 rows=r.rows;nBlocks=r.nBlocks;counts=r.counts;coarse=r.coarse;
 SK=NS+'notes:'+A.name+'|'+B.name+'|'+hash(A.text+'\u0000'+B.text);
 var ls={};try{ls=JSON.parse(lsGet(SK)||'{}')||{};}catch(e){ls={};}
 store=Object.assign({},embNotes||{},ls);embNotes=null;
 if(remember())lsSet(NS+'last',JSON.stringify({a:{name:A.name,text:A.text},b:{name:B.name,text:B.text}}));
 render();
}
function render(){
 var h=[];
 rows.forEach(function(r,n){
  var L='',R='';
  if(r.k==='chg'){var w=wsets(A.lines[r.a],B.lines[r.b]);L=cellHTML(w.px,w.dx,'del');R=cellHTML(w.py,w.dy,'ins');}
  else{if(r.a>=0)L=cellHTML(parse(A.lines[r.a]));if(r.b>=0)R=cellHTML(parse(B.lines[r.b]));}
  h.push('<tr class="'+r.k+'" data-n="'+n+'"'+(r.first?' id="c'+r.blk+'"':'')+'><td class="ln">'+(r.a>=0?r.a+1:'')+'</td><td class="c a'+(r.a<0?' none':'')+'">'+L+'</td><td class="ln">'+(r.b>=0?r.b+1:'')+'</td><td class="c b'+(r.b<0?' none':'')+'">'+R+'</td><td class="nt" contenteditable="plaintext-only" data-k="'+r.key+'"></td><td class="pr"><select data-k="p:'+r.key+'" aria-label="Priority"><option value=""></option><option>High</option><option>Medium</option><option>Low</option></select></td></tr>');
 });
 $('tb').innerHTML=h.join('');
 $('tbl').hidden=false;$('empty').hidden=true;
 fill();
 cur=0;$('pos').textContent=nBlocks?nBlocks+' change blocks':'no changes';
 msg(coarse?'These documents differ in more than '+CT.LIMIT+' places, so lines are matched by position instead of precisely. Changes may look larger than they are.':'');
 $('names').innerHTML='<b>A</b> '+esc(A.name)+' &nbsp;→&nbsp; <b>B</b> '+esc(B.name);
 $('counts').innerHTML='<span class="a">+'+counts.a+' added</span> · <span class="r">−'+counts.r+' removed</span> · <span class="c">~'+counts.c+' changed</span>';
 $('thA').textContent='Document A – '+A.name;$('thB').textContent='Document B – '+B.name;
 status();
 setHH();
}
function fill(){
 document.querySelectorAll('#tb td.nt').forEach(function(td){td.textContent=store[td.dataset.k]||'';});
 document.querySelectorAll('#tb td.pr select').forEach(function(s){s.value=store[s.dataset.k]||'';s.className=s.value;});
}
/* notes for this comparison; an empty set removes the key so nothing is left behind */
function saveStore(){if(Object.keys(store).length)return lsSet(SK,JSON.stringify(store));try{localStorage.removeItem(SK);return true;}catch(e){return false;}}
function status(){
 var el=$('nst');if(!SK){el.textContent='';return;}
 var ok=saveStore();
 if(!Object.keys(store).length&&ok){el.textContent='Notes: saved';el.className='nst ok';return;}
 el.textContent=ok?'Notes: saved':'Notes: not saved – use Save page';el.className='nst '+(ok?'ok':'warn');
}
var tmr=null;function save(){clearTimeout(tmr);tmr=setTimeout(status,250);}

/* ---------- notes events ---------- */
$('tb').addEventListener('input',function(e){var td=e.target.closest('td.nt');if(!td)return;var v=td.textContent;if(v.trim())store[td.dataset.k]=v;else delete store[td.dataset.k];save();});
$('tb').addEventListener('change',function(e){var s=e.target;if(s.tagName!=='SELECT')return;s.className=s.value;if(s.value)store[s.dataset.k]=s.value;else delete store[s.dataset.k];save();});
window.addEventListener('beforeunload',function(){if(SK){clearTimeout(tmr);saveStore();}});

/* ---------- toggle, navigation ---------- */
$('only').onchange=function(e){document.body.classList.toggle('only',e.target.checked);};
function go(d){
 if(!nBlocks)return;cur=Math.min(nBlocks,Math.max(1,cur+d));
 var el=$('c'+cur);if(!el)return;el.scrollIntoView({block:'center'});
 var n=+el.dataset.n,b=rows[n].blk;
 document.querySelectorAll('#tb tr.flash').forEach(function(t){t.classList.remove('flash');});
 for(var i=n;i<rows.length&&rows[i].blk===b;i++){var tr=$('tb').children[i];void tr.offsetWidth;tr.classList.add('flash');}
 $('pos').textContent=cur+' / '+nBlocks;
}
$('next').onclick=function(){go(1);};$('prev').onclick=function(){go(-1);};
document.addEventListener('keydown',function(e){
 var t=e.target;if(e.ctrlKey||e.metaKey||e.altKey)return;
 if(t&&(t.isContentEditable||/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(t.tagName)&&t.type!=='checkbox'))return;
 if(e.key==='j'){e.preventDefault();go(1);}else if(e.key==='k'){e.preventDefault();go(-1);}
});
function setHH(){document.documentElement.style.setProperty('--hh',$('hd').offsetHeight+'px');}
window.addEventListener('resize',setHH);setHH();

/* ---------- loading files ---------- */
function unescMd(s){return s.replace(/\\([^\w\s*_])/g,'$1');}
/* .docx -> Markdown-ish text with mammoth. Used for dropped files and for .docx files the command embeds. */
async function docxText(buf){
 var mm=await lib('mammoth'),res;
 if(mm.convertToMarkdown)res=await mm.convertToMarkdown({arrayBuffer:buf});else res=await mm.extractRawText({arrayBuffer:buf});
 var t=res.value.replace(/<a id="[^"]*"><\/a>/g,'');
 return unescMd(t).replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').replace(/^\n+/,'');
}
function b64buf(b64){var b=atob(b64),u=new Uint8Array(b.length);for(var i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u.buffer;}
async function readFile(f){
 var ext=(f.name.match(/\.([^.]+)$/)||['',''])[1].toLowerCase();
 if(ext==='docx')return docxText(await f.arrayBuffer());
 if(ext==='doc')throw new Error('Old .doc files are not supported – save it as .docx first.');
 return await f.text();
}
function setLabel(side){var d=side==='a'?A:B,el=$(side==='a'?'fnA':'fnB'),sl=$(side==='a'?'slotA':'slotB');if(d){el.textContent=d.name+' · '+d.lines.length+' lines';sl.classList.add('has');}else{el.textContent='Drop a file here or click to choose (.md, .txt, .docx)';sl.classList.remove('has');}}
async function take(side,f){
 msg('');var el=$(side==='a'?'fnA':'fnB');el.textContent='Reading '+f.name+' …';
 try{var t=await readFile(f);var d=mkDoc(f.name,t);if(side==='a')A=d;else B=d;}
 catch(e){msg('Could not read '+f.name+': '+(e&&e.message||e));}
 setLabel(side);
}
async function takeFiles(side,files){
 if(!files||!files.length)return;
 if(files.length>=2){await take('a',files[0]);await take('b',files[1]);}
 else await take(side,files[0]);
 if(A&&B)compare();
}
[['a','fileA','slotA'],['b','fileB','slotB']].forEach(function(x){
 var inp=$(x[1]),sl=$(x[2]);
 inp.addEventListener('change',function(){var fs=Array.prototype.slice.call(inp.files||[]);takeFiles(x[0],fs).then(function(){inp.value='';});});
 sl.addEventListener('dragover',function(e){e.preventDefault();sl.classList.add('over');});
 sl.addEventListener('dragleave',function(){sl.classList.remove('over');});
 sl.addEventListener('drop',function(e){e.preventDefault();sl.classList.remove('over');takeFiles(x[0],Array.prototype.slice.call(e.dataTransfer.files||[]));});
});
window.addEventListener('dragover',function(e){e.preventDefault();});
window.addEventListener('drop',function(e){e.preventDefault();});
$('swap').onclick=function(){var t=A;A=B;B=t;setLabel('a');setLabel('b');if(A&&B)compare();};

/* ---------- export rows ---------- */
function exportRows(){
 var only=$('only').checked,out=[];
 rows.forEach(function(r){
  var note=store[r.key]||'',pri=store['p:'+r.key]||'';
  if(only&&r.k==='same'&&!note&&!pri)return;
  out.push({r:r,la:r.a>=0?r.a+1:'',lb:r.b>=0?r.b+1:'',ta:r.a>=0?plain(parse(A.lines[r.a])):'',tb:r.b>=0?plain(parse(B.lines[r.b])):'',
   change:{same:'same',chg:'changed',add:'added',del:'removed'}[r.k],note:note,pri:pri});
 });
 return out;
}
function need(){if(!A||!B){msg('Upload both documents first.');return false;}return true;}
function busy(btn,on,label){btn.disabled=on;if(label)btn.textContent=label;}

$('bDocx').onclick=async function(){
 if(!need())return;var btn=this,lab=btn.textContent;busy(btn,true,'Building…');
 try{
  var D=await lib('docx');
  var W=[600,4400,600,4400,1000,3400,1000];
  var FILL={chg:'FFFBEA',del:'FFF3F2',add:'F0FBF3'},PF={High:'FDE2E1',Medium:'FFF1C2',Low:'DCF5E3'};
  function paras(p,d,cls){
   if(!p)return [new D.Paragraph({children:[]})];
   if(p.cls==='hr')return [new D.Paragraph({children:[new D.TextRun({text:'———',color:'999999',size:18})]})];
   var hn=/^h(\d)/.exec(p.cls),size=hn?[0,28,24,22,20,20,20][+hn[1]]:18,runs=[];
   if(p.pre)runs.push(new D.TextRun({text:p.pre,size:size,bold:!!hn}));
   p.tk.forEach(function(t,i){
    var o={text:t.t,size:size,bold:!!hn||t.b,italics:t.i};
    if(d&&d.has(i)){if(cls==='del'){o.color='B42318';o.strike=true;}else{o.color='0B6E2E';o.bold=true;o.underline={};}}
    runs.push(new D.TextRun(o));
   });
   return [new D.Paragraph({children:runs})];
  }
  function txt(s,o){return [new D.Paragraph({children:[new D.TextRun(Object.assign({text:String(s),size:18},o||{}))]})];}
  function cell(ch,i,fill){var o={children:ch,width:{size:W[i],type:D.WidthType.DXA}};if(fill)o.shading={type:D.ShadingType.CLEAR,color:'auto',fill:fill};return new D.TableCell(o);}
  var head=['# old','Document A – '+A.name,'# new','Document B – '+B.name,'Change','My notes','Priority'];
  var trs=[new D.TableRow({tableHeader:true,children:head.map(function(h,i){return cell(txt(h,{bold:true}),i,'E8EEF8');})})];
  exportRows().forEach(function(e){
   var r=e.r,L,R;
   if(r.k==='chg'){var w=wsets(A.lines[r.a],B.lines[r.b]);L=paras(w.px,w.dx,'del');R=paras(w.py,w.dy,'ins');}
   else{L=paras(r.a>=0?parse(A.lines[r.a]):null);R=paras(r.b>=0?parse(B.lines[r.b]):null);}
   var f=FILL[r.k];
   trs.push(new D.TableRow({cantSplit:false,children:[
    cell(txt(e.la,{color:'8A8A85'}),0),cell(L,1,r.k==='add'?null:f),cell(txt(e.lb,{color:'8A8A85'}),2),cell(R,3,r.k==='del'?null:f),
    cell(txt(e.change),4),cell(e.note?e.note.split('\n').map(function(l){return new D.Paragraph({children:[new D.TextRun({text:l,size:18})]});}):txt(''),5),cell(txt(e.pri,{bold:!!e.pri}),6,PF[e.pri])]}));
  });
  var doc=new D.Document({sections:[{properties:{page:{size:{orientation:D.PageOrientation.LANDSCAPE},margin:{top:720,right:720,bottom:720,left:720}}},
   children:[new D.Paragraph({children:[new D.TextRun({text:'comparetext',bold:true,size:32})]}),
    new D.Paragraph({children:[new D.TextRun({text:'A: '+A.name+'   →   B: '+B.name+'   ·   +'+counts.a+' added, −'+counts.r+' removed, ~'+counts.c+' changed'+($('only').checked?'   ·   changes only':''),size:18,color:'666666'})]}),
    new D.Table({rows:trs,columnWidths:W,layout:D.TableLayoutType.FIXED,width:{size:W.reduce(function(s,x){return s+x;},0),type:D.WidthType.DXA}})]}]});
  var blob=await D.Packer.toBlob(doc);download(blob,fileBase()+'.docx');
 }catch(e){msg('Word export failed: '+(e&&e.message||e));}
 busy(btn,false,lab);
};

$('bHtml').onclick=function(){
 if(!need())return;
 var doc=document.documentElement.cloneNode(true);
 doc.querySelectorAll('script[data-lib]').forEach(function(s){s.remove();});
 doc.removeAttribute('style');
 doc.querySelector('#tb').innerHTML='';doc.querySelector('#tbl').setAttribute('hidden','');doc.querySelector('#empty').removeAttribute('hidden');
 doc.querySelector('body').removeAttribute('class');doc.querySelector('#reply').setAttribute('hidden','');
 ['names','counts','pos','nst','msg'].forEach(function(id){doc.querySelector('#'+id).textContent='';});
 doc.querySelector('#emb').textContent=JSON.stringify({a:{name:A.name,text:A.text},b:{name:B.name,text:B.text},notes:store}).replace(/</g,'\\u003c');
 var html='<!doctype html>\n'+doc.outerHTML;
 download(new Blob([html],{type:'text/html'}),fileBase()+' – with notes.html');
};

/* ---------- browser storage: notes per comparison; "remember last" is off unless switched on ---------- */
$('remember').checked=remember();
$('remember').onchange=function(e){lsSet(NS+'remember',e.target.checked?'1':'0');if(e.target.checked){if(A&&B)lsSet(NS+'last',JSON.stringify({a:{name:A.name,text:A.text},b:{name:B.name,text:B.text}}));}else{try{localStorage.removeItem(NS+'last');}catch(x){}}};
$('clear').onclick=function(){
 var n=0;try{for(var i=localStorage.length-1;i>=0;i--){var k=localStorage.key(i);if(k&&k.indexOf(NS)===0&&k!==NS+'remember'){localStorage.removeItem(k);n++;}}}catch(x){}
 store={};if(rows.length)fill();status();
 msg('Cleared saved notes and documents from this browser ('+n+' item'+(n===1?'':'s')+').');
};

/* ---------- example (made-up contract, embedded by the build) ---------- */
function loadExample(){
 var ex=null;try{ex=JSON.parse($('examples').textContent);}catch(x){}
 if(!ex){msg('No example in this page.');return;}
 A=mkDoc(ex.a.name,ex.a.text);B=mkDoc(ex.b.name,ex.b.text);setLabel('a');setLabel('b');compare();
}
$('example').onclick=loadExample;

/* ---------- answer Claude (only when the command runs with --wait and serves this page on localhost) ---------- */
function replyNotes(){
 var out=[];
 rows.forEach(function(r){
  var note=store[r.key]||'',pri=store['p:'+r.key]||'';
  if(!note&&!pri)return;
  out.push({old_line:r.a>=0?r.a+1:null,new_line:r.b>=0?r.b+1:null,change:{same:'same',chg:'changed',add:'added',del:'removed'}[r.k],
   old:r.a>=0?A.lines[r.a]:'',new:r.b>=0?B.lines[r.b]:'',note:note,priority:pri});
 });
 return out;
}
function rstat(t,cls){var el=$('rst');el.textContent=t;el.className='rst '+(cls||'');}
async function answer(decision){
 if(!A||!B)return;
 var notes=replyNotes(),comment=$('rcom').value.trim();
 if(decision==='changes'&&!notes.length&&!comment){rstat('Add a note on a row or in the box above, so Claude knows what to change.','warn');return;}
 $('rOk').disabled=$('rNo').disabled=true;rstat('Sending…');
 try{
  var res=await fetch('reply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({decision:decision,comment:comment,notes:notes})});
  if(!res.ok)throw new Error('status '+res.status);
  $('reply').classList.add('done');$('rcom').disabled=true;
  rstat(decision==='approve'?'Approved and sent to Claude. You can close this tab.':'Sent to Claude. You can close this tab.','ok');
 }catch(x){
  $('rOk').disabled=$('rNo').disabled=false;
  rstat('Could not reach Claude: it may have stopped waiting. Tell Claude in the chat instead.','warn');
 }
}
$('rOk').onclick=function(){answer('approve');};
$('rNo').onclick=function(){answer('changes');};

/* ---------- start ---------- */
(async function start(){
 var raw=($('emb').textContent||'').trim(),e=null;
 if(raw){try{e=JSON.parse(raw);}catch(x){e=null;}}
 if((!e||!e.a||!e.b)&&remember()){try{e=JSON.parse(lsGet(NS+'last')||'null');}catch(x){e=null;}}
 if(!e||!e.a||!e.b){if(location.hash==='#example')loadExample();return;}
 try{
  /* the command embeds .docx files as base64; the page converts them here */
  var ta=e.a.docx!=null?await docxText(b64buf(e.a.docx)):e.a.text;
  var tb=e.b.docx!=null?await docxText(b64buf(e.b.docx)):e.b.text;
  A=mkDoc(e.a.name,ta);B=mkDoc(e.b.name,tb);embNotes=e.notes||null;setLabel('a');setLabel('b');compare();
  if(e.reply&&/^https?:$/.test(location.protocol)){$('reply').hidden=false;setHH();}
 }catch(x){msg('Could not read the embedded documents: '+(x&&x.message||x));}
})();
})();
