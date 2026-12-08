import test from "node:test";
import assert from "node:assert/strict";
import {HappyWanClient,buildPayload,estimateCost} from "../dist/nodes/HappyWan/client.js";
const clip="https://media.example/clip.mp4";
const ok=data=>new Response(JSON.stringify({data}));
test("estimate rounds output and total video time independently",()=>{
  assert.deepEqual(estimateCost("720p",8,1.2),{billable_seconds:10,beatapi_usd:.706,list_usd:1,savings_usd:.294});
  assert.equal(estimateCost("1080p",8).beatapi_usd,1.1296);
  assert.throws(()=>estimateCost("480p",NaN));
});
test("invalid input combinations fail before submission",()=>{
  for (const options of [{images:[clip],reference_images:[clip]},{reference_audios:[clip]},
    {reference_videos:Array(11).fill(clip)},{images:["http://example.org/i"]},{seed:-1},
    {task_type:"edit"},{task_type:"edit",reference_videos:[clip],duration:5},
    {task_type:"extend",reference_videos:[clip],aspect_ratio:"1:1"},{duration:3},
    {aspect_ratio:"adaptive"},{task_type:"reference"}])
    assert.throws(()=>buildPayload({prompt:"pan left",...options}));
});
test("70 references and frame pairs produce the required model payload",()=>{
  for(const options of [{images:[clip,clip]},{reference_images:Array(50).fill(clip),
    reference_videos:Array(10).fill(clip),reference_audios:Array(10).fill(clip)}])
    assert.equal(buildPayload({prompt:"test",...options}).model,"happywan");
});
test("POST preserves logical key, GET resumes after a 429 and returns video URL",async()=>{
  const calls=[];
  const replies=[ok({id:"t1",status:"queued"}),new Response(null,{status:429,headers:{"Retry-After":"0"}}),
    ok({id:"t1",status:"running",poll_after_seconds:0}),ok({id:"t1",status:"succeeded",output:{media:[{url:clip}]}})];
  const client=new HappyWanClient("fixture",async (url,init)=>{calls.push([url,init]);return replies.shift()});
  const task=await client.submit({prompt:"test"},"same-logical-task");
  assert.equal(calls[0][0],"https://api.beatapi.io/v1/videos/tasks");
  assert.equal(calls[0][1].headers.get("Idempotency-Key"),"same-logical-task");
  const result=await client.waitForTask(task.id);
  assert.equal(result.output.media[0].url,clip);
  assert.equal(calls.length,4);
  assert.equal(calls[3][0],"https://api.beatapi.io/v1/tasks/t1");
});
test("multipart uploads return data.url",async()=>{
  const client=new HappyWanClient("fixture", async (url,init)=>{
    assert.ok(url.endsWith("/v1/files"));
    assert.equal(await init.body.get("file").text(),"sample");
    return ok({url:clip});
  });
  assert.equal(await client.uploadFile(new Blob(["sample"]),"clip.mov"),clip);
});
test("error code survives failed task, and long Retry-After respects deadline",async()=>{
  const failed=new HappyWanClient("fixture",async()=>ok({status:"failed",error_code:"invalid_media"}));
  await assert.rejects(failed.waitForTask("abc"),/invalid_media/);
  const busy=new HappyWanClient("fixture",async()=>new Response(null,{status:503,headers:{"Retry-After":"900"}}));
  await assert.rejects(busy.waitForTask("abc",0.02),/timed out/);
});
