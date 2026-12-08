// Shared file-drop support. Selecting a file never submits its form.

function acceptsFile(input,file){
  const rules=String(input.accept||"").toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);
  if(!rules.length)return true;
  const name=String(file.name||"").toLowerCase(),type=String(file.type||"").toLowerCase();
  return rules.some(rule=>rule.startsWith(".")?name.endsWith(rule):rule.endsWith("/*")?type.startsWith(rule.slice(0,-1)):type===rule)
    ||(!type&&rules.some(rule=>!rule.startsWith(".")));
}

function resolveFileDrop(target){
  if(!target?.closest)return null;
  const zone=target.closest("[data-file-drop]");
  const label=target.closest("label");
  const input=zone?.querySelector('input[type="file"]')||target.closest('input[type="file"]')||(label?.control?.type==="file"?label.control:null);
  if(!input)return null;
  return {input,zone:zone||label||input};
}

export function installFileDrop(doc,{onError=()=>{},DataTransferClass=globalThis.DataTransfer,EventClass=globalThis.Event}={}){
  const installed=Symbol.for("modelhub.fileDrop.installed");
  if(doc[installed])return;
  doc[installed]=true;
  let active=null;
  const clear=()=>{active?.classList.remove("file-drop-active");active=null};
  const hasFiles=e=>Array.from(e.dataTransfer?.types||[]).includes("Files")||!!e.dataTransfer?.files?.length;
  const blocked=input=>input.disabled||input.matches(":disabled");
  doc.addEventListener("dragover",e=>{
    if(!hasFiles(e))return;
    e.preventDefault();
    const hit=resolveFileDrop(e.target);
    if(!hit||blocked(hit.input)){clear();if(e.dataTransfer)e.dataTransfer.dropEffect="none";return;}
    if(active!==hit.zone){clear();active=hit.zone;active.classList.add("file-drop-active")}
    e.dataTransfer.dropEffect="copy";
  });
  doc.addEventListener("dragleave",e=>{if(active&&!active.contains(e.relatedTarget))clear()});
  doc.addEventListener("dragend",clear);
  doc.addEventListener("drop",e=>{
    if(!hasFiles(e))return;
    e.preventDefault();clear();
    const hit=resolveFileDrop(e.target);
    if(!hit)return;
    if(blocked(hit.input)){onError("当前上传入口不可用",hit.input);return}
    const files=Array.from(e.dataTransfer.files||[]);
    if(!files.length)return;
    if(!hit.input.multiple&&files.length!==1){onError("此处每次只能拖入一个文件",hit.input);return}
    if(files.some(f=>!acceptsFile(hit.input,f))){onError("此处不支持所选文件格式",hit.input);return}
    try{
      const transfer=new DataTransferClass();
      files.forEach(f=>transfer.items.add(f));
      hit.input.files=transfer.files;
    }catch(_e){onError("当前浏览器不支持拖入文件，请点击选择文件",hit.input);return}
    hit.input.dispatchEvent(new EventClass("input",{bubbles:true}));
    hit.input.dispatchEvent(new EventClass("change",{bubbles:true}));
  });
}

