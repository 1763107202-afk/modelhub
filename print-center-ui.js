
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const printer='<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 15h12v6H6zM18 12h1"/></svg>';
let serial=0;
export async function mountPrintCenter(root,api,userId){
 if(!root)return;const token=++serial,alive=()=>token===serial;root.onclick=null;root.replaceChildren();
 if(!userId){root.innerHTML='<p class="notice">请先登录实验室成员账号。 <button class="btn sec" type="button" id="pcLogin">登录</button></p>';root.querySelector("#pcLogin").onclick=()=>document.querySelector("#authOpen")?.click();return;}
 let status=null,members=[],busy=false,search="";
 const $=s=>root.querySelector(s);
 const loadStatus=async()=>{const r=await api.rpc("lab_print_status");if(r.error)throw r.error;return r.data;};
 const loadMembers=async()=>{const r=await api.rpc("lab_print_members");if(r.error)throw r.error;return r.data;};
 function list(){
  const el=$("#pcMembers");if(!el)return;
  const term=search.trim().toLowerCase(),shown=members.filter(m=>!term||String(m.name+" "+m.major).toLowerCase().includes(term));
  el.innerHTML=shown.length?shown.map(m=>'<div class="pc-permission"><div><b>'+esc(m.name)+'</b><small>'+esc(m.major||"实验室成员")+'</small></div>'+(m.supervisor?'<span class="pc-granted">主管理员 · 固定权限</span>':'<div class="pc-toolbar"><span class="'+(m.allowed?"pc-granted":"pc-muted")+'">'+(m.allowed?"已授权":"未授权")+'</span><button class="btn '+(m.allowed?"ghost":"sec")+'" data-member="'+esc(m.id)+'" data-allow="'+String(!m.allowed)+'" type="button" '+(busy?"disabled":"")+'>'+(m.allowed?"撤销":"授权")+'</button></div>')+'</div>').join(""):'<div class="pc-empty">没有匹配成员</div>';
  $("#pcPermissionCount").textContent=members.filter(x=>x.allowed).length+" 人拥有打印权限";
 }
 function render(){
  if(!alive())return;
  root.innerHTML='<section class="pc-panel pc-device"><div class="pc-device-info"><div class="pc-icon">'+printer+'</div><div><h2>实验室打印机</h2><p class="pc-muted">独立打印主机 · 尚待接入</p></div></div><span class="pc-state">暂未接通</span><button class="btn sec" id="pcRefresh" type="button">刷新状态</button></section><div class="pc-layout"><section class="pc-panel"><div class="pc-head"><div><h2>提交打印</h2><p class="pc-muted">'+(status.authorized?"已拥有打印权限":"当前账号未获打印授权")+'</p></div></div><div class="pc-upload" aria-disabled="true">'+printer+'<strong>上传打印文件</strong><p class="pc-muted">主机接入后开放文件提交</p><button class="btn sec" disabled type="button">选择文件</button></div><div class="pc-fields"><label>纸张<select disabled><option>A4</option></select></label><label>份数<input type="number" value="1" min="1" disabled></label><label>打印方式<select disabled><option>单面</option><option>双面</option></select></label><label>色彩<select disabled><option>黑白</option><option>彩色</option></select></label></div><div class="pc-notice">打印服务器正在准备中。暂不接收文件，也不会创建打印任务。实际可选设置将在连接打印机后确认。</div><button class="btn pri" disabled type="button">提交打印</button></section><section class="pc-panel"><h2 style="margin-top:0;font-size:19px">使用说明</h2><ol class="pc-rules"><li>主管理员为指定成员开启打印权限。</li><li>正式启用后，在实验室内通过授权账号提交文件。</li><li>打印主机自动领取任务并调用打印机。</li><li>完成后清理云端、打印主机和打印队列中的文件，仅保留文字记录。</li></ol><p class="pc-muted">上述自动打印与文件清理流程须在主机接通后验证。本页目前仅开放权限管理。</p></section></div><section class="pc-panel pc-history"><div class="pc-head"><div><h2>我的打印记录</h2><p class="pc-muted">后续仅记录提交人、时间、打印设置、结果及清理状态</p></div></div><div class="pc-empty">暂无打印记录 · 打印服务尚未启用</div></section>'+(status.supervisor?'<section class="pc-panel pc-admin"><div class="pc-head"><div><h2>打印权限管理</h2><p class="pc-muted">仅主管理员可以授权或撤销成员的打印权限</p></div><span class="pc-muted" id="pcPermissionCount"></span></div><input class="pc-search" type="search" id="pcSearch" maxlength="100" autocomplete="off" placeholder="搜索成员姓名或专业" aria-label="搜索成员"><p class="pc-status" id="pcMessage" role="status"></p><div class="pc-memberlist" id="pcMembers"></div></section>':"");
  $("#pcRefresh").onclick=()=>{if(!busy)void refresh()};
  if(status.supervisor){$("#pcSearch").value=search;$("#pcSearch").oninput=e=>{search=e.target.value;list()};list();}
 }
 async function refresh(){
  if(busy||!alive())return;busy=true;
  try{const s=await loadStatus();if(!alive())return;status=s;members=s.supervisor?await loadMembers():[];if(!alive())return;busy=false;render();}
  catch(e){if(!alive())return;root.replaceChildren();const p=document.createElement("p");p.className="notice";p.textContent="打印中心读取失败："+(e.message||e)+"，请刷新页面重试。";root.append(p);}
  finally{busy=false;}
 }
 root.onclick=async e=>{
  const b=e.target.closest("[data-member]");if(!b||!status?.supervisor||busy||!alive())return;
  busy=true;list();const m=$("#pcMessage");m.textContent="正在保存权限…";m.classList.remove("pc-error");
  try{const r=await api.rpc("lab_print_set_permission",{p_user_id:b.dataset.member,p_allowed:b.dataset.allow==="true"});if(r.error)throw r.error;if(!r.data?.ok)throw Error("未确认授权结果");if(!alive())return;members=await loadMembers();if(!alive())return;m.textContent="权限已更新";}
  catch(err){if(alive()){m.textContent=err.message||String(err);m.classList.add("pc-error")}}
  finally{busy=false;if(alive())list()}
 };
 await refresh();
}
