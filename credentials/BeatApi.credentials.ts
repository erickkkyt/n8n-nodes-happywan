import type { ICredentialType, INodeProperties } from "n8n-workflow";

export class BeatApi implements ICredentialType {
  name = "beatApiHappyWan";
  displayName = "BeatAPI (HappyWan)";
  documentationUrl = "https://docs.beatapi.io/api-reference/video-api/happywan";
  properties: INodeProperties[] = [{
    displayName:"API Key", name:"apiKey", type:"string", typeOptions:{password:true}, default:"", required:true
  }];
}
