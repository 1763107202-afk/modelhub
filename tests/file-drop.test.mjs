import { test } from "node:test";
import { installFileDrop } from "../file-drop.js";

function runFileDropChecks(){
 const assert=(v,m)=>{if(!v)throw Error(m)};
 const events={},classes=new Set(),doc={addEventListener(n,cb){events[n]=cb}},input={accept:".pdf,.docx",disabled:false,multiple:false,matches:()=>false,dispatchEvent:e=>input.dispatched.push(e.type),dispatched:[]};
 const zone={querySelector:()=>input,classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)},contains:()=>false};
 const target={closest:s=>s==="[data-file-drop]"?zone:null};const errors=[];
 class FakeTransfer{constructor(){this.files=[];this.items={add:f=>this.files.push(f)}}}
 class FakeEvent{constructor(type){this.type=type}}
 const evt=(files,targetEl=target)=>({dataTransfer:{types:["Files"],files},target:targetEl,preventDefault(){this.prevented=true}});
 const good={name:"test.PDF",type:"application/pdf"},bad={name:"test.exe",type:"application/octet-stream"};
 installFileDrop(doc,{DataTransferClass:FakeTransfer,EventClass:FakeEvent,onError:m=>errors.push(m)});
 let e=evt([good]);events.dragover(e);assert(e.prevented&&classes.has("file-drop-active"),"drag highlight");
 events.drop(e);assert(input.files[0]===good&&input.dispatched.join(",")==="input,change"&&!classes.size,"single file selection");
 events.drop(evt([good,good]));assert(errors.length===1&&input.dispatched.length===2,"reject multiple");
 events.drop(evt([bad]));assert(errors.length===2&&input.dispatched.length===2,"reject unsupported");
 input.disabled=true;events.drop(evt([good]));assert(errors.length===3&&input.dispatched.length===2,"disabled");
 input.disabled=false;events.drop(evt([good],{closest:()=>null}));assert(input.dispatched.length===2,"outside drop");
 input.accept="image/*";events.drop(evt([{name:"a.png",type:"image/png"}]));assert(input.dispatched.length===4,"MIME wildcard");
 const bare={closest:s=>s==='input[type="file"]'?input:null};input.accept="";events.drop(evt([bad],bare));assert(input.files[0]===bad&&input.dispatched.length===6,"bare input");
}

test("file drop behavior", runFileDropChecks);

test("supports direct file lists, item-only drops, and explicit fallback",()=>{
 const events={},errors=[],received=[],doc={addEventListener(n,cb){events[n]=cb}};
 const file={name:"example.pdf",size:100,lastModified:123,type:"application/pdf"};
 const input={accept:".pdf",multiple:false,disabled:false,matches:()=>false,dispatchEvent:e=>received.push(e.type)};
 const zone={querySelector:()=>input,classList:{add(){},remove(){}},contains:()=>false};
 const target={closest:s=>s==="[data-file-drop]"?zone:null};
 class FakeEvent{constructor(type){this.type=type}}
 class FakeTransfer{constructor(){this.files=[];this.items={add:f=>this.files.push(f)}}}
 installFileDrop(doc,{EventClass:FakeEvent,DataTransferClass:FakeTransfer,onError:m=>errors.push(m)});
 const drop=dataTransfer=>events.drop({target,dataTransfer,preventDefault(){},stopPropagation(){}});
 drop({types:["Files"],files:[file]});
 if(input.files[0]!==file||received.join(",")!=="input,change")throw Error("direct selection");
 drop({types:["Files"],files:[],items:[{kind:"file",getAsFile:()=>file}]});
 if(received.length!==4)throw Error("item-only file");
 drop({types:["Files"],files:[],items:[]});
 if(errors.length!==1)throw Error("empty-file error");
 Object.defineProperty(input,"files",{get:()=>[],set:()=>{throw Error("blocked")}});
 input.modelhubAcceptDroppedFiles=files=>received.push(files[0].name);
 drop({types:["Files"],files:[file]});
 if(received.at(-1)!==file.name)throw Error("direct File fallback");
});

test("native print drop does not cancel browser file selection",()=>{
 const events={},classes=new Set(),errors=[],doc={addEventListener(n,cb){events[n]=cb}};
 const input={accept:".pdf",multiple:false,disabled:false,matches:()=>false,closest:s=>s==="[data-file-drop]"?zone:s==='input[type="file"]'?input:null};
 const zone={hasAttribute:s=>s==="data-native-file-drop",querySelector:()=>input,classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)},contains:()=>false};
 installFileDrop(doc,{onError:m=>errors.push(m)});
 const file={name:"desktop.pdf",type:"application/pdf"};
 const event=(files)=>({target:input,dataTransfer:{types:["Files"],files},preventDefault(){this.prevented=true}});
 let e=event([file]);events.dragover(e);
 if(e.prevented||!classes.has("file-drop-active"))throw Error("native dragover was intercepted");
 e=event([file]);events.drop(e);
 if(e.prevented||classes.size)throw Error("native drop was intercepted");
 e=event([file,file]);events.drop(e);
 if(!e.prevented||errors.length!==1)throw Error("multiple-file rejection failed");
});
