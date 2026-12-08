import { randomUUID } from "node:crypto";

export const resolutions = ["480p", "720p", "1080p"] as const;
export const ratios = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9", "adaptive"] as const;
export type Resolution = typeof resolutions[number];
export type VideoInput = {
  prompt: string; resolution?: Resolution; duration?: number; aspect_ratio?: typeof ratios[number];
  generate_audio?: boolean; seed?: number; task_type?: "auto" | "reference" | "edit" | "extend";
  images?: string[]; reference_images?: string[]; reference_videos?: string[]; reference_audios?: string[];
};
export interface Task {
  id: string;
  status: string;
  poll_after_seconds?: number;
  output?: { media: { url: string }[] };
  error_code?: string;
}

export function estimateCost(resolution: Resolution, outputSeconds: number, referenceSeconds = 0) {
  if (!resolutions.includes(resolution) || !Number.isFinite(outputSeconds) || outputSeconds <= 0 || outputSeconds > 45 ||
      !Number.isFinite(referenceSeconds) || referenceSeconds < 0 || referenceSeconds > 45)
    throw new Error("Expected a supported resolution, output (0–45s) and total reference video time (0–45s)");
  const seconds = Math.ceil(outputSeconds) + Math.ceil(referenceSeconds);
  const unit = { "480p":353, "720p":706, "1080p":1412 }[resolution];
  const regular = { "480p":500, "720p":1000, "1080p":2000 }[resolution];
  return { billable_seconds:seconds, beatapi_usd:seconds*unit/10000, list_usd:seconds*regular/10000,
    savings_usd:seconds*(regular-unit)/10000 };
}

export function buildPayload(input: VideoInput) {
  if (typeof input.prompt !== "string" || !input.prompt.trim() || Array.from(input.prompt).length > 20000)
    throw new Error("A prompt of 1–20000 characters is required");
  const { images, reference_images, reference_videos, reference_audios, task_type, aspect_ratio, duration } = input;
  const limits = { images:2, reference_images:50, reference_videos:10, reference_audios:10 } as const;
  for (const field of Object.keys(limits) as (keyof typeof limits)[]) {
    const urls = input[field];
    if (urls === undefined) continue;
    if (!Array.isArray(urls) || !urls.length || urls.length > limits[field] ||
        urls.some(url => typeof url !== "string" || new URL(url).protocol !== "https:"))
      throw new Error("Invalid HTTPS URL list: " + field);
  }
  const references = reference_images || reference_videos || reference_audios;
  if (images && references) throw new Error("Use frames or references separately");
  if (reference_audios && !reference_images && !reference_videos) throw new Error("Audio needs a reference image or video");
  if (task_type && !["auto","reference","edit","extend"].includes(task_type)) throw new Error("Unsupported task type");
  if (task_type === "reference" && !references) throw new Error("Reference mode needs reference inputs");
  if (task_type === "edit" || task_type === "extend") {
    if (!reference_videos || (aspect_ratio !== undefined && aspect_ratio !== "adaptive"))
      throw new Error("Edit and extend need reference video and its native aspect ratio");
  }
  if (aspect_ratio === "adaptive" && !reference_videos) throw new Error("Adaptive requires a reference video");
  if (aspect_ratio !== undefined && !ratios.includes(aspect_ratio)) throw new Error("Invalid aspect ratio");
  if (input.resolution !== undefined && !resolutions.includes(input.resolution)) throw new Error("Invalid resolution");
  if (duration !== undefined && (task_type === "edit" ? duration !== -1 : !Number.isInteger(duration) || duration < 4 || duration > 45))
    throw new Error("Invalid duration for this operation");
  if (input.seed !== undefined && (!Number.isInteger(input.seed) || input.seed < 0 || input.seed > 2147483647)) throw new Error("Invalid seed");
  if (input.generate_audio !== undefined && typeof input.generate_audio !== "boolean") throw new Error("Invalid generate_audio");
  return { ...input, model:"happywan" };
}

class HttpError extends Error {
  constructor(readonly status:number, readonly retryAfter:string|null) { super("BeatAPI HTTP " + status); }
}
const retryable = new Set([429,500,502,503,504]);
function retrySeconds(value:string|null, fallback:number) {
  if (!value) return fallback;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0,seconds);
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) ? Math.max(0,(stamp-Date.now())/1000) : fallback;
}

export class HappyWanClient {
  constructor(private key = process.env.BEATAPI_API_KEY, private transport: typeof fetch = fetch) {}
  private async request<T>(path:string, init:RequestInit, timeoutMs=30000):Promise<T> {
    if (!this.key) throw new Error("Set BEATAPI_API_KEY");
    const headers = new Headers(init.headers);
    headers.set("Authorization","Bearer " + this.key);
    const response = await this.transport("https://api.beatapi.io"+path, {
      ...init, headers, redirect:"error", signal:AbortSignal.timeout(Math.max(1,Math.ceil(timeoutMs)))
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new HttpError(response.status, response.headers.get("Retry-After"));
    }
    return (await response.json() as {data:T}).data;
  }
  async submit(input:VideoInput, idempotencyKey:string=randomUUID()) {
    return this.request<Task>("/v1/videos/tasks",{method:"POST",headers:{
      "Content-Type":"application/json","Idempotency-Key":idempotencyKey
    },body:JSON.stringify(buildPayload(input))});
  }
  async uploadFile(file:Blob, filename:string) {
    const form = new FormData();
    form.append("file",file,filename);
    return (await this.request<{url:string}>("/v1/files",{method:"POST",body:form})).url;
  }
  async getTask(id:string, timeoutMs?:number) {
    if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("Invalid task ID");
    return this.request<Task>("/v1/tasks/"+id,{},timeoutMs);
  }
  async waitForTask(id:string, timeoutSeconds=1800):Promise<Task> {
    if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) throw new Error("Invalid timeout");
    const end = Date.now()+timeoutSeconds*1000;
    let backoff = 1;
    while (Date.now()<end) {
      let delay:number;
      try {
        const task = await this.getTask(id,Math.min(30000,end-Date.now()));
        if (task.status === "succeeded") return task;
        if (task.status === "failed") throw new Error("HappyWan task failed: "+(task.error_code || "unknown"));
        delay = task.poll_after_seconds ?? 8;
        backoff = 1;
      } catch (error) {
        if (!(error instanceof HttpError) || !retryable.has(error.status)) throw error;
        delay = retrySeconds(error.retryAfter,backoff);
        backoff = Math.min(30,backoff*2);
      }
      const remaining = end-Date.now();
      await new Promise(resolve=>setTimeout(resolve,Math.max(0,Math.min(remaining,delay*1000+Math.random()*220))));
    }
    throw new Error("Polling timed out; resume with task ID "+id);
  }
}
