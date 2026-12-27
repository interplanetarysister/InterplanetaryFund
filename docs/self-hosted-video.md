# Generate video on your own server (self-hosted)

IFund Media Studio can send a video job to **your own computer** instead
of the IFund provider. Your machine renders it with a detailed open
video model, and the finished video lands in your private IFund media
library — ready to edit, attach to a campaign, and publish like any
other IFund media. It is free: IFund spends nothing, and your only cost
is your own electricity and hardware. It counts as one AI creation from
your plan allowance, the same as any generated video.

In Media Studio → Video, choose **My own server (self-hosted)**:
"Detailed video models on your own computer. Free — uses your GPU."

## Which setup fits you

### 1. IFund Connector (works at home, no port forwarding)

A small free Python script (`tools/ifund-video-connector.py`, standard
library only) runs next to ComfyUI on your computer and polls IFund for
your jobs. Nothing inbound is exposed, so a home computer behind a
router works as-is.

1. Install [ComfyUI](https://docs.comfy.org/) on a computer with an
   NVIDIA GPU (see model notes below) and start it.
2. Download the three model files into ComfyUI's model folders:
   - `wan2.2_ti2v_5B_fp16.safetensors` (diffusion models)
   - `umt5_xxl_fp8_e4m3fn_scaled.safetensors` (text encoders)
   - `wan2.2_vae.safetensors` (VAE)
3. In Media Studio → Video → My own server, choose **IFund Connector**
   and save. Copy the connector token shown once — it is not shown
   again, and saving again replaces it.
4. Run the Connector on the same computer as ComfyUI:

   ```sh
   IFUND_CONNECTOR_TOKEN=ifund_connector_... python3 ifund-video-connector.py
   ```

5. Back in Media Studio, tap **Test connection**. It reports honestly
   whether your Connector has checked in.
6. Generate. The job card shows it waiting for your server, then
   waiting for completion (elapsed time; the current Connector does not
   report rendering progress), then saved to your library with the
   label "Generated on your server".

You can also point the Connector at your own render command instead of
ComfyUI (`--command`); see `tools/ifund-video-connector.README.md`.

### 2. ComfyUI with a public https address

If your ComfyUI is already reachable at a public `https://` address
(for example through a tunnel you control), choose **ComfyUI**, paste
the address and test the connection. Direct setup does not send credentials.
For authenticated servers use the Connector; do not expose a private renderer merely to use this option. IFund submits the pinned Wan2.2-TI2V-5B workflow to
`/prompt`, polls `/history`, and downloads the result from `/view`.

IFund will not call private or local addresses (`192.168.…`,
`127.0.0.1`, `*.local`, cloud metadata addresses, plain `http://`) —
that is a security rule, not a bug. For a computer at home, use the
Connector. Literal IP ranges and blocked host names are checked before
each direct fetch and each redirect; this Worker cannot resolve and pin
the socket-level DNS result, so DNS rebinding at fetch time remains a
documented limitation. Cross-origin redirects never receive a job submission body. IFund never forwards a shared credential to a member server.

### 3. Custom API

Your own service can implement this contract over public https:

- `POST /jobs` with JSON `{ job_id, prompt, negative_prompt, width,
  height, duration_seconds, fps, seed, model, source_image_urls,
  callback_url, callback_secret }` → reply `{ accepted: true,
  server_job_id: "..." }`.
- `GET /jobs/:id` → `{ state: "queued" | "rendering" | "done" |
  "failed", progress?, result_url?, error? }`. `result_url` must be a
  public https link to an MP4 or WebM with readable duration metadata,
  within the requested length and the 40 MB library limit.
- `GET /health` → any 2xx (used by Test connection).
- Optional callback: instead of waiting for IFund to poll, POST
  `{ state: "done", result_url }` (or `{ state: "failed", error }`)
  to `callback_url` with header `x-ifund-signature` set to the hex
  HMAC-SHA256 of the exact request body, keyed by `callback_secret`.
- Direct requests do not include an IFund or member API key. Use the
  polling Connector and configure authentication locally if needed.

## The model: Wan2.2-TI2V-5B

The bundled workflow uses **Wan2.2-TI2V-5B**: one model for
text-to-video and image-to-video, Apache 2.0 including commercial use.
Per ComfyUI's official Wan 2.2 tutorial it fits **8 GB VRAM with
ComfyUI's native offloading**; treat **12 GB VRAM as the realistic
target** — offloading trades speed for fit, so 8 GB renders are slower.
It has **no native audio**; add narration, music, or effects with the
editor's soundtrack step after it lands in your library.

Other models you already run are bring-your-own: save your own ComfyUI
workflow (API format) in the setup form — the placeholders
`__IFUND_PROMPT__`, `__IFUND_NEGATIVE_PROMPT__`, `__IFUND_WIDTH__`,
`__IFUND_HEIGHT__`, `__IFUND_LENGTH__`, `__IFUND_FPS__`, and
`__IFUND_SEED__` are filled in per job — and name the model so the job
record shows what rendered it. You are responsible for your model
license. (For reference: LTX-2.5 needs 32 GB+ VRAM and its community
license caps free use, so it is not part of the IFund bundle; it remains
a bring-your-own option on big GPUs.)

## Android and phones — the honest version

Android is first for the **app experience**: generate, watch progress,
edit, and publish from your phone, with rendering on your own computer
through the Connector, or the concierge if you have no computer. That
works on an average phone today.

Rendering **on the phone itself** is not an average-phone feature.
Current evidence puts on-phone Wan rendering at roughly **12 GB RAM**
for a light model (Wan 2.1 1.3B), rendering small frames slowly
(320×192 took about 13 minutes in one published test) with real
battery and heat limits. IFund will only offer an on-device model
download after a hardware check on your phone passes, with the
resolution and time expectations shown before you download. If your
phone does not pass, the same app pairs to your computer or the
concierge — nothing is faked. See
`docs/self-hosted-video-android.md` for the packaging plan and its
current status.

## Limits and honest states

- Clip length 3–10 seconds, MP4 or WebM, up to the 40 MB private
  library video cap. At most 2 self-hosted jobs in flight per member.
- Progress is shown only when your server reports it; otherwise the
  job shows elapsed time. There is no fake preview.
- Server offline or render failed: the job shows the real error and
  stays retryable. IFund never substitutes a different video.
- No API key is requested for direct servers or forwarded from IFund.
  Existing encrypted credentials are preserved when editing configuration.
- The connector token is shown once and stored only as a hash. Saving
  the Connector setup again replaces it.
- Content rules are unchanged: illustrative scenes only, never pass AI
  people off as real, and confirm rights for any starting image.

## Image stills, end frames, and storyboards

Use the Image and Video project tools together to prepare your
start/end stills or storyboard before submitting a generation.

- Generate or edit stills with the IFund image generator/editor; they
  save to your library. In the Image tab, pick the exact start and end
  frames (type part of the file name to find a still), upload a still
  from another tool, or paste a public image link with a rights
  confirmation. New IFund-generated labels require a verified owner-bound server
  receipt. Uploaded stills and old/unverified provenance are not
  claimed as IFund-generated.
- In the Storyboard tab, sequence stills into up to 8 scenes, each with
  its own prompt and length, and reorder them. A custom API or custom Connector command must implement multi-scene
  rendering and stitching. The pinned ComfyUI workflow does not stitch
  scenes or use end frames; it rejects those inputs rather than dropping
  them. The concierge receives the brief for manual work. Actual
  completion depends on the renderer; storyboard stitching has not been
  demonstrated against a real server.
- Library stills stay private. The Connector downloads them from IFund
  with your connector token; a Custom API server fetches
  `start_frame.download_path` (likewise `end_frame` and each scene
  still) with header `x-ifund-frame-secret` set to the job's
  `callback_secret`; ComfyUI receives the stills as uploads (the pinned
  Wan2.2-TI2V-5B workflow animates from the start still — a compatible custom
  workflow can wire `__IFUND_START_IMAGE__` / `__IFUND_END_IMAGE__`).
- After a video finishes, Publish can extract a frame at a chosen
  second into your library: edit it in the image editor, or use it as
  the start frame to regenerate that segment.
