/* comparetext – diff engine. Pure functions, no DOM.
   Used by the page (global CT) and by the tests (require). Apache-2.0. */
var CT=(function(){
'use strict';
var coarse=false; /* set when a line diff is too large and falls back to "all removed, all added" */
/* Myers diff: returns [[op,i,j]] op 0=equal 1=delete(i) 2=insert(j) ---------- */
function myers(a,b){
 var n=a.length,m=b.length,s=0,ea=n,eb=m,ops=[],i;
 while(s<n&&s<m&&a[s]===b[s])s++;
 while(ea>s&&eb>s&&a[ea-1]===b[eb-1]){ea--;eb--;}
 for(i=0;i<s;i++)ops.push([0,i,i]);
 var mid=core(a.slice(s,ea),b.slice(s,eb));
 for(i=0;i<mid.length;i++){var o=mid[i];ops.push([o[0],o[1]<0?-1:o[1]+s,o[2]<0?-1:o[2]+s]);}
 for(i=0;i<n-ea;i++)ops.push([0,ea+i,eb+i]);
 return ops;
}
function core(a,b){
 var n=a.length,m=b.length,ops=[],i,j;
 if(!n){for(j=0;j<m;j++)ops.push([2,-1,j]);return ops;}
 if(!m){for(i=0;i<n;i++)ops.push([1,i,-1]);return ops;}
 var max=n+m,off=max+1,v=new Int32Array(2*max+3),trace=[],LIMIT=2500,found=false,D=0;
 for(var d=0;d<=max&&d<=LIMIT;d++){
  trace.push(v.slice(off-d-1,off+d+2));
  for(var k=-d;k<=d;k+=2){
   var x=(k===-d||(k!==d&&v[off+k-1]<v[off+k+1]))?v[off+k+1]:v[off+k-1]+1,y=x-k;
   while(x<n&&y<m&&a[x]===b[y]){x++;y++;}
   v[off+k]=x;
   if(x>=n&&y>=m){found=true;D=d;break;}
  }
  if(found)break;
 }
 if(!found){coarse=true;for(i=0;i<n;i++)ops.push([1,i,-1]);for(j=0;j<m;j++)ops.push([2,-1,j]);return ops;}
 var cx=n,cy=m;
 for(var dd=D;dd>0;dd--){
  var t=trace[dd],kk=cx-cy;
  var g=function(q){return t[q+dd+1];};
  var pk=(kk===-dd||(kk!==dd&&g(kk-1)<g(kk+1)))?kk+1:kk-1;
  var px=g(pk),py=px-pk;
  while(cx>px&&cy>py){cx--;cy--;ops.push([0,cx,cy]);}
  if(cx===px){cy--;ops.push([2,-1,cy]);}else{cx--;ops.push([1,cx,-1]);}
 }
 while(cx>0&&cy>0){cx--;cy--;ops.push([0,cx,cy]);}
 return ops.reverse();
}

/* ---------- similarity for pairing replaced lines ---------- */
function bigrams(s){s=s.toLowerCase().replace(/\s+/g,' ').trim();var mp=new Map();for(var i=0;i<s.length-1;i++){var q=s.substr(i,2);mp.set(q,(mp.get(q)||0)+1);}return [mp,Math.max(0,s.length-1)];}
function sim(x,y){
 if(x===y)return 1;var A1=bigrams(x),B1=bigrams(y);
 if(!A1[1]||!B1[1])return x.trim().toLowerCase()===y.trim().toLowerCase()?1:0;
 var c=0;A1[0].forEach(function(k,q){var l=B1[0].get(q);if(l)c+=Math.min(k,l);});
 return 2*c/(A1[1]+B1[1]);
}
function pairBlock(a,b,la,lb){
 var pairs=[],i=0,j=0,T=0.4,q;
 while(i<la.length||j<lb.length){
  if(i<la.length&&j<lb.length){
   var x=a[la[i]],y=b[lb[j]],ex=!x.trim(),ey=!y.trim();
   if(ex&&ey){pairs.push([la[i],lb[j]]);i++;j++;continue;}
   if(ex){pairs.push([la[i],-1]);i++;continue;}
   if(ey){pairs.push([-1,lb[j]]);j++;continue;}
   if(sim(x,y)>T){pairs.push([la[i],lb[j]]);i++;j++;continue;}
   var nb=0,na=0;
   for(q=j+1;q<Math.min(lb.length,j+4);q++)nb=Math.max(nb,sim(x,b[lb[q]]));
   for(q=i+1;q<Math.min(la.length,i+4);q++)na=Math.max(na,sim(a[la[q]],y));
   if(nb>=na&&nb>T){pairs.push([-1,lb[j]]);j++;}
   else if(na>T){pairs.push([la[i],-1]);i++;}
   else{pairs.push([la[i],lb[j]]);i++;j++;}
  }else if(i<la.length){pairs.push([la[i],-1]);i++;}
  else{pairs.push([-1,lb[j]]);j++;}
 }
 return pairs;
}

/* ---------- markdown line -> {cls, pre, ind, tk:[{t,b,i}]} ---------- */
var PCACHE=new Map();
function parse(s){
 var hit=PCACHE.get(s);if(hit)return hit;
 var r=parse0(s);if(PCACHE.size>20000)PCACHE.clear();PCACHE.set(s,r);return r;
}
function parse0(s){
 var cls='p',pre='',ind=0,m;
 if(/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(s))return {cls:'hr',pre:'',ind:0,tk:[]};
 if((m=s.match(/^\s{0,3}(#{1,6})\s+(.*)$/))){cls='h'+m[1].length;s=m[2].replace(/\s+#+\s*$/,'');}
 else{
  if((m=s.match(/^\s*>\s?(.*)$/))){cls='quote';s=m[1];}
  if((m=s.match(/^(\s*)[-*+]\s+(.*)$/))){cls+=' li';pre='• ';ind=Math.floor(m[1].replace(/\t/g,'    ').length/2);s=m[2];}
  else if((m=s.match(/^(\s*)(\d+[.)])\s+(.*)$/))){cls+=' li';pre=m[2]+' ';ind=Math.floor(m[1].replace(/\t/g,'    ').length/2);s=m[3];}
  else if(/^\s*\|.*\|\s*$/.test(s)){cls+=' tbl';if(/^\s*\|[\s:|-]+\|\s*$/.test(s))s=s.replace(/-{3,}/g,'———');}
 }
 if(cls.indexOf('li')>=0){s=s.replace(/^\[ \]\s/,'☐ ').replace(/^\[[xX]\]\s/,'☑ ');}
 s=s.replace(/<a id="[^"]*"><\/a>/g,'');
 s=s.replace(/!?\[([^\]]*)\]\([^)\s]*(?:\s+"[^"]*")?\)/g,'$1');
 s=s.replace(/\\\*/g,'').replace(/\\_/g,'');
 s=s.replace(/\\([\\`{}\[\]()#+\-.!>|~<])/g,'$1');
 var out=[],bold=false,ital=false,parts=s.split(/(\*\*|__|(?<![\w*])\*(?!\s)|(?<=\S)\*(?![\w*]))/);
 for(var p=0;p<parts.length;p++){
  var part=parts[p];
  if(part==='**'||part==='__'){bold=!bold;continue;}
  if(part==='*'){ital=!ital;continue;}
  if(!part)continue;
  var tks=part.match(/\s+|\S+/g)||[];
  for(var q=0;q<tks.length;q++){var t=tks[q].replace(/`/g,'').replace(//g,'*').replace(//g,'_');if(t)out.push({t:t,b:bold,i:ital});}
 }
 while(out.length&&!out[out.length-1].t.trim())out.pop();
 return {cls:cls,pre:pre,ind:ind,tk:out};
}
function plain(p){if(p.cls==='hr')return '———';return p.pre+p.tk.map(function(t){return t.t;}).join('');}
function wkey(t){return nq(t).replace(/^[.,;:!?।॥"'“”‘’()\[\]—–-]+|[.,;:!?।॥"'“”‘’()\[\]—–-]+$/g,'').toLowerCase()||t;}
function wsets(x,y){
 var px=parse(x),py=parse(y),ix=[],iy=[],i;
 for(i=0;i<px.tk.length;i++)if(px.tk[i].t.trim())ix.push(i);
 for(i=0;i<py.tk.length;i++)if(py.tk[i].t.trim())iy.push(i);
 var ops=myers(ix.map(function(k){return wkey(px.tk[k].t);}),iy.map(function(k){return wkey(py.tk[k].t);}));
 var dx=new Set(),dy=new Set();
 ops.forEach(function(o){if(o[0]===1)dx.add(ix[o[1]]);else if(o[0]===2)dy.add(iy[o[2]]);});
 fillGaps(px.tk,dx);fillGaps(py.tk,dy);
 return {px:px,py:py,dx:dx,dy:dy};
}
function fillGaps(tk,d){for(var i=1;i<tk.length-1;i++)if(!tk[i].t.trim()&&d.has(i-1)&&d.has(i+1))d.add(i);}

function nq(s){return s.replace(/[‘’‚′]/g,"'").replace(/[“”„″]/g,'"');}
function lkey(s){var p=parse(s);return p.cls.replace('quote','').trim()+'\u0001'+p.pre.trim()+'\u0001'+p.tk.map(function(t){return (t.b?'\u0002':'')+(t.i?'\u0003':'')+t.t;}).join('').replace(/\s+/g,' ').trim().replace(/[‘’‚′“”„″]/g,nq);}
function isBlank(al,bl,pr){var x=pr[0]>=0?al[pr[0]]:'',y=pr[1]>=0?bl[pr[1]]:'';return !x.trim()&&!y.trim();}

/* Compare two arrays of lines. Returns rows for display plus counts.
   row: {k:'same'|'chg'|'del'|'add', a: index in al or -1, b: index in bl or -1, key, blk?, first?} */
function diffLines(al,bl){
 var ka=al.map(lkey),kb=bl.map(lkey);
 coarse=false;
 var ops=myers(ka,kb),wasCoarse=coarse,blk=null,rows=[],nBlocks=0,counts={a:0,r:0,c:0};
 function push(r){r.key='a'+(r.a+1)+'b'+(r.b+1);rows.push(r);}
 function flush(){
  if(!blk)return;var first=true,pairs=pairBlock(al,bl,blk.d,blk.i);
  var real=pairs.filter(function(pr){return !isBlank(al,bl,pr);});
  if(real.length)nBlocks++;
  pairs.forEach(function(pr){
   if(isBlank(al,bl,pr)){push({k:'same',a:pr[0],b:pr[1]});return;}
   var k=pr[0]>=0&&pr[1]>=0?'chg':(pr[0]>=0?'del':'add');
   if(k==='chg')counts.c++;else if(k==='del')counts.r++;else counts.a++;
   push({k:k,a:pr[0],b:pr[1],blk:nBlocks,first:first});first=false;
  });
  blk=null;
 }
 ops.forEach(function(o){
  if(o[0]===0){flush();push({k:'same',a:o[1],b:o[2]});}
  else{if(!blk)blk={d:[],i:[]};if(o[0]===1)blk.d.push(o[1]);else blk.i.push(o[2]);}
 });
 flush();
 return {rows:rows,nBlocks:nBlocks,counts:counts,coarse:wasCoarse};
}

return {diffLines:diffLines,wordDiff:wsets,parse:parse,plain:plain,myers:myers,LIMIT:2500};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=CT;
