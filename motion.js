/* JUST Lab • optional UI enhancement. Loaded once after renderChrome. */
(()=>{
'use strict';
const root=document.documentElement, $=s=>document.querySelector(s);
if(root.hasAttribute('data-lab-motion'))return;
root.dataset.labMotion='on';
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const enabled=()=>!reduce.matches && root.dataset.labMotion==='on';
const icons={
 bell:'M5 10a7 7 0 0 1 14 0v3l2 4H3l2-4ZM10 20q2 2 4 0',
 lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3',
 settings:'M4 6h5m4 0h7M4 18h9m4 0h3M4 12h1m4 0h11M13 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0M9 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0M17 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
 logout:'M10 4H4v16h6M9 12h12m-4-4 4 4-4 4',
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
  shortcut(exams,'exams','试卷任务','查看任务和截止时间');
  shortcut(browse,'files','资料库','查找共享文件');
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
 const destination=a.pathname.split('/').filter(Boolean).pop() || 'home';
 const key=a.dataset.uxBottomTab || destination.replace(/\.html$/i,'');
 if(Object.prototype.hasOwnProperty.call(icons,key))el.innerHTML=icon(key);
}
const search=$('.globalSearchIcon');
if(search)search.innerHTML=icon('search',18);

// Preserve the notification badge, visibility and existing account handlers.
const bell=$('#notifyOpen');
if(bell?.firstChild?.nodeType===3){
 bell.firstChild.remove();
 bell.insertAdjacentHTML('afterbegin',icon('bell',19));
}
for(const [selector,name] of [
 ['#accountMenuPanel a[href*="profile.html"]','profile'],
 ['#accountMenuAdmin','settings'],
 ['#accountMenuPassword','lock'],
 ['#accountMenuLogout','logout']
]){
 const item=$(selector);
 if(!item)continue;
 item.textContent=item.textContent.split('　').pop().trim();
 item.insertAdjacentHTML('afterbegin',icon(name,17));
}
const launch=$('.homeHeroActions .btn.pri');
launch?.insertAdjacentHTML('beforeend',icon('arrow',18));
// A shared module and pressure angle define both involutes in the unprojected plane.
const gearModule=10,driverTeeth=24,pinionTeeth=16;
function toothLoop(count){
 const pressure=Math.PI/8,pitch=gearModule*count/2,step=Math.PI*2/count;
 const base=pitch*Math.cos(pressure),root=pitch-1.25*gearModule,tip=pitch+.96*gearModule;
 // Small visual backlash leaves room for both antialiased outlines at phone scale.
 const half=step/4-.88/pitch,inv=t=>Math.tan(t)-t;
 const widthAt=r=>half+inv(pressure)-inv(Math.acos(base/r));
 const flank=[],points=[];
 for(let j=0;j<=5;j++){
  const r=base+(tip-base)*(j/5)**1.35;
  flank.push([r,widthAt(r)]);
 }
 const add=(r,t)=>points.push([r*Math.cos(t),r*Math.sin(t)]);
 for(let i=0;i<count;i++){
  const a=i*step,foot=flank[0][1],blend=Math.min(.015,(base-root)*.35/pitch);
  add(root,a-step/2);
  add(root,a-foot-blend);
  add(root+(base-root)*.22,a-foot-blend*.26);
  for(const [r,w] of flank)add(r,a-w);
  add(tip,a);
  for(let j=flank.length-1;j>=0;j--)add(flank[j][0],a+flank[j][1]);
  add(root+(base-root)*.22,a+foot+blend*.26);
  add(root,a+foot+blend);
 }
 return points;
}
const toothLoops=new Map([driverTeeth,pinionTeeth].map(n=>[n,toothLoop(n)]));
function drawAssembly(c,phase,night=false,time=3000,hoverX=0,hoverY=0){
 const clamp=x=>Math.min(1,Math.max(0,x));
 const ease=(start,len)=>{const k=clamp((time-start)/len);return k*k*(3-2*k)};
 const tau=Math.PI*2, tilt=.968+.012*hoverY-.125*(1-ease(100,1450));
 const heading=-Math.PI/11, size=.93;
 const blue=night?'#88dfff':'#1063c5',lineColor=night?'#79b9f0':'#346aa9';
 const flash=ease(180,1330), scan=-15+flash*580;
 // The initial drawing sweep settles into a slower reflection every twelve seconds.
 const sheen=((time+8500)%12000)/1800;
 const g=(x,y,X,Y,colors)=>{
  const gr=c.createLinearGradient(x,y,X,Y);
  colors.forEach((t,i)=>gr.addColorStop(i/(colors.length-1),t));
  return gr;
 };
 const path=pts=>{c.beginPath();for(const [x,y] of pts)c.lineTo(x,y)};
 const stroke=(v,w=1)=>{c.strokeStyle=v;c.lineWidth=w;c.stroke()};
 const fill=v=>{c.fillStyle=v;c.fill()};
 const circle=(x,y,r)=>{c.beginPath();c.arc(x,y,r,0,tau)};
 const steel=['#487196','#d5eafa','#fbfdff','#83aacb','#d7ebfb','#f9fcff','#567eaa'];
 const cobalt=['#073168','#3e9aff','#116de4','#104aa1','#0c367a','#2279ed','#103e82'];
 const dark=['#0b2450','#34577f','#83adcc','#18335a','#071f43','#3b5a7f'];
 const edge=['#061832','#2b5583','#93c4ec','#e9f6ff','#5786ba','#143a67','#081b39'];
 // Project the centre displacement with exactly the same tilt as the tooth loops.
 const spacing=gearModule*(driverTeeth+pinionTeeth)/2;
 const follower=heading+Math.PI+Math.PI/pinionTeeth-phase*driverTeeth/pinionTeeth;
 const hubs=[[166,161,driverTeeth,heading+phase],
  [166+spacing*Math.cos(heading),161+tilt*spacing*Math.sin(heading),pinionTeeth,follower]];
 const meshes=hubs.map(([x,y,n,a])=>{
  const cs=Math.cos(a),sn=Math.sin(a);
  const outline=toothLoops.get(n).map(([u,v])=>[u*cs-v*sn,u*sn+v*cs]);
  return [x,y,n,a,outline];
 });
 const tick=(x,y,n)=>{
  const r=n*5+22,dir=n===24?1:-1;
  c.save();c.translate(x,y);c.scale(1,tilt);
  c.globalAlpha=.51;
  c.beginPath();
  for(let i=0;i<96;i++){
   const t=tau*i/96,l=i%8?3:8,cs=Math.cos(t),sn=Math.sin(t);
   if(cs*dir>.68)continue;
   c.moveTo(r*cs,r*sn);c.lineTo((r+l)*cs,(r+l)*sn);
  }
  stroke(lineColor,.82);
  c.beginPath();c.arc(0,0,r-3,dir>0?.86:Math.PI+.86,dir>0?tau-.86:Math.PI+tau-.86);stroke(lineColor,.65);
  const a=phase*dir+1.4;
  c.globalAlpha=.88;
  for(const t of [a,a+Math.PI]){
   c.beginPath();c.arc(0,0,r-3,t-.59,t);stroke(blue,2);
   circle((r-3)*Math.cos(t),(r-3)*Math.sin(t),3);fill(blue);stroke('#d9f6ff',1);
  }
  c.restore();
 };
 function wheel(x,y,n,a,outline,wire,sideOnly=false){
  const big=n===driverTeeth,r=n*gearModule/2,d=7+(1-ease(50,1350))*6;
  const top=big?cobalt:steel;
  c.save();c.translate(x,y);c.scale(1,tilt);c.lineJoin='round';
  const gradient=(rad,palette)=>g(-rad,-rad*.75+hoverX*15,rad,rad*.69,palette);
  const disk=(rad,color,outline,w=1)=>{
   circle(0,0,rad);if(!wire)fill(color);stroke(wire?blue:outline,w);
  };
  const windowPath=(j,drop)=>{
   const b=a+tau*j/6,ax=Math.cos(b),ay=Math.sin(b);
   c.beginPath();
   if(big){
    c.arc(0,drop,86,b-.292,b+.292);
    c.quadraticCurveTo(89*Math.cos(b+.425),drop+89*Math.sin(b+.425),78*Math.cos(b+.425),drop+78*Math.sin(b+.425));
    c.arc(0,drop,50,b+.34,b-.34,true);
    c.lineTo(78*Math.cos(b-.425),drop+78*Math.sin(b-.425));
    c.quadraticCurveTo(89*Math.cos(b-.425),drop+89*Math.sin(b-.425),86*Math.cos(b-.292),drop+86*Math.sin(b-.292));
   }else c.arc(ax*45,ay*45+drop,9.6,0,tau);
   c.closePath();
  };
  if(sideOnly){
   c.save();c.translate(0,d);path(outline);c.closePath();fill('#061e45');stroke('#0b2652');c.restore();
   for(let i=0;i<outline.length;i++){
    const [u,v]=outline[i],[s,t]=outline[(i+1)%outline.length];
    if(u<s)continue;
    const k=Math.round((1+(.32*(u-s)-.86*(t-v))/Math.hypot(t-v,u-s))*3);
    path([[u,v],[s,t],[s,t+d],[u,v+d]]);c.closePath();
    const color=big?['#02193d','#06234d','#03337a','#074095','#1553a7','#276ed2','#438eea'][k]:dark[Math.min(k,5)];
    fill(color);stroke(color,.65);
   }
   c.restore();return;
  }
  path(outline);c.closePath();
  if(!wire)fill(gradient(r,top));
  stroke(wire?blue:big?'#9bceff':'#6087a9',.84);
  if(!wire){
   c.save();c.scale(.984,.984);path(outline);c.closePath();stroke(big?'#4299ff':'#ffffff',1.3);c.restore();
  }
  disk(r-16,gradient(r,big?dark:edge),'#c2e5ff',1.3);
  disk(r-19,gradient(r,big?['#144a9e','#287efa','#0a469c','#062555']:steel),'#163865',.85);
  if(!wire){
   for(let i=0;i<4;i++){circle(0,0,r-21-i*1.55);stroke('#f7fcff55',.55)}
  }
  for(let j=0;j<6;j++){
   windowPath(j,0);
   if(wire){stroke(blue,1.2);continue}
   const metal=gradient(r,edge);
   c.save();c.clip();fill(metal);windowPath(j,d);
   fill(big?(night?'#12345a':'#b5d8f5'):'#244567');stroke('#061b3d55',1.2);
   c.restore();windowPath(j,0);stroke(big?'#98d5ff':'#f8fdff',1.6);
  }
  const b=r*.34,drop=1-ease(big?490:950,720);
  c.translate(0,-drop*23);
  disk(b,gradient(b,dark),'#78b7ee',1.6);
  c.translate(0,-4);
  disk(b-1,gradient(b,steel),'#f5fbff',1.1);
  disk(b*.79,gradient(b,edge),'#345777');
  disk(b*.69,gradient(b,steel),'#fff');
  disk(b*.50,gradient(b*.45,dark),'#0a2c58');
  disk(b*.39,'#0b2445','#91bce0',.9);
  if(!wire){
   c.save();c.rotate(a);
   for(let j=0;j<6;j++){
    c.rotate(tau/6);circle(b*.89,0,b*.045);fill('#294d76');stroke('#fff',.5);
   }
   c.restore();
  }
  if(!wire&&sheen<1){
   c.save();
   path(outline);c.closePath();c.clip();
   const light=sheen*730-112-x;
   c.fillStyle=g(light-85,-34,light+85,34,['#b8edff00','#dbf3ff24','#ffffff75','#d6faff25','#dafaff00']);
   c.fillRect(-r-10,-r-10,2*r+20,2*r+20);c.restore();
  }
  c.restore();
 }
 c.save();c.clearRect(0,0,540,300);
 c.translate(18+hoverX*4,2+hoverY*2);c.scale(size,size);
 c.save();c.globalAlpha=.4;
 c.setLineDash([10,4,2,4]);
 for(const [x,y] of hubs){
  path([[1,y],[540,y]]);stroke(lineColor,.75);
  path([[x,-3],[x,325]]);stroke(lineColor,.75);
 }
 c.restore();
 for(const p of hubs)tick(...p);
 c.translate(hoverX*4,hoverY*3);
 if(flash<1){
  c.save();c.beginPath();c.rect(scan,-20,600,360);c.clip();
  for(const p of meshes)wheel(...p,true);
  c.restore();
 }
 if(flash>0){
  c.save();if(flash<1){c.beginPath();c.rect(-30,-20,scan+30,360);c.clip()}
  for(const [x,y,n] of hubs){
   c.save();c.translate(x+3,y+18);c.scale(1,tilt);
   const r=n*5+24,shadow=c.createRadialGradient(0,0,5,0,0,r);
   shadow.addColorStop(0,'#022664ab');shadow.addColorStop(.7,'#0e397456');shadow.addColorStop(1,'#16499100');
   circle(0,0,r);fill(shadow);c.restore();
  }
  // Both wheels share one top plane. Neither rim may cover the other face.
  for(const p of meshes)wheel(...p,false,true);
  for(const p of meshes)wheel(...p,false);
  c.restore();
 }
 c.translate(-hoverX*4,-hoverY*3);
 if(flash>0&&flash<1){
  c.fillStyle=g(scan-64,0,scan+15,0,['#79cbff00','#60cdff35','#afffff88','#62cdff00']);c.fillRect(scan-64,0,80,323);
  path([[scan,4],[scan,318]]);stroke(g(0,4,0,318,['#39beff00','#22baff','#ecffff','#1cb4ff','#39beff00']),2);
 }
 c.font='600 13px monospace';
 for(const [x,y,dir,label] of [[79,75,-1,'Z24'],[423,159,1,'Z16']]){
  const k=ease(dir<0?660:1040,590),fold=clamp(k*2),end=clamp(k*2-1);
  c.globalAlpha=fold;
  path([[x,y],[x+dir*34*fold,y+dir*34*fold],[x+dir*(34*fold+41*end),y+dir*34*fold]]);stroke(lineColor,1.2);
  circle(x,y,3);fill(blue);stroke('#dbf4ff',1);
  c.globalAlpha=end;c.fillStyle=blue;c.fillText(label,dir<0?x-68:x+46,y+dir*34-7);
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
    if(now-prev>=(elapsed<1800||moving?16:39)){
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
 const heading=tools.querySelector('.head h2');
 if(heading)heading.textContent='更多入口';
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
const clickable='.accountMenuItem,.globalSearchItem,.adminActionCard,.adminLink,.btn,.spaceLike,.spaceCommentToggle,.homeWorkItem,.moduleCard,.uxBottomNav a,.nav>a';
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
 if(window.ResizeObserver){
  const resize=new ResizeObserver(reset);
  resize.observe(nav);
  for(const item of nav.querySelectorAll(':scope > a,summary'))resize.observe(item);
 }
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
 const enter='.announcementList,.announcementList>.announcement,progress.projectCompletionBar[value]';
 const revealed=new WeakSet();
 const reveal=new IntersectionObserver(entries=>{
  let i=0;
  for(const entry of entries){
   if(!entry.isIntersecting)continue;
   const el=entry.target;reveal.unobserve(el);
   if(!enabled()||revealed.has(el))continue;
   revealed.add(el);
   if(el.matches(enter)){el.classList.add('lmInView');continue}
   if(el.animate)el.animate([{opacity:.42,translate:'0 12px'},{opacity:1,translate:'0 0'}],{duration:380,delay:Math.min(i++,5)*46,fill:'backwards',easing:'cubic-bezier(.18,.85,.28,1)'});
  }
 },{threshold:.06});
 document.querySelectorAll('.moduleCard,.adminActionCard,.adminDashCard,#adminView .stats .stat,.adminLink').forEach(el=>reveal.observe(el));
 // The platform inserts the feed and progress rows after the initial page is ready.
 for(const host of document.querySelectorAll('#announcementList,#projectGrid')){
  const track=(node,added)=>{
   if(node.nodeType!==1)return;
   const visit=el=>{
    if(added){if(!revealed.has(el))reveal.observe(el)}
    else reveal.unobserve(el);
   };
   if(node.matches(enter)||(!added&&node.matches('.announcement')))visit(node);
   node.querySelectorAll(enter).forEach(visit);
  };
  track(host,true);
  new MutationObserver(records=>{
   for(const row of records){
    row.removedNodes.forEach(n=>track(n,false));
    row.addedNodes.forEach(n=>track(n,true));
   }
  }).observe(host,{childList:true,subtree:true});
 }
}

})();
