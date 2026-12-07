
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
  const live=!!status.online,ready=!!status.queue_available;
  const stateLabel=live?(ready?"主机在线 · 队列可用":"主机在线 · 队列待检查"):(status.device_confirmed?"设备已接通 · 网站待联机":"暂未接通");
  const detail=live?(status.printer_label||"打印队列"):(status.paired?"等待打印主机心跳":"现场设备已接通，待配置网站连接");
  const last=status.last_seen_at?new Date(status.last_seen_at).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"}):"暂无";
  root.innerHTML='<section class="pc-panel pc-device"><div class="pc-device-info"><div class="pc-icon">'+printer+'</div><div><h2>实验室打印机</h2><p class="pc-muted">'+esc(detail)+'</p></div></div><span class="pc-state '+(live&&ready?"pc-online":"")+'">'+esc(stateLabel)+'</span><button class="btn sec" id="pcRefresh" type="button">刷新状态</button></section><div class="pc-layout"><section class="pc-panel"><div class="pc-head"><div><h2>提交打印</h2><p class="pc-muted">'+(status.authorized?"已拥有打印权限":"当前账号未获打印授权")+'</p></div></div><div class="pc-upload" aria-disabled="true">'+printer+'<strong>上传打印文件</strong><p class="pc-muted">完成网站联机及打印流程验收后开放</p><button class="btn sec" disabled type="button">选择文件</button></div><div class="pc-fields"><label>纸张<select disabled><option>A4</option></select></label><label>份数<input type="number" value="1" min="1" disabled></label><label>打印方式<select disabled><option>单面</option><option>双面</option></select></label><label>色彩<select disabled><option>黑白</option><option>彩色</option></select></label></div><div class="pc-notice">现场打印机已接通。网站暂不接收文件，待专用主机联机、任务队列及清理流程验证后启用。</div><button class="btn pri" disabled type="button">提交打印</button></section><section class="pc-panel"><h2 style="margin-top:0;font-size:19px">使用说明</h2><ol class="pc-rules"><li>主管理员为指定成员开启打印权限。</li><li>正式启用后，在实验室内通过授权账号提交文件。</li><li>打印主机自动领取任务并调用打印机。</li><li>完成后清理云端、打印主机和打印队列中的文件，仅保留文字记录。</li></ol><p class="pc-muted">上述自动打印与文件清理流程仍待验证；当前仅开放主机连接检测及权限管理。</p></section></div><section class="pc-panel pc-history"><div class="pc-head"><div><h2>我的打印记录</h2><p class="pc-muted">后续仅记录提交人、时间、打印设置、结果及清理状态</p></div></div><div class="pc-empty">暂无打印记录 · 打印服务尚未启用</div></section>'+(status.supervisor?'<section class="pc-panel pc-admin"><div class="pc-head"><div><h2>打印权限管理</h2><p class="pc-muted">仅主管理员可以授权或撤销成员的打印权限</p></div><span class="pc-muted" id="pcPermissionCount"></span></div><input class="pc-search" type="search" id="pcSearch" maxlength="100" autocomplete="off" placeholder="搜索成员姓名或专业" aria-label="搜索成员"><p class="pc-status" id="pcMessage" role="status"></p><div class="pc-memberlist" id="pcMembers"></div></section>':"");
  if(status.supervisor){
   const section=document.createElement("section");section.className="pc-panel pc-admin";
   section.innerHTML='<div class="pc-head"><div><h2>打印主机连接</h2><p class="pc-muted">专用打印主机凭据 · 仅主管理员可生成</p></div><button class="btn sec" id="pcPair" type="button">'+(status.paired?"重置连接凭据":"生成连接凭据")+'</button></div><p class="pc-muted">最近心跳：'+esc(last)+' · '+esc(status.host_label||"未收到主机信息")+'</p><p class="pc-muted">凭据仅显示一次，请在打印主机使用。重置后旧凭据立即失效。请勿转发给普通成员。<a href="https://github.com/1763107202-afk/modelhub/blob/main/tools/print-host/README.md" target="_blank" rel="noopener noreferrer"> 查看主机联机说明</a></p><p class="pc-status" id="pcPairMessage" role="status"></p><div id="pcSecret" hidden><label>连接凭据<input id="pcSecretValue" class="pc-search" type="password" readonly autocomplete="off"></label><div class="pc-toolbar"><button id="pcReveal" class="btn ghost" type="button">显示</button><button id="pcCopy" class="btn sec" type="button">复制凭据</button></div></div>';
   root.append(section);
   $("#pcPair").onclick=async()=>{
    if(busy||!alive())return;
    if(status.paired&&!window.confirm("重置将使原打印主机凭据失效，是否继续？"))return;
    busy=true;$("#pcPair").disabled=true;$("#pcPairMessage").textContent="正在生成凭据…";
    try{const r=await api.rpc("lab_print_pair_host");if(r.error)throw r.error;if(!alive())return;if(!/^[0-9a-f]{64}$/.test(r.data?.token||""))throw Error("凭据生成未确认");status.paired=true;$("#pcPair").textContent="重置连接凭据";$("#pcSecretValue").value=r.data.token;$("#pcSecretValue").type="password";$("#pcSecret").hidden=false;$("#pcReveal").textContent="显示";$("#pcPairMessage").textContent="凭据已生成。请复制到打印主机；刷新页面后不再显示。";}
    catch(e){if(alive())$("#pcPairMessage").textContent=e.message||String(e);}
    finally{busy=false;if(alive())$("#pcPair").disabled=false;}
   };
   $("#pcReveal").onclick=()=>{const input=$("#pcSecretValue");input.type=input.type==="password"?"text":"password";$("#pcReveal").textContent=input.type==="password"?"显示":"隐藏"};
   $("#pcCopy").onclick=async()=>{try{await navigator.clipboard.writeText($("#pcSecretValue").value);$("#pcPairMessage").textContent="已复制连接凭据。"}catch(e){$("#pcPairMessage").textContent="请显示凭据后手动复制。"}};
  }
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
