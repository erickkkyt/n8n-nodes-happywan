import type { IDataObject, IExecuteFunctions, INodeExecutionData, INodeProperties, INodeType, INodeTypeDescription } from "n8n-workflow";
import { NodeOperationError } from "n8n-workflow";
import { buildPayload, estimateCost, HappyWanClient, resolutions, type Resolution, type VideoInput } from "./client";

const actions = ["generate","reference","edit","extend"];
const during = (operation:string[]) => ({show:{operation}});
const names = ["Generate","Reference","Edit","Extend","Get Task","Estimate Cost"];
const operations = [...actions,"getTask","estimateCost"];
const optionsField:INodeProperties = {
  displayName:"Video Options",name:"videoOptions",type:"json",default:"{}",displayOptions:during(actions),
  description:"JSON object with images, reference_images, reference_videos, reference_audios, aspect_ratio, seed or generate_audio"
};

export function makeInput(operation:string,prompt:string,resolution:Resolution,duration:number,raw:unknown):VideoInput {
  const extra = typeof raw === "string" ? JSON.parse(raw) : raw;
  const allowed = ["images","reference_images","reference_videos","reference_audios","aspect_ratio","seed","generate_audio"];
  if (!extra || Array.isArray(extra) || typeof extra !== "object" || Object.keys(extra).some(k=>!allowed.includes(k)))
    throw new Error("Unsupported Video Options. Use the documented optional fields.");
  return buildPayload({...extra,prompt,resolution,task_type:operation === "generate" ? "auto" : operation,
    ...(operation === "edit" ? {} : {duration})});
}

export class HappyWan implements INodeType {
  description:INodeTypeDescription = {
    displayName:"HappyWan",name:"happyWan",group:["transform"],version:1,
    description:"Generate and edit cloud video with BeatAPI",defaults:{name:"HappyWan"},
    inputs:["main"],outputs:["main"],
    credentials:[{name:"beatApiHappyWan",required:true,displayOptions:during([...actions,"getTask"])}],
    properties:[
      {displayName:"Operation",name:"operation",type:"options",noDataExpression:true,default:"generate",
        options:operations.map((value,i)=>({name:names[i],value,action:names[i]}))},
      {displayName:"Prompt",name:"prompt",type:"string",typeOptions:{rows:3},default:"",required:true,displayOptions:during(actions)},
      {displayName:"Resolution",name:"resolution",type:"options",options:resolutions.map(value=>({name:value,value})),
        default:"720p",displayOptions:during([...actions,"estimateCost"])},
      {displayName:"Duration (Seconds)",name:"duration",type:"number",default:5,typeOptions:{minValue:4,maxValue:45},
        displayOptions:during(["generate","reference","extend"])},
      optionsField,
      {displayName:"Idempotency Key",name:"idempotencyKey",type:"string",default:"",displayOptions:during(actions),
        description:"Provide a stable unique value to deduplicate the same input across workflow executions"},
      {displayName:"Task ID",name:"taskId",type:"string",required:true,default:"",displayOptions:during(["getTask"])},
      {displayName:"Wait for Completion",name:"wait",type:"boolean",default:false,displayOptions:during([...actions,"getTask"])},
      {displayName:"Output Seconds",name:"outputSeconds",type:"number",default:5,typeOptions:{minValue:0.01,maxValue:45,numberPrecision:2},displayOptions:during(["estimateCost"])},
      {displayName:"Total Reference Video Seconds",name:"referenceSeconds",type:"number",default:0,typeOptions:{minValue:0,maxValue:45,numberPrecision:2},displayOptions:during(["estimateCost"])}
    ]
  };

  async execute(this:IExecuteFunctions):Promise<INodeExecutionData[][]> {
    const results:INodeExecutionData[]=[];
    for (let i=0;i<this.getInputData().length;i++) {
      const param = (name:string, fallback?:any) => this.getNodeParameter(name,i,fallback);
      try {
        const operation=String(param("operation"));
        let data:IDataObject;
        if (operation === "estimateCost") {
          data=estimateCost(param("resolution") as Resolution,Number(param("outputSeconds")),Number(param("referenceSeconds")));
        } else {
          const credential=await this.getCredentials("beatApiHappyWan",i);
          const client=new HappyWanClient(String(credential.apiKey));
          const wait=Boolean(param("wait"));
          let task;
          if (operation === "getTask") {
            const id=String(param("taskId"));
            task=wait ? await client.waitForTask(id) : await client.getTask(id);
          } else {
            const input=makeInput(operation,String(param("prompt")),param("resolution") as Resolution,
              operation === "edit" ? -1 : Number(param("duration")),param("videoOptions"));
            const key=String(param("idempotencyKey","")) || [this.getExecutionId(),this.getNode().id,this.evaluateExpression("={{$runIndex}}",i),i].join("-");
            task=await client.submit(input,key);
            if (wait) task=await client.waitForTask(task.id);
          }
          data={...task,video_url:task.output?.media?.[0]?.url ?? null};
        }
        results.push({json:data,pairedItem:{item:i}});
      } catch (err) {
        const error=err instanceof Error ? err : new Error(String(err));
        if (!this.continueOnFail()) throw new NodeOperationError(this.getNode(),error,{itemIndex:i});
        results.push({json:{error:error.message},pairedItem:{item:i}});
      }
    }
    return [results];
  }
}
