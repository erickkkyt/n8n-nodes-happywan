import test from "node:test";
import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const {HappyWan,makeInput}=require("../dist/nodes/HappyWan/HappyWan.node.js");
test("node registration, edit and extend payloads",()=>{
  const node=new HappyWan();
  assert.equal(node.description.name,"happyWan");
  const fields={reference_videos:["https://example.org/v.mov"]};
  assert.equal(makeInput("edit","new lighting","720p",5,fields).duration,undefined);
  assert.equal(makeInput("extend","next shot","720p",7,fields).duration,7);
  assert.throws(()=>makeInput("generate","x","720p",5,{model:"other"}));
});
test("local operation produces paired n8n data without credentials",async()=>{
  const params={operation:"estimateCost",resolution:"480p",outputSeconds:8,referenceSeconds:0};
  const [rows]=await new HappyWan().execute.call({getInputData:()=>[{}],getNodeParameter:n=>params[n]});
  assert.equal(rows[0].json.beatapi_usd,.2824);
  assert.equal(rows[0].pairedItem.item,0);
});
test("workflow exports reference registered operations and connected nodes",()=>{
  for (const f of readdirSync("workflows")){
    const flow=JSON.parse(readFileSync("workflows/"+f));
    const names=new Set(flow.nodes.map(n=>n.name));
    assert.equal(names.size,flow.nodes.length);
    for(const [from,outputs] of Object.entries(flow.connections)){
      assert.ok(names.has(from));
      for(const target of outputs.main.flat())assert.ok(names.has(target.node));
    }
    for (const n of flow.nodes.filter(n=>n.type.startsWith("n8n-nodes-happywan."))) assert.equal(n.type,"n8n-nodes-happywan.happyWan");
  }
});
