
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=v=>Number(v??0).toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai"}).format(new Date());
const uid=()=>crypto.randomUUID();
let activeMount=0;
export function invalidateCashbook(){activeMount++;}
export async function mountCashbook(root,api,userId){
 if(!root)return;const serial=++activeMount;const alive=()=>serial===activeMount;
 let data=null,query="",direction="",offset=0,request=0,debounce=0,busy=false;
 const limit=50;
 root.onclick=null;root.replaceChildren();
 if(!userId){root.innerHTML='<p class="notice">经费明细向实验室全体成员公开，请先登录。 <button class="btn sec" id="cbLogin" type="button">登录</button></p>';root.querySelector("#cbLogin").onclick=()=>document.querySelector("#authOpen")?.click();return;}
 root.innerHTML='<div class="cb-head"><div><h2>收支总览</h2><p>全体成员可查阅 · 管理员登记</p></div><div class="cb-tools"><button class="btn sec" id="cbRefresh" type="button">刷新</button><button class="btn pri" id="cbAdd" type="button" hidden>登记收支</button></div></div><div class="cb-metrics"><article class="cb-card"><span>累计收入</span><strong id="cbIncome">—</strong><small>有效收入合计</small></article><article class="cb-card"><span>累计支出</span><strong id="cbExpense">—</strong><small>有效支出合计</small></article><article class="cb-card balance" id="cbBalanceCard"><span>剩余经费</span><strong id="cbBalance">—</strong><small>收入减去支出</small></article></div><section class="cb-ledger"><div class="cb-head"><div><h2>收支明细</h2><p>金额单位：人民币（元）</p></div><span class="cb-note" id="cbCount"></span></div><div class="cb-filters"><input id="cbSearch" type="search" placeholder="搜索来源、去向或登记人" aria-label="搜索经费记录" autocomplete="off" maxlength="120"><select id="cbDirection" aria-label="筛选收支类型"><option value="">全部记录</option><option value="income">收入</option><option value="expense">支出</option><option value="voided">已作废</option></select></div><p id="cbStatus" class="cb-status" role="status">正在读取…</p><div id="cbRecords"></div><div class="cb-pagination"><span id="cbPage"></span><div><button class="btn sec" id="cbPrev" type="button" disabled>上一页</button><button class="btn sec" id="cbNext" type="button" disabled>下一页</button></div></div><p class="cb-note">作废记录保留原始金额及原因，不计入收支合计。请勿在来源或去向中填写身份证号、银行卡号等私人信息。</p></section><dialog id="cbDialog" class="cb-dialog" aria-labelledby="cbDialogTitle"></dialog>';
 const $=s=>root.querySelector(s);
 const status=msg=>{$("#cbStatus").textContent=msg};
 function render(){
  if(!alive()||!data)return;
  $("#cbIncome").textContent="¥"+money(data.income);$("#cbExpense").textContent="¥"+money(data.expense);$("#cbBalance").textContent="¥"+money(data.balance);
  $("#cbBalanceCard").classList.toggle("negative",Number(data.balance)<0);
  $("#cbAdd").hidden=!data.can_write;
  $("#cbCount").textContent="共 "+data.count+" 条";
  const rows=data.rows||[];
  $("#cbPage").textContent=data.count?("第 "+(offset+1)+"–"+(offset+rows.length)+" 条 / 共 "+data.count+" 条"):"暂无记录";
  $("#cbPrev").disabled=offset===0;$("#cbNext").disabled=offset+rows.length>=Number(data.count);
  if(!rows.length){$("#cbRecords").innerHTML='<div class="cb-empty">暂无收支记录</div>';return;}
  $("#cbRecords").innerHTML='<div class="cb-scroll"><table class="cb-table"><thead><tr><th>日期</th><th>类型</th><th>来源 / 去向</th><th style="text-align:right">金额（元）</th><th>登记人</th>'+(data.can_write?'<th>操作</th>':"")+'</tr></thead><tbody>'+rows.map(r=>{
    const voided=!!r.voided_at,inc=r.direction==="income";
    return '<tr class="'+(voided?"cb-voided":"")+'"><td style="white-space:nowrap">'+esc(r.entry_date)+'</td><td><span class="cb-type">'+(inc?"收入":"支出")+'</span></td><td><div class="cb-desc">'+esc(r.description)+'</div>'+(voided?'<div class="cb-muted">已作废 · '+esc(r.void_reason)+' · '+esc(r.voided_name)+'</div>':"")+'</td><td class="cb-money '+(inc?"income":"expense")+'">'+(inc?"+":"−")+money(r.amount)+'</td><td>'+esc(r.recorder_name)+'</td>'+(data.can_write?'<td>'+(voided?"—":'<button type="button" class="btn ghost" data-void="'+esc(r.id)+'">作废</button>')+'</td>':"")+'</tr>';
  }).join("")+'</tbody></table></div>';
 }
 async function load(){
  const n=++request;status("正在读取…");$("#cbPrev").disabled=true;$("#cbNext").disabled=true;
  try{
   const r=await api.rpc("lab_cashbook_snapshot",{p_limit:limit,p_offset:offset,p_query:query,p_direction:direction||null});
   if(!alive()||n!==request)return;
   if(r.error)throw r.error;if(!r.data||!Array.isArray(r.data.rows))throw Error("数据格式异常");
   data=r.data;if(offset>0&&offset>=Number(data.count)){offset=Math.max(0,Math.floor((Number(data.count)-1)/limit)*limit);return load();}
   render();status("");
  }catch(e){if(!alive()||n!==request)return;data=null;$("#cbAdd").hidden=true;$("#cbRecords").replaceChildren();$("#cbIncome").textContent=$("#cbExpense").textContent=$("#cbBalance").textContent="—";$("#cbCount").textContent=$("#cbPage").textContent="";status("读取失败："+(e.message||e)+"。可点击刷新重试。");}
 }
 function openDialog(action,id){
  if(!data?.can_write||busy||!alive())return;
  const dlg=$("#cbDialog"),r=data.rows.find(x=>x.id===id);
  if(action==="void"&&(!r||r.voided_at))return;
  const add=action==="add";
  dlg.innerHTML='<div class="cb-head"><h2 id="cbDialogTitle">'+(add?"登记收支":"作废记录")+'</h2><button type="button" class="btn ghost" data-close>关闭</button></div><form class="cb-form">'+(add?
   '<label>收支类型<select name="direction"><option value="income">收入</option><option value="expense">支出</option></select></label><label>金额（元）<input name="amount" type="number" required min="0.01" max="999999999999.99" step="0.01" placeholder="0.00"></label><label>来源 / 去向<textarea name="description" rows="3" maxlength="500" required placeholder="例如：学校拨款、实验耗材采购"></textarea></label><label>发生日期<input name="date" type="date" required value="'+today()+'" max="'+today()+'"></label>':
   '<p class="cb-note">将作废 '+esc(r.description)+'（¥'+money(r.amount)+'）。原记录仍公开显示，不计入余额。</p><label>作废原因<textarea name="reason" required rows="3" maxlength="500"></textarea></label>')+
   '<p class="cb-error" role="alert"></p><div class="cb-tools"><button class="btn sec" type="button" data-close>取消</button><button class="btn pri" type="submit">'+(add?"确认登记":"确认作废")+'</button></div></form>';
  dlg.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>{if(!busy)dlg.close()});dlg.oncancel=e=>{if(busy)e.preventDefault()};
  let last="",requestId=null;
  dlg.querySelector("form").onsubmit=async e=>{
   e.preventDefault();if(busy||!alive())return;const form=e.currentTarget,msg=form.querySelector(".cb-error"),p=Object.fromEntries(new FormData(form));if(!add)p.id=id;
   const key=JSON.stringify(p);if(key!==last){last=key;requestId=uid();}
   busy=true;form.querySelectorAll("button").forEach(b=>b.disabled=true);msg.textContent="正在登记…";
   try{
    const res=await api.rpc("lab_cashbook_action",{p_action:action,p_data:p,p_request_id:requestId});
    if(res.error)throw res.error;if(!res.data?.ok)throw Error("未确认操作结果");if(!alive())return;dlg.close();offset=0;await load();
   }catch(err){msg.textContent=err.message||String(err);}finally{busy=false;form.querySelectorAll("button").forEach(b=>b.disabled=false);}
  };
  dlg.showModal();
 }
 $("#cbAdd").onclick=()=>openDialog("add");
 $("#cbRefresh").onclick=()=>{clearTimeout(debounce);offset=0;void load()};
 $("#cbSearch").oninput=e=>{query=e.target.value;offset=0;clearTimeout(debounce);debounce=setTimeout(()=>{if(alive())void load()},250)};
 $("#cbDirection").onchange=e=>{direction=e.target.value;offset=0;void load()};
 $("#cbPrev").onclick=()=>{offset=Math.max(0,offset-limit);void load()};
 $("#cbNext").onclick=()=>{offset+=limit;void load()};
 root.onclick=e=>{const b=e.target.closest("[data-void]");if(b)openDialog("void",b.dataset.void)};
 await load();
}
