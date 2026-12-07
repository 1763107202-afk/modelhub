
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const amount=v=>Number(v||0).toLocaleString("zh-CN",{minimumFractionDigits:2,maximumFractionDigits:2});
const yuan=v=>"¥"+amount(v);
const date=v=>v?String(v).slice(0,10):"—";
const today=()=>new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai"}).format(new Date());
const labels={pending:"待审核",approved:"待付款",paid:"已报销",rejected:"已驳回",cancelled:"已撤回",voided:"已作废"};
const previewData={admin:true,manager:false,projects:[],funds:[
 {id:"demo-1",name:"实验室日常经费",source:"校级拨款",budget:10000,income:10000,expense:3850,reserved:480,balance:6150,available:5670},
 {id:"demo-2",name:"机械创新竞赛专项",source:"竞赛专项",budget:6000,income:6000,expense:2400,reserved:800,balance:3600,available:2800},
 {id:"demo-3",name:"大学生创新训练项目",source:"项目拨款",budget:4000,income:4000,expense:600,reserved:0,balance:3400,available:3400}
],entries:[
 {id:"d1",entry_date:"2026-12-06",fund_name:"机械创新竞赛专项",direction:"expense",category:"加工费",purpose:"夹具与结构件加工",amount:1200,voucher:"DEMO-003"},
 {id:"d2",entry_date:"2026-12-05",fund_name:"实验室日常经费",direction:"expense",category:"材料费",purpose:"实验耗材采购",amount:480,voucher:"DEMO-002"},
 {id:"d3",entry_date:"2026-12-01",fund_name:"实验室日常经费",direction:"income",category:"拨款",purpose:"本学期实验室经费到账",amount:10000,voucher:"DEMO-001"}
],claims:[
 {id:"c1",applicant_name:"示例成员A",project_name:"智能搬运小车",expense_date:"2026-12-06",category:"电子元件",purpose:"控制板及传感器采购",amount:320,status:"pending"},
 {id:"c2",applicant_name:"示例成员B",project_name:"机械创新竞赛",expense_date:"2026-12-05",category:"加工费",purpose:"比赛样机加工",amount:800,status:"approved",fund_name:"机械创新竞赛专项"},
 {id:"c3",applicant_name:"示例成员C",expense_date:"2026-12-04",category:"材料费",purpose:"实验耗材",amount:480,status:"approved",fund_name:"实验室日常经费"}
],entry_count:3,claim_count:3,pending_count:1};
let mountSerial=0;
export async function mountFinance(root,api,userId,{preview=false}={}){
 if(!root)return;
 const serial=++mountSerial;
 let data=null,tab="claims",query="",filter="",loading=false;
 const current=()=>serial===mountSerial;
 const clear=()=>{root.replaceChildren();};
 const fail=msg=>{if(current()){clear();const n=document.createElement("p");n.className="notice";n.textContent=msg;root.append(n);}};
 if(!preview&&!userId){fail("请先登录后查看经费管理。");return;}
 if(!preview&&!api){fail("经费服务未连接，请刷新页面。");return;}
 const options=(arr,key="id",name="name",selected="")=>arr.map(x=>'<option value="'+esc(x[key])+'" '+(String(x[key])===String(selected)?"selected":"")+'>'+esc(x[name])+'</option>').join("");
 const projects=()=>'<option value="">实验室公共经费／不关联项目</option>'+options(data.projects||[]);
 const funds=(id="")=>'<option value="">请选择经费账户</option>'+options(data.funds||[],"id","name",id);
 const status=x=>'<span class="fn-status '+esc(x)+'">'+esc(labels[x]||x)+'</span>';
 const metric=(title,v,note="",cls="")=>'<article class="fn-metric '+cls+'"><span>'+title+'</span><strong>'+esc(v)+'</strong><small>'+note+'</small></article>';
 const manager=()=>data.manager&&!preview;
 const btn=(label,action,id="",primary=false)=>'<button type="button" class="btn '+(primary?"pri":"sec")+'" data-fn-action="'+esc(action)+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
 const sum=key=>(data.funds||[]).reduce((a,x)=>a+Number(x[key]||0),0);
 const match=x=>!query||[x.name,x.fund_name,x.applicant_name,x.project_name,x.purpose,x.category,x.voucher,x.source].some(v=>String(v||"").toLowerCase().includes(query.toLowerCase()));
 const rows=()=> (tab==="entries"?data.entries:data.claims).filter(x=>match(x)&&(!filter||(tab==="entries"?filter==="voided"?!!x.voided_at:x.direction===filter&&!x.voided_at:x.status===filter)));
 function renderTable(){
  const el=root.querySelector("#fnRecords");if(!el)return;
  const list=rows(),entry=tab==="entries";
  if(!list.length){el.innerHTML='<div class="fn-empty">暂无符合条件的'+(entry?"收支流水":"报销记录")+'。</div>';return;}
  const heads=entry?["日期","经费账户","类别 / 用途","凭证","金额","状态","操作"]:["申请人 / 项目","发生日期","类别 / 用途","凭证","金额","状态 / 审核意见","操作"];
  el.innerHTML='<div class="fn-table-wrap"><table class="fn-table"><thead><tr>'+heads.map(x=>'<th>'+x+'</th>').join("")+'</tr></thead><tbody>'+list.map(x=>{
   if(entry){return '<tr><td>'+esc(date(x.entry_date))+'</td><td>'+esc(x.fund_name)+'</td><td><b>'+esc(x.category)+'</b><div class="fn-muted">'+esc(x.purpose)+'</div></td><td>'+esc(x.voucher||"—")+'</td><td class="money '+(x.direction==="income"?"positive":"negative")+'">'+(x.direction==="income"?"+":"−")+yuan(x.amount)+'</td><td>'+(x.voided_at?status("voided"):'已入账')+(x.void_reason?'<div class="fn-muted">'+esc(x.void_reason)+'</div>':"")+'</td><td>'+(manager()&&!x.voided_at&&!x.claim_id?btn("作废","void",x.id):"—")+'</td></tr>'}
   let ops="";
   if(manager()&&x.status==="pending")ops+=btn("审批","approve",x.id,true)+btn("驳回","reject",x.id);
   if(manager()&&x.status==="approved")ops+=btn("登记付款","pay",x.id,true)+btn("驳回","reject",x.id);
   if(x.applicant_id===userId&&x.status==="pending"&&!preview)ops+=btn("撤回","cancel",x.id);
   return '<tr><td><b>'+esc(x.applicant_name)+'</b><div class="fn-muted">'+esc(x.project_name||"公共经费")+'</div></td><td>'+esc(date(x.expense_date))+'</td><td><b>'+esc(x.category)+'</b><div class="fn-muted">'+esc(x.purpose)+'</div></td><td>'+esc(x.voucher||"—")+'</td><td class="money">'+yuan(x.amount)+'</td><td>'+status(x.status)+(x.fund_name?'<div class="fn-muted">'+esc(x.fund_name)+'</div>':"")+(x.review_note?'<div class="fn-muted">'+esc(x.review_note)+'</div>':"")+'</td><td><div class="fn-actions">'+(ops||"—")+'</div></td></tr>';
  }).join("")+'</tbody></table></div>';
 }
 function render(){
  if(!current())return;
  if(!data.admin)tab="claims";
  const admin=data.admin;
  let metrics=admin?metric("累计到账",yuan(sum("income")),"全部有效收入")+metric("累计支出",yuan(sum("expense")),"已入账实际支出")+metric("账面余额",yuan(sum("balance")),"到账减去已支出","balance")+metric("待付款预留",yuan(sum("reserved")),"可用现金 "+yuan(sum("available"))):metric("我的申请",String(data.claim_count),"累计提交")+metric("待审核",String(data.claims.filter(x=>x.status==="pending").length),"等待审批")+metric("待付款",yuan(data.claims.filter(x=>x.status==="approved").reduce((n,x)=>n+Number(x.amount),0)),"已通过审核")+metric("已报销",yuan(data.claims.filter(x=>x.status==="paid").reduce((n,x)=>n+Number(x.amount),0)),"最近记录");
  root.innerHTML=(preview?'<div class="fn-demo">演示模式 · 所有金额和姓名均为虚构示例，不连接生产数据库，不可写入。</div>':"")+
   '<div class="fn-toolbar"><div><h2>'+(admin?"经费总览":"我的报销")+'</h2><p>'+(admin?"统一管理资金来源、项目预算与实际收支":"提交报销并查看审核状态")+'</p></div><div class="fn-actions">'+(preview?'<a class="btn sec" href="./finance.html">进入正式版</a>':btn("刷新","refresh"))+(manager()?btn("新建经费账户","create_fund")+btn("登记收支","entry"):"")+(preview?"":btn("提交报销","submit","",true))+'</div></div><div class="fn-grid">'+metrics+'</div>'+
   (admin?'<section class="fn-panel"><div class="fn-heading"><div><h2>经费账户</h2><p>独立核算 · 预算限制与待付款占用</p></div><span class="fn-muted">'+data.funds.length+' 个账户</span></div><div class="fn-funds">'+(data.funds.length?data.funds.map(f=>{let limit=f.budget==null?Number(f.income):Number(f.budget),used=Number(f.expense)+Number(f.reserved),pct=limit>0?Math.min(100,100*used/limit):0;return '<article class="fn-fund"><div class="fn-fundtop"><b>'+esc(f.name)+'</b><small class="fn-muted">'+esc(f.source)+'</small></div><div class="fn-muted">'+esc(f.project_name||"公共经费")+'</div><div class="fn-value">'+yuan(f.balance)+'</div><div class="fn-muted">账面余额</div><div class="fn-bar"><i style="width:'+pct.toFixed(2)+'%"></i></div><div class="fn-detail"><span>预算 / 到账</span><strong>'+ (f.budget==null?"未设预算":yuan(f.budget))+" / "+yuan(f.income)+'</strong></div><div class="fn-detail"><span>已支出 / 预留</span><strong>'+yuan(f.expense)+" / "+yuan(f.reserved)+'</strong></div><div class="fn-detail"><span>可用额度</span><strong>'+yuan(Math.max(0,Math.min(Number(f.available),f.budget==null?Number(f.available):Number(f.budget)-used)))+'</strong></div></article>'}).join(""):'<div class="fn-empty">尚未创建经费账户。主管理员可新建账户并登记到账资金。</div>')+'</div></section>':"")+
   '<section class="fn-panel"><div class="fn-heading"><div><h2>业务记录</h2><p>实际付款登记与报销申请分开管理</p></div>'+btn("导出 CSV","export")+'</div><div class="fn-tabs" role="tablist"><button type="button" role="tab" data-tab="claims" aria-selected="'+(tab==="claims")+'">报销管理'+(data.pending_count?'（'+data.pending_count+' 待审）':"")+'</button>'+(admin?'<button type="button" role="tab" data-tab="entries" aria-selected="'+(tab==="entries")+'">收支流水</button>':"")+'</div><div class="fn-filter"><input id="fnSearch" type="search" autocomplete="off" placeholder="搜索名称、项目、用途或凭证" value="'+esc(query)+'"><select id="fnFilter" aria-label="筛选状态"><option value="">全部'+(tab==="entries"?"类型":"状态")+'</option>'+(tab==="entries"?[['income','收入'],['expense','支出'],['voided','已作废']]:Object.entries(labels).filter(([k])=>k!=="voided")).map(([v,t])=>'<option value="'+v+'" '+(filter===v?"selected":"")+'>'+t+'</option>').join("")+'</select></div><div id="fnRecords"></div><p class="fn-note">展示最近最多 1000 条记录；导出当前筛选结果。金额单位：人民币。</p></section><dialog class="fn-dialog" id="fnDialog" aria-labelledby="fnDialogTitle"></dialog>';
  renderTable();
  root.querySelector("#fnSearch").oninput=e=>{query=e.target.value;renderTable()};
  root.querySelector("#fnFilter").onchange=e=>{filter=e.target.value;renderTable()};
 }
 async function refresh(){
  if(loading||!current())return;loading=true;
  try{if(preview)data=previewData;else{const r=await api.rpc("lab_finance_snapshot");if(r.error)throw r.error;data=r.data;if(!data||!Array.isArray(data.claims)||!Array.isArray(data.funds))throw Error("返回数据格式不正确");}render();}
  catch(e){fail("经费读取失败："+(e.message||e)+"。请检查权限或刷新页面。");}
  finally{loading=false;}
 }
 const input=(name,title,type="text",attrs="")=>'<label>'+title+'<input name="'+name+'" type="'+type+'" '+attrs+'></label>';
 const choose=(name,title,opts)=>'<label>'+title+'<select name="'+name+'">'+opts+'</select></label>';
 const purpose=()=>input("category","支出类别","text",'required maxlength="60" placeholder="材料费、加工费、交通费等"')+'<label>用途说明<textarea name="purpose" required maxlength="500" rows="3"></textarea></label>'+input("voucher","发票 / 凭证编号（选填）","text",'maxlength="120"');
 function openForm(action,id){
  if(preview||(!manager()&&!["submit","cancel"].includes(action)))return;
  const dlg=root.querySelector("#fnDialog");if(!dlg)return;
  const c=data.claims.find(x=>x.id===id);let fields="",title="",confirmText="提交";
  const dt='required max="'+today()+'" value="'+today()+'"';
  switch(action){
   case"create_fund":title="新建经费账户";fields=input("name","经费账户名称","text",'required maxlength="120"')+input("source","资金来源","text",'required maxlength="120"')+choose("project_id","关联项目",projects())+input("budget","预算上限（选填）","number",'min="0" max="99999999999.99" step="0.01"');break;
   case"entry":title="登记实际收支";fields=choose("fund_id","经费账户",funds())+choose("direction","收支类型",'<option value="income">收入 / 到账</option><option value="expense">实际支出</option>')+input("amount","金额（元）","number",'required min="0.01" step="0.01" max="99999999999.99"')+input("date","发生日期","date",dt)+purpose();break;
   case"submit":title="提交报销申请";fields=choose("project_id","关联项目",projects())+input("amount","申请金额（元）","number",'required min="0.01" step="0.01" max="99999999999.99"')+input("date","费用发生日期","date",dt)+purpose();break;
   case"approve":title="审批报销 · "+yuan(c?.amount);fields=choose("fund_id","划拨经费账户",funds())+input("note","审核意见（选填）","text",'maxlength="500"');confirmText="确认审批";break;
   case"reject":title="驳回报销 · "+yuan(c?.amount);fields=input("note","驳回原因","text",'required maxlength="500"');confirmText="确认驳回";break;
   case"pay":title="登记实际付款 · "+yuan(c?.amount);fields='<p class="fn-muted">仅在已经实际线下付款后登记。本操作会自动生成支出流水，不会发起转账。</p>'+input("date","实际付款日期","date",dt+' min="'+esc(c?.expense_date||"")+'"');confirmText="确认已付款";break;
   case"void":title="作废手工流水";fields='<p class="fn-muted">保留原流水及作废原因，不直接删除财务记录。</p>'+input("note","作废原因","text",'required maxlength="500"');confirmText="确认作废";break;
   case"cancel":title="撤回报销";fields='<p>确定撤回这笔尚未审核的报销申请？</p>';confirmText="确认撤回";break;
   default:return;
  }
  dlg.innerHTML='<div class="fn-heading"><h3 id="fnDialogTitle">'+esc(title)+'</h3><button class="btn ghost" type="button" data-close>关闭</button></div><form class="fn-form">'+fields+'<p class="fn-message" role="alert"></p><div class="fn-actions"><button class="btn sec" type="button" data-close>取消</button><button class="btn pri" type="submit">'+confirmText+'</button></div></form>';
  dlg.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>dlg.close());
  dlg.querySelectorAll("select[name=fund_id]").forEach(s=>s.required=true);
  let lastPayload=null,requestId=null,busy=false;
  dlg.querySelector("form").onsubmit=async e=>{
   e.preventDefault();if(busy||!current())return;
   const form=e.currentTarget,p=Object.fromEntries(new FormData(form));if(id)p.id=id;
   if(p.fund_id===""){form.querySelector(".fn-message").textContent="请选择经费账户";return;}
   const payload=JSON.stringify(p);if(payload!==lastPayload){requestId=crypto.randomUUID();lastPayload=payload;}
   busy=true;form.querySelectorAll("button").forEach(b=>b.disabled=true);form.querySelector(".fn-message").textContent="正在提交…";
   try{const r=await api.rpc("lab_finance_action",{p_action:action,p_data:p,p_request_id:requestId});if(r.error)throw r.error;if(!r.data?.ok)throw Error("未确认操作结果");if(!current())return;dlg.close();await refresh();}
   catch(err){form.querySelector(".fn-message").textContent=err.message||String(err);}
   finally{busy=false;form.querySelectorAll("button").forEach(b=>b.disabled=false);}
  };
  dlg.addEventListener("cancel",e=>{if(busy)e.preventDefault()});
  dlg.showModal();
 }
 function exportCSV(){
  const list=rows(),entry=tab==="entries";
  const columns=entry?[["日期","entry_date"],["账户","fund_name"],["方向","direction"],["金额","amount"],["类别","category"],["用途","purpose"],["凭证","voucher"],["作废时间","voided_at"],["作废原因","void_reason"]]:[["申请人","applicant_name"],["项目","project_name"],["日期","expense_date"],["金额","amount"],["类别","category"],["用途","purpose"],["凭证","voucher"],["状态","status"],["经费账户","fund_name"],["审核意见","review_note"]];
  const cell=v=>{let s=String(v??"");if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'};
  const csv=[columns.map(x=>cell(x[0])).join(","),...list.map(r=>columns.map(x=>cell(x[1]==="status"?labels[r[x[1]]]:r[x[1]])).join(","))].join("\r\n");
  const url=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"})),a=document.createElement("a");a.href=url;a.download=(preview?"演示-":"")+(entry?"收支流水":"报销记录")+"-"+today()+".csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
 }
 root.onclick=e=>{
  if(!current())return;
  const t=e.target.closest("[data-tab]");if(t){tab=t.dataset.tab;filter="";query="";render();return;}
  const b=e.target.closest("[data-fn-action]");if(!b)return;const action=b.dataset.fnAction;
  if(action==="refresh"){void refresh();return;}if(action==="export"){exportCSV();return;}openForm(action,b.dataset.id);
 };
 await refresh();
}
