/* JUST Lab • optional UI enhancement. Loaded once after renderChrome. */
(()=>{
'use strict';
const root=document.documentElement, $=s=>document.querySelector(s);
if(root.hasAttribute('data-lab-motion'))return;
root.dataset.labMotion='on';
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const enabled=()=>!reduce.matches && root.dataset.labMotion==='on';
const icons={
 check:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9Zm-13 0 3 3 5-6',
 clock:'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9ZM12 7v5l3 2',
 members:'M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 20a8 6 0 0 1 16 0M17 4a4 4 0 0 1 0 8m2 3q3 1 3 5',
 home:'M3 10 12 3l9 7v10H15v-7H9v7H3Z',
 progress:'M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M17 3a2.8 2.8 0 0 1 4 4L12 16l-5 1 1-5Z',
 space:'m2 8 10-5 10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5',
 messages:'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 4v-4a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2ZM7 9h10M7 13h6',
 profile:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0',
 lab:'M9 3h6M10 3v7L4 19q-1 2 1 2h14q2 0 1-2l-6-9V3M8 14h8',
 works:'M7 3h10v7a5 5 0 0 1-10 0ZM7 6H3q0 6 4 6M17 6h4q0 6-4 6M12 15v6M7 21h10',
 exams:'M8 4H4v17h16V4h-4M8 2h8v5H8ZM8 14l3 3 5-6',
 tutorials:'M12 6Q8 3 2 5v14q5-2 10 1 5-3 10-1V5q-6-2-10 1v14',
 files:'M2 5h8l2 3h10v12H2ZM2 11h20',
 projects:'M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z',
 submit:'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',
 arrow:'M4 12h16m-6-6 6 6-6 6',
 search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0Zm-2 5.5 5 5'
};
const icon=(name,n=22)=>'<svg width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[name]+'"/></svg>';
// Retain the actual progress anchor because the home reminder updates it asynchronously.
const work=$('.homeWorkbenchGrid');
if(work){
 const primary=$('.homeHeroActions .btn.pri'),progress=$('#homeProgressModule');
 const secondary=$('.homeHeroActions .btn.sec'),space=work.querySelector('a[href*="space.html"]');
 const browse=$('.homeHeroActions .homeHeroTextLink');
 const projects=$('.moduleGrid a[href*="projects.html"]'),exams=$('.moduleGrid a[href*="exams.html"]');
 const files=$('.moduleGrid a[href*="files/"]'),messages=work.querySelector('a[href*="messages.html"]');
 if(primary&&progress&&secondary&&space&&browse&&projects&&exams&&files&&messages){
  progress.classList.remove('homeWorkItem');progress.classList.add('btn','pri');
  progress.textContent='发布最新进度';primary.replaceWith(progress);
  space.remove();
  function shortcut(link,key,name,tip){
   link.className='homeWorkItem';
   link.innerHTML='<span class="homeWorkIcon" aria-hidden="true">'+icon(key)+'</span><span class="homeWorkCopy"><strong>'+name+'</strong><small>'+tip+'</small></span><span class="homeWorkArrow" aria-hidden="true">→</span>';
   work.insertBefore(link,messages);
  }
  shortcut(projects,'projects','项目管理','查看项目与队伍');
  shortcut(exams,'exams','试卷与任务','查看任务和截止时间');
  shortcut(browse,'files','浏览资料库','查找共享文件');
  files.remove();
  messages.querySelector('small').textContent='查看提醒和回执';
  work.closest('main').classList.add('lmHome');
 }
}
for(const caption of document.querySelectorAll('.adminDrawerHeader small')){
 if(caption.textContent.trim()==='完成操作后可直接关闭抽屉返回控制台')caption.remove();
}
for(const el of document.querySelectorAll('.uxBottomIcon,.homeWorkIcon,.moduleCard .icon')){
 const a=el.closest('a'); if(!a)continue;
 const key=a.dataset.uxBottomTab||a.getAttribute('href')?.match(/(?:^|\/)([a-z]+)(?:\.html|\/)/)?.[1];
 if(Object.prototype.hasOwnProperty.call(icons,key))el.innerHTML=icon(key);
}
const search=$('.globalSearchIcon');
if(search)search.innerHTML=icon('search',18);
const launch=$('.homeHeroActions .btn.pri');
launch?.insertAdjacentHTML('beforeend',icon('arrow',18));
// Oblique projection of two spur gears. Both gears share module and tangential speed.
function drawAssembly(c,phase,night=false,time=3000,hoverX=0,hoverY=0){
 const clamp=x=>Math.min(1,Math.max(0,x));
 const ease=(start,length)=>1-(1-clamp((time-start)/length))**3;
 const smooth=(start,length)=>{const x=clamp((time-start)/length);return x*x*(3-2*x)};
 const entered=ease(0,780),trace=smooth(880,820),lock=smooth(670,570);
 const offset=(1-entered)*48;
 const sweep=clamp((time-1030)/1240);
 const glint=1000*sweep-184;
 const tau=Math.PI*2,ink=night?'#88c4fe':'#376da6',paper=night?'#a8d6ff':'#1764af';
 const fill=f=>{c.fillStyle=f;c.fill()};
 const line=(s,w=1)=>{c.lineWidth=w;c.strokeStyle=s;c.stroke()};
 const path=pts=>{c.beginPath();for(const [x,y] of pts)c.lineTo(x,y)};
 const circle=(x,y,r)=>{c.beginPath();c.arc(x,y,r,0,tau)};
 function grad(x,y,x2,y2,colors){
  const g=c.createLinearGradient(x,y,x2,y2);
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));return g;
 }
 const blue=['#1262cb','#63bcff','#448be9','#0b55bc','#176ae2','#93e8ff'];
 const steel=['#6998c1','#e3f4ff','#feffff','#a1c1db','#e8f8ff','#86a8d3'];
 const edge=['#0c284f','#2e5f96','#6b9cca','#173e74','#10294c','#5189c5'];
 function gear(x,y,n,a,face){
  const large=n===24;
  const r=n*5,oblique=.69,depth=large?29:24;
  const drop=large?1-ease(240,830):1-ease(385,830);
  const cap=large?1-ease(470,860):1-ease(615,860);
  const project=(u,v,h=0)=>[u,v*oblique+h];
  const pt=(i,t,dr)=>{const theta=a+(i+t)*tau/n;return [(r+dr)*Math.cos(theta),(r+dr)*Math.sin(theta)]};
  const outline=[];
  for(let i=0;i<n;i++){
   for(const [t,dr] of [[-.5,-11.5],[-.30,-11.5],[-.249,-5],[-.145,9],[.145,9],[.249,-5],[.30,-11.5]])outline.push(pt(i,t,dr));
  }
  c.save();c.translate(x,y);c.lineJoin='round';
  c.save();c.scale(1,oblique);
  c.globalAlpha=.46;c.setLineDash([4,5]);c.beginPath();
  c.arc(0,0,r+27,-tau/4,tau*(ease(0,990)-.25));line(paper,.9);
  c.setLineDash([]);c.beginPath();
  for(let i=0;i<96;i++){
   const ang=tau*i/96,cs=Math.cos(ang),sn=Math.sin(ang);
   c.moveTo((r+31)*cs,(r+31)*sn);c.lineTo((r+31+(i%8?3:9))*cs,(r+31+(i%8?3:9))*sn);
  }
  line(ink,.8);
  const bearing=large?phase*1.7+1:-phase*2.1-.4;
  c.globalAlpha=.95*ease(70,660);
  for(const half of [0,Math.PI]){
   const start=bearing+half;
   c.beginPath();c.arc(0,0,r+27,start-.72,start);line(night?'#53dbff':'#2988f2',2.7);
   const px=(r+27)*Math.cos(start),py=(r+27)*Math.sin(start);
   circle(px,py,4);fill(night?'#68e4ff':'#157aff');line('#e3f7ff',1.25);
  }
  c.restore();
  c.translate(large?-offset:offset,large?offset*.34:-offset*.34);
  c.globalAlpha=.18+.82*ease(0,480);
  const front=outline.map(([u,v])=>project(u,v)),back=outline.map(([u,v])=>project(u,v,depth));
  path(back);c.closePath();fill('#123764');line('#0b3461',1.25);
  const sides=[];
  for(let i=0;i<outline.length;i++){
   const j=(i+1)%outline.length,[u,v]=outline[i],[s,t]=outline[j];
   if(u<=s)continue;
   const h=Math.hypot(t-v,s-u),light=(-(t-v)*.84+(u-s)*.40)/h;
   sides.push({points:[front[i],front[j],back[j],back[i]],z:v+t,light});
  }
  for(const f of sides.sort((a,b)=>a.z-b.z)){
   path(f.points);c.closePath();
   const k=Math.round((f.light+1)*3);
   const material=(face===blue?['#072559','#083578','#0c4089','#0e55ae','#2173d6','#3391ea','#58b4ff']:['#102948','#24466e','#345f8b','#45729e','#648fbb','#85aed2','#accfeb'])[k];
   fill(material);line(material,.9);line('#11366477',.6);
  }
  path(front);c.closePath();fill(grad(-r+hoverX*24,-r*.8,r+hoverX*24,r*.85,face));line('#ffffffdd',1.4);
  c.scale(1,oblique);
  const ring=(r,col,width=1)=>{circle(0,0,r);line(col,width)};
  ring(r-17,'#ffffffdb',1.4);ring(r-19,'#164a8844');
  circle(0,0,r-24);fill(grad(-r*.52,-r*.7,r*.9,r*.7,face===blue?['#073380','#2175d8','#549df2','#1d68cd']:['#4c7aa4','#a9cce8','#d7ecfc','#769fc5']));
  ring(r-24,'#235387',1.5);ring(r-27,'#ffffff99');
  for(let i=0;i<6;i++){
   const u=Math.cos(a+tau*i/6)*r*.59,v=Math.sin(a+tau*i/6)*r*.59,hr=r*.145;
   circle(u,v,hr+1);line('#e3f5ff',2);
   circle(u,v,hr);fill(grad(u-hr,v,u+hr,v,edge));
   c.save();c.clip();circle(u,v+hr*.82,hr);fill('#0b2851');c.restore();
  }
  if(sweep>0&&sweep<1){
   c.save();circle(0,0,r-17);c.clip();
   const at=glint-x;
   const light=grad(at-110,-35,at+110,35,['#adeeff00','#cdf5ff22','#ffffffac','#c0f2ff24','#cff3ff00']);
   c.fillStyle=light;c.fillRect(-r,-r,2*r,2*r);
   c.restore();
  }
  if(drop>.01||cap>.01){
   c.save();c.globalAlpha=clamp(drop+cap)*.65;circle(0,0,r*.345);fill('#0b2851');
   c.setLineDash([4,4]);path([[0,-r*.35],[0,-(drop*52+cap*40)]]);line(paper,1.3);c.restore();
  }
  function boss(rad,h,surface){
   const z=-h/oblique;
   path([[-rad,0],[-rad,z],[rad,z],[rad,0]]);
   c.arc(0,0,rad,0,Math.PI);fill(grad(-rad,0,rad,0,edge));
   c.translate(0,z);circle(0,0,rad);fill(grad(-rad,-rad,rad,rad,surface));line('#ebf9ff',1.5);
  }
  c.globalAlpha=1-drop;
  c.translate(0,-drop*(large?89:51));
  boss(r*.37,10,steel);ring(r*.30,'#4072a9',1.4);
  circle(0,0,r*.24);fill('#103966');
  c.globalAlpha=1-cap;
  c.translate(0,-cap*(large?69:43));
  boss(r*.255,12,steel);
  circle(0,0,r*.165);fill(grad(0,-r*.15,0,r*.17,['#051c3b','#376199','#112f52']));line('#f7fdff',1.3);
  c.restore();
 }
 c.save();c.clearRect(0,0,540,300);
 c.translate(hoverX*5,hoverY*3);
 const aura=c.createRadialGradient(308,135,0,308,135,233);
 aura.addColorStop(0,night?'#087bfa42':'#a0d8ff4d');aura.addColorStop(1,'#4ab4ff00');
 c.fillStyle=aura;c.fillRect(0,0,540,300);
 c.globalAlpha=.62;
 for(const [x,y,dir] of [[40,129,1],[54,237,1],[486,64,-1],[458,231,-1]]){
  const length=ease(160,850)*34;
  path([[x,y],[x+dir*length,y],[x+dir*length*1.45,y-15]]);line(ink,.75);
  circle(x,y,2);fill(paper);
 }
 c.globalAlpha=.6;
 for(const [x,y] of [[24,87],[83,272],[483,26],[503,209],[304,262],[292,34]]){
  path([[x-4,y],[x+4,y]]);line(ink,.8);path([[x,y-4],[x,y+4]]);line(ink,.8);
 }
 c.translate(hoverX*3,hoverY*2);
 c.globalAlpha=.35;c.setLineDash([9,3,2,3]);
 for(const p of [[[13,159],[520,159]],[[45,90],[530,90]],[[198,18],[198,295]],[[371.205,4],[371.205,240]]]){
  path(p);line(ink,.7)
 }
 c.setLineDash([]);c.globalAlpha=1;
 for(const [x,y,r] of [[198,208,155],[371,133,108]]){
  c.save();c.translate(x,y);c.scale(1,.6);const shadow=c.createRadialGradient(0,0,0,0,0,r);
  shadow.addColorStop(0,'#16448877');shadow.addColorStop(.7,'#19518f34');shadow.addColorStop(1,'#19518f00');
  circle(0,0,r);fill(shadow);c.restore();
 }
 gear(198+100*Math.sqrt(3),90,16,-Math.PI/6+Math.PI/16-phase*1.5,blue);
 gear(198,159,24,-Math.PI/6+phase,steel);
 c.font='600 12px monospace';c.fillStyle=ink;
 for(const [x,y,s,dir] of [[98,77,'Z24',-1],[449,144,'Z16',1]]){
  const px=x+dir*32,py=y+dir*32;
  c.globalAlpha=lock;
  const fold=clamp(trace*2),tail=clamp(trace*2-1);
  path([[x,y],[x+dir*32*fold,y+dir*32*fold],[x+dir*(32*fold+37*tail),y+dir*32*fold]]);line(ink,1.15);
  circle(x,y,2.5);fill(ink);
  if(lock<1){circle(x,y,3+11*lock);c.globalAlpha=1-lock;line(paper,1.15)}
  c.globalAlpha=tail;c.fillText(s,dir===1?px+11:px-32,py-6);
 }
 c.restore();
}
const hero=$('.lmHome .heroGrid');
if(hero){
 const panel=hero.querySelector('.panel.glass'),intro=hero.firstElementChild,stats=hero.querySelector('.stats');
 if(panel&&intro&&stats){
  const art=document.createElement('canvas');
  art.className='lmDrawing';art.width=1080;art.height=600;art.setAttribute('aria-hidden','true');
  const ctx=art.getContext('2d');
  if(ctx){
   intro.classList.add('lmIntro');
   const label=intro.querySelector('.heroSchoolV18'),tag=intro.querySelector('.heroCommunityV18');
   if(label&&tag){label.textContent=label.textContent+' · '+tag.textContent;tag.remove()}
   const copy=intro.querySelector('p');
   if(copy)copy.textContent='记录项目进展，分享实验成果，与团队一起协作。';
   panel.querySelector('.labHero')?.remove();
   panel.setAttribute('role','group');panel.setAttribute('aria-label','实验室运行概览');
   hero.insertBefore(art,panel);
   hero.classList.add('lmUnified');
   const marks=['projects','check','clock','members'];
   stats.querySelectorAll('.stat').forEach((item,i)=>item.insertAdjacentHTML('afterbegin',icon(marks[i],21)));
   let angle=0,frame=0,visible=true,prev=0,elapsed=enabled()?0:2600;
   let gazeX=0,gazeY=0,aimX=0,aimY=0;
   const splash=$('#startupSplash');
   let covered=!!splash?.isConnected&&!splash.matches('.startupSplashSkip,.isLeaving,[hidden]');
   if(covered){
    root.dataset.lmCover='';
    const uncover=()=>{
     if(!covered)return;
     covered=false;delete root.dataset.lmCover;
     observer.disconnect();clearTimeout(fallback);refresh();
    };
    const observer=new MutationObserver(()=>{
     if(!splash.isConnected||splash.matches('.startupSplashSkip,.isLeaving,[hidden]'))uncover();
    });
    observer.observe(splash.parentNode,{childList:true});
    observer.observe(splash,{attributes:true,attributeFilter:['class','hidden']});
    const fallback=setTimeout(uncover,5000);
   }
   if(matchMedia('(hover:hover) and (pointer:fine)').matches){
    hero.addEventListener('pointermove',event=>{
     if(!enabled()||!visible)return;
     const bounds=hero.getBoundingClientRect();
     aimX=(event.clientX-bounds.left)/bounds.width*2-1;
     aimY=(event.clientY-bounds.top)/bounds.height*2-1;
    },{passive:true});
    hero.addEventListener('pointerleave',()=>{aimX=aimY=0});
   }
   function paint(){drawAssembly(ctx,angle+.45*(1-Math.max(0,1-elapsed/1340)**3),root.dataset.theme==='dark',elapsed,gazeX,gazeY)}
   function fit(){
    const width=Math.min(1080,Math.max(324,Math.round((art.clientWidth||500)*Math.min(2,window.devicePixelRatio||1))));
    if(art.width!==width){art.width=width;art.height=Math.round(width*300/540)}
    ctx.setTransform(art.width/540,0,0,art.height/300,0,0);paint();
   }
   function tick(now){
    if(!prev)prev=now;
    const moving=Math.abs(aimX-gazeX)+Math.abs(aimY-gazeY)>.015;
    if(now-prev>=(elapsed<2300||moving?16:39)){
     const dt=Math.min(80,now-prev);
     elapsed+=dt;angle=(angle+dt*Math.PI/15000)%(20*Math.PI);
     const follow=1-Math.exp(-dt/135);
     gazeX+=(aimX-gazeX)*follow;gazeY+=(aimY-gazeY)*follow;
     prev=now;paint();
    }
    frame=requestAnimationFrame(tick);
   }
   function refresh(){
    cancelAnimationFrame(frame);prev=0;
    if(!visible||document.hidden||covered)return;
    if(!enabled()){elapsed=2600;gazeX=gazeY=aimX=aimY=0}
    fit();if(enabled())frame=requestAnimationFrame(tick);
   }
   if(window.IntersectionObserver)new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;refresh()}).observe(art);
   if(window.ResizeObserver)new ResizeObserver(fit).observe(art);
   new MutationObserver(paint).observe(root,{attributes:true,attributeFilter:['data-theme']});
   document.addEventListener('visibilitychange',refresh);
   reduce.addEventListener?.('change',refresh);
   refresh();
  }
 }
}
const home=$('.lmHome'),news=$('#announcementSection'),tools=$('.lmHome .moduleGrid')?.closest('section');
if(home&&news&&tools&&home.contains(news)&&home.contains(tools)){
 const row=document.createElement('div');row.className='wrap lmLower';
 news.before(row);row.append(news,tools);
}
for(const group of document.querySelectorAll('.adminDashGrid,#adminView>.stats')){
 group.querySelectorAll('.adminDashCard,.stat').forEach((card,i)=>{
  const names=group.classList.contains('adminDashGrid')?['profile','members','check','clock']:['members','profile','space','works','check'];
  if(names[i])card.insertAdjacentHTML('afterbegin',icon(names[i],19));
 });
}
function pop(el){
 if(!enabled()||!el.animate)return;
 el.animate([{scale:'1'},{scale:'1.16',offset:.38},{scale:'.97',offset:.75},{scale:'1'}],{duration:380,easing:'ease-out'});
}
const clickable='.adminActionCard,.adminLink,.btn,.spaceLike,.spaceCommentToggle,.homeWorkItem,.moduleCard,.uxBottomNav a,.nav>a';
// A finger sliding over a link is usually scrolling. Wait for a short tap before drawing ink.
let touch=null,layer=null;
function clearInk(){
 touch=null;
 if(layer){layer.remove();layer=null}
}
function ripple(el,x,y){
 if(!el||!enabled()||el.matches(':disabled,[aria-disabled=true]')||!el.animate||!el.isConnected)return;
 if(el.closest('dialog[open]')){el.animate([{opacity:.72},{opacity:1}],{duration:180});return}
 const r=el.getBoundingClientRect();
 if(!r.width||!r.height||x<r.left||x>r.right||y<r.top||y>r.bottom)return;
 const size=2*Math.hypot(Math.max(x-r.left,r.right-x),Math.max(y-r.top,r.bottom-y));
 const clip=document.createElement('span'),pulse=document.createElement('span');
 clip.className='lmInk';clip.setAttribute('aria-hidden','true');
 Object.assign(clip.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px',borderRadius:getComputedStyle(el).borderRadius});
 Object.assign(pulse.style,{left:x-r.left-size/2+'px',top:y-r.top-size/2+'px',width:size+'px',height:size+'px',background:el.matches('.pri')?'#fff':'#549dff'});
 clip.append(pulse);document.body.append(clip);layer=clip;
 const wave=pulse.animate([{opacity:.28,transform:'scale(.025)'},{opacity:0,transform:'scale(1)'}],{duration:335,easing:'cubic-bezier(.2,.66,.28,1)'});
 wave.onfinish=wave.oncancel=()=>{clip.remove();if(layer===clip)layer=null};
}
document.addEventListener('pointerdown',e=>{
 clearInk();
 if(!e.isPrimary||e.button!==0||!enabled())return;
 const el=e.target.closest(clickable);if(!el)return;
 if(e.pointerType==='touch'){touch={id:e.pointerId,el,x:e.clientX,y:e.clientY,at:e.timeStamp};return}
 ripple(el,e.clientX,e.clientY);
},{passive:true});
const moved=e=>Math.hypot(e.clientX-touch.x,e.clientY-touch.y)>9;
document.addEventListener('pointermove',e=>{
 if(touch&&touch.id===e.pointerId&&moved(e))touch=null;
},{passive:true});
document.addEventListener('pointerup',e=>{
 if(!touch||touch.id!==e.pointerId)return;
 if(!moved(e)&&e.timeStamp-touch.at<550)ripple(touch.el,e.clientX,e.clientY);
 touch=null;
},{passive:true});
document.addEventListener('pointercancel',clearInk,{passive:true});
document.addEventListener('scroll',clearInk,{capture:true,passive:true});
window.addEventListener?.('pagehide',clearInk);
document.addEventListener('click',e=>{
 const like=e.target.closest('.spaceLike');
 if(!like||like.disabled||like.classList.contains('isLiked')||!enabled())return;
 const obs=new MutationObserver(()=>{
  if(like.classList.contains('isLiked')){obs.disconnect();clearTimeout(expire);pop(like)}
  else if(!like.disabled){obs.disconnect();clearTimeout(expire)}
 });
 obs.observe(like,{attributes:true,attributeFilter:['class','disabled']});
 const expire=setTimeout(()=>obs.disconnect(),10000);
},true);
const nav=$('.siteHeader .nav');
if(nav){
 const bar=document.createElement('span');bar.className='lmUnderline';bar.setAttribute('aria-hidden','true');nav.append(bar);
 function target(el){
  if(!el||!el.offsetWidth){bar.style.opacity='0';return}
  const r=el.getBoundingClientRect(),p=nav.getBoundingClientRect();
  bar.style.width=Math.max(16,r.width-22)+'px';
  bar.style.transform='translateX('+(r.left-p.left+nav.scrollLeft+11)+'px)';
  bar.style.opacity='1';
 }
 const reset=()=>target(nav.querySelector(':scope > a:focus-visible, summary:focus-visible')||nav.querySelector(':scope > a.active, .uxMoreHasActive summary'));
 for(const el of nav.querySelectorAll(':scope > a,summary')){
  el.addEventListener('pointerenter',()=>target(el));
  el.addEventListener('focus',()=>target(el));
 }
 nav.addEventListener('pointerleave',reset);nav.addEventListener('focusout',()=>queueMicrotask(reset));
 if(window.ResizeObserver)new ResizeObserver(reset).observe(nav);
 window.addEventListener("resize",reset,{passive:true});
 reset();
}
const theme=$('#themeToggle');
// Reuse the platform's existing theme control and listener at both breakpoints.
const phone=matchMedia('(max-width:720px)');
if(nav&&theme&&theme.closest('.acct')){
 const homeSlot=theme.parentNode,next=theme.nextSibling;
 const more=nav.querySelector('.uxNavMore');
 const placeTheme=()=>{
  const slot=phone.matches?nav:homeSlot;
  if(theme.parentNode===slot)return;
  const before=phone.matches?more:next;
  slot.insertBefore(theme,before?.parentNode===slot?before:null);
 };
 placeTheme();phone.addEventListener?.('change',placeTheme);
}
const bottom=$('.uxBottomNav');
if(bottom){
 const viewport=window.visualViewport;
 if(viewport){
  let pending=0;
  const adjust=()=>{
   pending=0;
   const field=document.activeElement;
   const editing=field?.matches('input:not([type=checkbox],[type=radio],[type=button],[type=submit],[type=file],[type=range],[type=hidden],[type=reset]),textarea,[contenteditable=true]');
   const keyboard=!!(editing&&phone.matches&&Math.abs(viewport.scale-1)<.05&&innerHeight-viewport.height>120);
   document.body.classList.toggle('lmTyping',keyboard);
   if(keyboard)root.style.setProperty('--lm-visible-height',Math.round(viewport.height)+'px');
   else root.style.removeProperty('--lm-visible-height');
  };
  const schedule=()=>{if(!pending)pending=requestAnimationFrame(adjust)};
  viewport.addEventListener('resize',schedule,{passive:true});
  document.addEventListener('focusin',schedule);document.addEventListener('focusout',schedule);
  phone.addEventListener?.('change',schedule);
  window.addEventListener('pageshow',schedule);
 }
 window.addEventListener('pageshow',()=>{
  bottom.removeAttribute('aria-busy');
  bottom.querySelectorAll('.uxBottomNavigating').forEach(link=>link.classList.remove('uxBottomNavigating'));
 });
}
if(theme?.onclick && document.startViewTransition){
 const apply=theme.onclick;
 let generation=0;
 theme.onclick=function(e){
  if(!enabled())return apply.call(this,e);
  const version=++generation;
  const r=this.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
  const radius=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
  const origin='px at '+x+'px '+y+'px)';
  root.style.setProperty('--lm-begin','circle(0'+origin);
  root.style.setProperty('--lm-end','circle('+Math.ceil(radius)+origin);
  root.classList.add('lmSwitch');
  let applied=false;
  const update=()=>{if(!applied){applied=true;apply.call(this,e)}};
  try{
   const transition=document.startViewTransition(update);
   transition.ready.catch(()=>{});
   transition.finished.finally(()=>{if(version===generation)root.classList.remove('lmSwitch')}).catch(()=>{});
  }catch{root.classList.remove('lmSwitch');update()}
 };
}
// Presentation changes stay inside existing authorized containers.
const actionIcons={drawerAnnouncementForm:'messages',drawerAnnouncementManage:'exams',drawerResourceShareForm:'space',drawerLabFileForm:'files',drawerWorkForm:'works',drawerExamForm:'progress',drawerTutorialForm:'tutorials',drawerSubmissions:'submit'};
for(const a of document.querySelectorAll('[data-admin-drawer]')){
 const spot=a.querySelector('.adminActionIcon'),name=actionIcons[a.dataset.adminDrawer];
 if(name&&spot)spot.innerHTML=icon(name);
}
for(const el of document.querySelectorAll('#resultCount,#projectSearchMeta,.adminDashCard b,#adminView .stats b,.heroGrid .stats b')){
 let last=el.textContent;
 new MutationObserver(()=>{
  if(el.textContent===last)return;
  last=el.textContent;
  if(enabled()&&el.animate){
   const number=el.tagName==='B'&&/^\d+$/.test(last.trim());
   el.animate(number?[{opacity:.55,translate:'0 7px',scale:'.96'},{opacity:1,translate:'0 -1px',scale:'1.025',offset:.68},{translate:'0 0',scale:'1'}]:[{opacity:.6,translate:'0 3px'},{opacity:1,translate:'0 0'}],{duration:number?380:180,easing:'ease-out'});
  }
 }).observe(el,{subtree:true,characterData:true,childList:true});
}
const deck='.homeWorkItem,.moduleCard,.adminActionCard,.adminLink,.projectCardV2,.adminDashCard,#adminView .stats .stat';
if(matchMedia('(hover:hover) and (pointer:fine)').matches){
 let frame=0;
 document.addEventListener('pointermove',e=>{
  if(frame||!enabled())return;
  const card=e.target.closest(deck);if(!card)return;
  frame=requestAnimationFrame(()=>{
   frame=0;const r=card.getBoundingClientRect();
   card.style.setProperty('--lx',(e.clientX-r.left)+'px');
   card.style.setProperty('--ly',(e.clientY-r.top)+'px');
  });
 },{passive:true});
}
if('IntersectionObserver' in window){
 const reveal=new IntersectionObserver(entries=>{
  let i=0;
  for(const entry of entries){
   if(!entry.isIntersecting)continue;
   const el=entry.target;reveal.unobserve(el);
   if(enabled()&&el.animate)el.animate([{opacity:.42,translate:'0 12px'},{opacity:1,translate:'0 0'}],{duration:380,delay:Math.min(i++,5)*46,fill:'backwards',easing:'cubic-bezier(.18,.85,.28,1)'});
  }
 },{threshold:.06});
 document.querySelectorAll('.moduleCard,.adminActionCard,.adminDashCard,#adminView .stats .stat,.adminLink').forEach(el=>reveal.observe(el));
}

})();
