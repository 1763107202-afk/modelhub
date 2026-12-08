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

export function installFileDrop(doc,{onError=()=>{},onSelected=()=>{},DataTransferClass=globalThis.DataTransfer,EventClass=globalThis.Event}={}){
  const installed=Symbol.for("modelhub.fileDrop.installed");
  if(doc[installed])return;
  doc[installed]=true;
  let active=null;
  const clear=()=>{active?.classList.remove("file-drop-active");active=null};
  const hasFiles=e=>Array.from(e.dataTransfer?.types||[]).some(t=>String(t).toLowerCase()==="files")||Array.from(e.dataTransfer?.items||[]).some(i=>i.kind==="file")||!!e.dataTransfer?.files?.length;
  const blocked=input=>input.disabled||input.matches(":disabled");
  // Native file inputs can accept OS file drops without a JavaScript FileList rewrite.
  const nativeDrop=(hit,e)=>!!hit?.zone?.hasAttribute?.("data-native-file-drop")&&hit.input===e.target&&!blocked(hit.input);
  doc.addEventListener("dragover",e=>{
    if(!hasFiles(e))return;
    const hit=resolveFileDrop(e.target);
    if(nativeDrop(hit,e)){
      if(active!==hit.zone){clear();active=hit.zone;active.classList.add("file-drop-active")}
      return; // Do not cancel the browser's native file-input dragover.
    }
    e.preventDefault();
    if(!hit||blocked(hit.input)){clear();if(e.dataTransfer)e.dataTransfer.dropEffect="none";return;}
    if(active!==hit.zone){clear();active=hit.zone;active.classList.add("file-drop-active")}
    e.dataTransfer.dropEffect="copy";
  },true);
  doc.addEventListener("dragleave",e=>{if(active&&(!e.relatedTarget||!active.contains(e.relatedTarget)))clear()},true);
  doc.addEventListener("dragend",clear);
  doc.addEventListener("drop",e=>{
    const hit=resolveFileDrop(e.target);
    if(!hasFiles(e)&&!hit){clear();return}
    if(nativeDrop(hit,e)){
      clear();
      const incoming=Array.from(e.dataTransfer?.files||[]);
      if(!hit.input.multiple&&incoming.length>1){
        e.preventDefault();onError("此处每次只能拖入一个文件",hit.input);
      }else if(incoming.some(f=>!acceptsFile(hit.input,f))){
        e.preventDefault();onError("此处不支持所选文件格式",hit.input);
      }
      return; // Native change event supplies the File after the default drop.
    }
    e.preventDefault();clear();
    if(!hit)return;
    e.stopPropagation?.();
    if(blocked(hit.input)){onError("当前上传入口不可用",hit.input);return}
    const data=e.dataTransfer;
    const files=Array.from(data?.files||[]);
    if(!files.length){
      for(const item of Array.from(data?.items||[])){
        if(item.kind==="file"){const file=item.getAsFile?.();if(file)files.push(file)}
      }
    }
    if(!files.length){onError("没有读取到实际文件，请先保存到本地，再从桌面或文件夹拖入",hit.input);return}
    if(!hit.input.multiple&&files.length!==1){onError("此处每次只能拖入一个文件",hit.input);return}
    if(files.some(f=>!acceptsFile(hit.input,f))){onError("此处不支持所选文件格式",hit.input);return}
    const sameFiles=()=>hit.input.files?.length===files.length&&files.every((f,i)=>{
      const current=hit.input.files[i];
      return current===f||(current?.name===f.name&&current?.size===f.size&&current?.lastModified===f.lastModified);
    });
    try{
      if(data?.files?.length===files.length)hit.input.files=data.files;
    }catch(_e){}
    if(!sameFiles()){
      try{
        const transfer=new DataTransferClass();
        files.forEach(f=>transfer.items.add(f));
        hit.input.files=transfer.files;
      }catch(_e){}
    }
    // The print form can consume a real File directly, even on browsers
    // that reject programmatic assignment to the native file input.
    if(!sameFiles()){
      if(typeof hit.input.modelhubAcceptDroppedFiles==="function"){
        hit.input.modelhubAcceptDroppedFiles(files);
        return;
      }
      onError("当前浏览器无法写入文件选择框，请点击选择文件",hit.input);return;
    }
    hit.input.dispatchEvent(new EventClass("input",{bubbles:true}));
    hit.input.dispatchEvent(new EventClass("change",{bubbles:true}));
    onSelected(files,hit.input);
  },true);
}

