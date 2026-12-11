
import {cancelPrintTask,uploadPrintPdfToQiniu} from "./print-qiniu-transfer.js?v=2026.12.11.print-stable-rollback";

const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const printer='<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 15h12v6H6zM18 12h1"/></svg>';
const states={uploading:"等待上传确认",queued:"等待打印",claimed:"处理中",completed:"队列报告完成",failed:"失败",unknown:"待人工核对",expired:"等待超时",cancelled:"已取消"};
const notes={pending:"尚未入队",queued:"已进入QQ通知队列",no_binding:"未绑定或未授权QQ通知",retry:"等待通知重试"};
const fmt=v=>v?new Date(v).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",hour12:false}):"—";
let serial=0;
let timer=null;
export async function mountPrintCenter(root,api,userId){
 if(!root)return;const token=++serial,alive=()=>token===serial;clearInterval(timer);root.onclick=null;root.replaceChildren();
 if(!userId){root.innerHTML='<p class="notice">请先登录实验室成员账号。 <button class="btn sec" type="button" id="pcLogin">登录</button></p>';root.querySelector("#pcLogin").onclick=()=>document.querySelector("#authOpen")?.click();return;}
 let status=null,members=[],busy=false,search="",refreshing=false,submission=null,selectedFile=null;
 const $=s=>root.querySelector(s);
 const rpc=async(name,p={})=>{const r=await api.rpc(name,p);if(r.error)throw r.error;return r.data;};
 const say=(s,error=false)=>{const n=$("#pcMessage");if(n){n.textContent=s;n.classList.toggle("pc-error",error)}};
 const adminSay=(s,error=false)=>{const n=$("#pcAdminMessage");if(n){n.textContent=s;n.classList.toggle("pc-error",error)}};
 function list(){
  const el=$("#pcMembers");if(!el)return;
  const term=search.trim().toLowerCase(),shown=members.filter(m=>!term||String(m.name+" "+m.major).toLowerCase().includes(term));
  el.innerHTML=shown.length?shown.map(m=>'<div class="pc-permission"><div><b>'+esc(m.name)+'</b><small>'+esc(m.major||"实验室成员")+'</small></div>'+(m.supervisor?'<span class="pc-granted">主管理员 · 固定权限</span>':'<div class="pc-toolbar"><span class="'+(m.allowed?"pc-granted":"pc-muted")+'">'+(m.allowed?"已授权":"未授权")+'</span><button class="btn '+(m.allowed?"ghost":"sec")+'" data-member="'+esc(m.id)+'" data-allow="'+String(!m.allowed)+'" type="button" '+(busy?"disabled":"")+'>'+(m.allowed?"撤销":"授权")+'</button></div>')+'</div>').join(""):'<div class="pc-empty">没有匹配成员</div>';
  $("#pcPermissionCount").textContent=members.filter(x=>x.allowed).length+" 人拥有打印权限";
 }
 function history(){
  const rows=status.history||[],el=$("#pcHistory");if(!el)return;
  el.innerHTML=rows.length?'<div class="pc-history-scroll"><table class="pc-history-table"><thead><tr><th>文件 / 提交人</th><th>时间 / 设置</th><th>任务结果</th><th>文件清理</th><th>QQ通知</th><th>操作</th></tr></thead><tbody>'+rows.map(j=>'<tr><td><b>'+esc(j.file_name)+'</b><div class="pc-muted">'+esc(j.user_name)+'</div></td><td>'+esc(fmt(j.created_at))+'<div class="pc-muted">A4 · '+esc(j.copies)+'份 · '+(j.duplex?"双面":"单面")+' · '+(j.color_print?"彩色":"黑白")+'</div></td><td><b>'+esc(states[j.status]||j.status)+'</b>'+(j.detail?'<div class="pc-muted">'+esc(j.detail)+'</div>':"")+'</td><td>'+(j.deleted_at?"云端已删除":"临时保存")+'<div class="pc-muted">'+(j.local_cleanup===true?"主机报告已清理":j.local_cleanup===false?"主机清理待核对":j.status==="unknown"?"主机清理状态未知":"—")+'</div></td><td>'+esc(notes[j.notification_state]||"—")+'</td><td>'+(j.status==="queued"?'<button class="btn sec" data-cancel="'+esc(j.id)+'" type="button">取消</button>':status.supervisor&&j.can_delete?'<button class="btn ghost pc-delete-record" data-delete-history="'+esc(j.id)+'" type="button" '+(busy?'disabled':'')+'>删除</button>':"—")+'</td></tr>').join("")+'</tbody></table></div>':'<div class="pc-empty">暂无打印记录</div>';
 }
 function update(){
  if(!alive()||!status)return;
  const authorized=!!status.authorized&&!busy,live=!!status.online,ready=!!status.queue_available;
  $("#pcState").textContent=live?(ready?"主机在线 · 队列可用":"主机在线 · 队列异常"):(status.device_confirmed?"设备已接通 · 主机未联机":"暂未接通");
  $("#pcState").classList.toggle("pc-online",live&&ready);
  $("#pcDeviceDetail").textContent=live?(status.printer_label||"打印队列"):(status.paired?"等待主机心跳":"待配置主机连接");
  $("#pcAccess").textContent=status.authorized?"已拥有打印权限":"当前账号未获打印授权";
  $("#pcNotice").textContent=!status.authorized?"请联系主管理员授权。":!live?"打印主机离线，暂不接收文件。":!ready?"打印队列暂不可用。":!status.enabled?"打印服务尚未启用，请联系主管理员。":!status.accepting?"主机尚未通过完整配置检查。":"支持 PDF、Word、PPT，100 MiB 以内、1–5 份、转换后最多 100 页。文件直传七牛云，获授权成员可直接远程提交打印。";
  $("#pcFile").disabled=!authorized;$("#pcCopies").disabled=!authorized;$("#pcSides").disabled=!authorized;$("#pcColor").disabled=!authorized;$("#pcSubmit").disabled=!authorized;
  $("#pcSides").querySelector('[value="duplex"]').disabled=!status.duplex;
  $("#pcColor").querySelector('[value="color"]').disabled=!status.color;
  if(!status.duplex)$("#pcSides").value="single";
  if(!status.color)$("#pcColor").value="mono";
  if(status.supervisor&&$("#pcEnable")){
   $("#pcEnable").textContent=status.enabled?"暂停接收新任务":"启用打印服务";
   $("#pcEnable").disabled=busy||(!status.enabled&&!(status.worker_ready&&ready&&live));
   $("#pcPair").textContent=status.paired?"重置连接凭据":"生成连接凭据";$("#pcPair").disabled=busy;
   $("#pcHeartbeat").textContent="最近心跳："+fmt(status.last_seen_at)+" · "+(status.host_label||"未收到主机信息");
  }
  history();
 }
 function render(){
  if(!alive())return;
  root.innerHTML='<section class="pc-panel pc-device"><div class="pc-device-info"><div class="pc-icon">'+printer+'</div><div><h2>实验室打印机</h2><p class="pc-muted" id="pcDeviceDetail">正在读取…</p></div></div><span class="pc-state" id="pcState">正在读取…</span><button class="btn sec" id="pcRefresh" type="button">刷新状态</button></section><div class="pc-layout"><section class="pc-panel"><div class="pc-head"><div><h2>提交打印</h2><p class="pc-muted" id="pcAccess"></p></div></div><form id="pcPrintForm"><div class="pc-upload" data-file-drop data-native-file-drop>'+printer+'<strong>拖入打印文件，或点击选择</strong><p class="pc-muted">PDF · 最大 100 MiB</p><span class="pc-native-pick">选择文件</span><input type="file" id="pcFile" aria-label="拖入打印文件或点击选择文件" accept=".pdf,application/pdf"><p id="pcSelectedFile" class="pc-selected-file" role="status" aria-live="polite" hidden></p></div><div class="pc-fields"><label>纸张<select disabled><option>A4</option></select></label><label>份数<input id="pcCopies" type="number" value="1" min="1" max="5" required></label><label>打印方式<select id="pcSides"><option value="single">单面</option><option value="duplex">双面</option></select></label><label>色彩<select id="pcColor"><option value="mono">黑白</option><option value="color">彩色</option></select></label></div><div class="pc-notice" id="pcNotice"></div><p class="pc-status" id="pcMessage" role="status"></p><button class="btn pri" id="pcSubmit" type="submit">提交打印</button></form></section><section class="pc-panel"><h2 style="margin-top:0;font-size:19px">使用说明</h2><ol class="pc-rules"><li>主管理员授予打印权限后，登录网站即可远程提交打印任务。</li><li>PDF、Word、PPT 直接上传到七牛云，任务信息单独写入网站。</li><li>Word、PPT 由打印主机自动转换为 PDF 后送入打印队列。</li><li>任务结束后清理七牛云和主机临时文件，只保留文字记录。</li><li>已绑定并授权 QQ 私聊的成员会收到结果通知；以现场出纸为最终确认。</li></ol><p class="pc-muted">遇到任务状态不明时不会自动重复打印，请先到实验室核对。</p></section></div><section class="pc-panel pc-history"><div class="pc-head"><div><h2>'+(status.supervisor?"打印记录（全部成员）":"我的打印记录")+'</h2><p class="pc-muted">最近100条 · 不提供文件下载</p></div></div><p id="pcHistoryMessage" class="pc-status" role="status" aria-live="polite"></p><div id="pcHistory"></div></section>'+
  (status.supervisor?'<section class="pc-panel pc-admin"><div class="pc-head"><div><h2>打印主机连接</h2><p class="pc-muted">主管理员专用</p></div><div class="pc-toolbar"><button id="pcEnable" class="btn pri" type="button"></button><button id="pcPair" class="btn sec" type="button"></button></div></div><p class="pc-muted" id="pcHeartbeat"></p><p class="pc-muted">主机程序：<a href="https://github.com/1763107202-afk/modelhub/tree/main/tools/print-host" target="_blank" rel="noopener noreferrer">下载及安装说明</a>。配对凭据仅显示一次，请勿公开。</p><p class="pc-status" id="pcAdminMessage" role="status"></p><div id="pcSecret" hidden><label>连接凭据<input id="pcSecretValue" class="pc-search" type="password" readonly autocomplete="off"></label><div class="pc-toolbar"><button id="pcReveal" class="btn ghost" type="button">显示</button><button id="pcCopy" class="btn sec" type="button">复制凭据</button></div></div></section><section class="pc-panel pc-admin"><div class="pc-head"><div><h2>打印权限管理</h2><p class="pc-muted">仅主管理员可以授权或撤销打印权限</p></div><span class="pc-muted" id="pcPermissionCount"></span></div><input class="pc-search" type="search" id="pcSearch" maxlength="100" autocomplete="off" placeholder="搜索成员姓名或专业" aria-label="搜索成员"><div class="pc-memberlist" id="pcMembers"></div></section>':"");
  $("#pcFile").accept=".pdf,.doc,.docx,.ppt,.pptx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation";
  $(".pc-upload .pc-muted").textContent="PDF、Word、PPT · 最大 100 MiB";
  $(".pc-rules").innerHTML="<li>主管理员授予打印权限后，登录网站即可远程提交打印任务。</li><li>PDF、Word、PPT 直接上传到七牛云，任务信息单独写入网站。</li><li>Word、PPT 由打印主机自动转换为 PDF 后送入打印队列。</li><li>任务结束后清理七牛云和主机临时文件，只保留文字记录。</li><li>已绑定并授权 QQ 私聊的成员会收到结果通知；以现场出纸为最终确认。</li>";
  $("#pcRefresh").onclick=()=>{if(!busy)void refresh(true)};
  function showSelectedFile(){
    const info=$("#pcSelectedFile");
    if(!info)return;
    info.hidden=!selectedFile;
    info.textContent=selectedFile?"已选中文件："+selectedFile.name+" · "+(selectedFile.size/1048576).toFixed(2)+" MiB":"";
  }
  function selectPrintFile(file){
    if(file&&(!/\.(pdf|docx?|pptx?)$/i.test(file.name)||file.size<5||file.size>100*1024*1024||file.name.length>180)){
      selectedFile=null;submission=null;$("#pcFile").value="";showSelectedFile();
      say("文件无效：请选择 100 MiB 以内的 PDF、Word 或 PPT。",true);return;
    }
    selectedFile=file||null;submission=null;showSelectedFile();
    say(file?"文件已选中，请确认设置后提交打印。":"");
  }
  $("#pcFile").onchange=()=>selectPrintFile($("#pcFile").files[0]);
  $("#pcFile").modelhubAcceptDroppedFiles=files=>{
    if(busy||!status?.authorized)return;
    $("#pcFile").value="";
    selectPrintFile(files[0]);
  };
  showSelectedFile();
  $("#pcPrintForm").onsubmit=async e=>{
   e.preventDefault();if(!status?.authorized||busy||!alive())return;
   const file=selectedFile||$("#pcFile").files[0],copies=Number($("#pcCopies").value),duplex=$("#pcSides").value==="duplex",color=$("#pcColor").value==="color";
   if(!file||!/\.(pdf|docx?|pptx?)$/i.test(file.name)||file.size<5||file.size>100*1024*1024||file.name.length>180||!Number.isInteger(copies)||copies<1||copies>5){say("请选择有效的 100 MiB 以内 PDF、Word 或 PPT，并确认打印份数。",true);return;}
   const key=[file.name,file.size,file.lastModified,copies,duplex,color].join("|");
   if(!submission||submission.key!==key)submission={key,id:crypto.randomUUID()};
   busy=true;update();say("正在上传并登记任务…");
   try{
    const r=await uploadPrintPdfToQiniu({
      api,
      file,
      job:{id:submission.id,copies,duplex,color},
      onProgress:value=>{if(alive())say("正在直传七牛云 "+value+"%…")},
      onConfirm:attempt=>{if(alive())say("文件上传结束，正在确认打印任务（第 "+attempt+" 次）…")},
    });
    if(!r?.ok)throw Error("未确认提交结果");
    if(!alive())return;
    submission=null;selectedFile=null;$("#pcPrintForm").reset();showSelectedFile();say("已提交任务："+(states[r.status]||r.status));
   }
   catch(err){if(alive())say((err.message||String(err))+"。若网络异常，请勿重新选择文件，直接重试以保留任务编号。",true);}
   finally{busy=false;if(alive()){update();void refresh(false)}}
  };
  if(status.supervisor){
   $("#pcSearch").value=search;$("#pcSearch").oninput=e=>{search=e.target.value;list()};list();
   $("#pcEnable").onclick=async()=>{
    if(busy)return;const enabled=!status.enabled;
    if(enabled&&!window.confirm("确认已完成打印主机本地测试并关闭打印文件保留？"))return;
    busy=true;update();adminSay("正在保存…");
    try{await rpc("lab_print_enable",{p_enabled:enabled});adminSay(enabled?"服务已启用":"已暂停接收新任务");}
    catch(e){adminSay(e.message||String(e),true)}
    finally{busy=false;if(alive()){update();void refresh(false)}}
   };
   $("#pcPair").onclick=async()=>{
    if(busy)return;
    if(status.paired&&!window.confirm("重置会使旧主机连接凭据失效并暂停服务，继续？"))return;
    busy=true;update();adminSay("正在生成凭据…");
    try{const r=await rpc("lab_print_pair_host");if(!/^[0-9a-f]{64}$/.test(r?.token||""))throw Error("凭据未确认");if(!alive())return;$("#pcSecretValue").value=r.token;$("#pcSecretValue").type="password";$("#pcSecret").hidden=false;$("#pcReveal").textContent="显示";adminSay("凭据已生成，请复制到打印主机；离开页面后不会再次显示。");}
    catch(e){adminSay(e.message||String(e),true)}
    finally{busy=false;if(alive()){update();void refresh(false)}}
   };
   $("#pcReveal").onclick=()=>{const i=$("#pcSecretValue");i.type=i.type==="password"?"text":"password";$("#pcReveal").textContent=i.type==="password"?"显示":"隐藏"};
   $("#pcCopy").onclick=async()=>{try{await navigator.clipboard.writeText($("#pcSecretValue").value);adminSay("已复制连接凭据")}catch(e){adminSay("请显示凭据后手动复制。")}};
  }
  update();
 }
 async function refresh(withMembers){
  if(refreshing||busy||!alive())return;refreshing=true;
  try{
   const s=await rpc("lab_print_status");if(!alive())return;
   const changed=status&&status.supervisor!==s.supervisor;status=s;
   if(status.supervisor&&(withMembers||!members.length))members=await rpc("lab_print_members");
   if(!alive())return;
   if(!$("#pcPrintForm")||changed)render();else{update();if(withMembers&&status.supervisor)list();}
  }catch(err){if(!alive())return;if($("#pcPrintForm")){status.accepting=false;update();say("状态读取失败，提交时仍会重新校验主机："+(err.message||String(err)),true)}else{root.innerHTML='<p class="notice"></p><button class="btn sec" id="pcRetry" type="button">重试</button>';root.querySelector("p").textContent="打印中心读取失败："+(err.message||String(err));$("#pcRetry").onclick=()=>void refresh(true)}}
  finally{refreshing=false;scheduleRefresh()}
 }
 root.onclick=async e=>{
  const b=e.target.closest("[data-member]"),c=e.target.closest("[data-cancel]"),d=e.target.closest("[data-delete-history]");
  if(d&&status?.supervisor&&!busy&&alive()){
   const id=d.dataset.deleteHistory,j=(status.history||[]).find(x=>x.id===id&&x.can_delete);
   if(!j||!window.confirm("确定删除「"+j.file_name+"」的打印记录？删除后该记录不再向任何成员显示。"))return;
   const message=$("#pcHistoryMessage");busy=true;update();message.textContent="正在删除记录…";message.classList.remove("pc-error");
   try{
    const result=await rpc("lab_print_delete_history",{p_id:id});
    if(!result?.ok)throw Error("未确认删除结果");
    if(alive()){status.history=(status.history||[]).filter(x=>x.id!==id);message.textContent="打印记录已删除";}
   }catch(err){if(alive()){message.textContent=err.message||String(err);message.classList.add("pc-error")}}
   finally{busy=false;if(alive()){update();void refresh(false)}}
  }else if(b&&status?.supervisor&&!busy&&alive()){
   busy=true;list();update();adminSay("正在保存权限…");
   try{await rpc("lab_print_set_permission",{p_user_id:b.dataset.member,p_allowed:b.dataset.allow==="true"});members=await rpc("lab_print_members");adminSay("权限已更新")}
   catch(err){adminSay(err.message||String(err),true)}
   finally{busy=false;if(alive()){list();update();void refresh(false)}}
  }else if(c&&!busy&&alive()&&window.confirm("确定取消尚未领取的任务并删除文件？")){
   busy=true;update();
   try{await cancelPrintTask({api,id:c.dataset.cancel});say("已取消任务，七牛云临时文件正在清理")}
   catch(err){say(err.message||String(err),true)}
   finally{busy=false;if(alive()){update();void refresh(false)}}
  }
 };
  function scheduleRefresh(){
    clearTimeout(timer);
    if(!alive())return;
    const active=(status?.history||[]).some(j=>["uploading","queued","claimed"].includes(j.status));
    if(!active)return;
    timer=setTimeout(async()=>{
      if(alive()&&!busy&&!document.hidden)await refresh(false);
      scheduleRefresh();
    },30000);
  }
  await refresh(true);
}
