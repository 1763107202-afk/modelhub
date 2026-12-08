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
