# HappyWan for n8n

Generate a HappyWan video in n8n Cloud or self-hosted n8n. Import the native HTTP workflow for a single clip, or install the community node for storyboard batches, edits, extensions and local cost estimates.

## Related Projects

[MCP server](https://github.com/erickkkyt/happywan-mcp) · [Python & Node SDK](https://github.com/erickkkyt/happywan-api-sdk) · [ComfyUI nodes](https://github.com/erickkkyt/comfyui-happywan) · [Prompt repository](https://github.com/BeatAPI/awesome-happywan-prompts) · [HappyWan API](https://beatapi.io/happywan-api) · [Video gallery](https://beatapi.io/happywan-prompts) · [Hosted MCP](https://beatapi.io/mcp)

## Run the native HTTP workflow on n8n Cloud or self-hosted n8n

1. Download [HappyWan 45s · native HTTP workflow](workflows/happywan-45s-native-http-workflow.json) and choose **Import from File** in n8n. All nodes are built in.
2. Create a **Bearer Auth** credential with your [BeatAPI dashboard key](https://beatapi.io/dashboard/apikeys). Enter the key alone in **Bearer Token**. Select the same credential on **Submit video** and **Get task**.
3. Edit the prompt in **Video settings**. The default request generates 45 seconds at 480p with audio. To try a shorter clip, change `duration` in **Submit video** to `4`.
4. Click **Execute Workflow** once. **Video result** returns `task_id` and `video_url`. Each new execution submits a paid job. A 45-second text-only run at 480p costs $1.5885 at the [documented rates](https://beatapi.io/blog/happywan-api-pricing).

**Submit video** sends one POST with an execution-specific idempotency key. **Get task** polls that ID, spacing requests using the API's poll interval or `Retry-After`. Temporary HTTP errors return to the waiting step. A failed task shows the gateway error code. After a polling timeout, use the ID from **Submit video** to resume querying the existing task.

## Install the community node from source (self-hosted n8n)

Use Node 22 and an n8n installation that allows custom community nodes. Build the package, install its local tarball in the user directory for that n8n instance, and restart n8n. For a container, run the install inside the persisted n8n user volume.

```sh
git clone https://github.com/erickkkyt/n8n-nodes-happywan
cd n8n-nodes-happywan
npm ci && npm test && npm pack
pkg="$PWD/n8n-nodes-happywan-1.0.0.tgz"
mkdir -p ~/.n8n/nodes
(cd ~/.n8n/nodes && npm install "$pkg")
```

Create a **BeatAPI (HappyWan)** credential using a [dashboard key](https://beatapi.io/dashboard/apikeys). Select the credential on each node that calls the service. Estimate Cost runs locally.

| Operation | What to supply | Output |
| --- | --- | --- |
| Generate | Prompt, duration, resolution, optional first/last frame URLs in `images` | Task ID |
| Reference | Prompt and public reference URLs in Video Options | Task ID |
| Edit | Prompt and `reference_videos` | Task ID at source length |
| Extend | Source video, prompt and new segment duration | Task ID for new segment |
| Get Task | Task ID, optional Wait for Completion | Status and `video_url` when ready |
| Estimate Cost | Resolution, output seconds, total video-reference seconds | USD total, regular price and savings |

Video Options accepts JSON, for example `{"reference_videos":["https://your-cdn.example/source.mp4"],"aspect_ratio":"adaptive","generate_audio":true}`. Set **Wait for Completion** to hold the execution open while the node polls. For long batches, persist IDs after submission and run Get Task separately. Provide a stable idempotency key to retry a row across executions.

## Import a community-node workflow

From the n8n workflows menu choose **Import from File**, then select a JSON download below.

- [Batch storyboard to 45-second video](workflows/batch-storyboard-to-45s-video.json) reads one JSON object per storyboard, submits a reference task per row, then polls each task and emits its URL. Replace the example rows with your spreadsheet reader. Each 45-second 480p output with image references costs $1.5885 at the [December 8 rates](https://beatapi.io/blog/happywan-api-pricing).
- [Edit and extend](workflows/video-edit-and-extend-pipeline.json) takes your public MP4/MOV URL, edits the clip, uses the edited URL as the next task’s video reference, and returns both the edited clip and continuation URL. The extension is a separate segment. Both submissions are billable.
