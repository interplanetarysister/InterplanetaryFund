# IFund Video Connector

`ifund-video-connector.py` renders your IFund videos on your own
computer. It polls IFund for jobs you queued with the
**My own server (self-hosted)** provider in Media Studio, renders each
one locally, and uploads the finished video to your private IFund
media library. Because it reaches out to IFund, your computer needs no
public address and no port forwarding.

Python 3.10+, standard library only — nothing to install.

## Quick start (ComfyUI)

1. Install and start [ComfyUI](https://docs.comfy.org/) on a computer
   with an NVIDIA GPU. Download the Wan2.2-TI2V-5B files into ComfyUI's
   model folders:
   - `wan2.2_ti2v_5B_fp16.safetensors` (diffusion models)
   - `umt5_xxl_fp8_e4m3fn_scaled.safetensors` (text encoders)
   - `wan2.2_vae.safetensors` (VAE)

   The model fits 8 GB VRAM with ComfyUI offloading; 12 GB is the
   realistic target. No native audio — add sound in the IFund editor.
2. In IFund Media Studio → Video → **My own server (self-hosted)**,
   choose **IFund Connector**, save, and copy the token shown once.
3. Run:

   ```sh
   IFUND_CONNECTOR_TOKEN=ifund_connector_... python3 ifund-video-connector.py
   ```

4. In Media Studio, **Test connection** confirms the Connector checked
   in. Then generate a video; it renders here and lands in your
   library labeled "Generated on your server".

Keep the token on this computer. It authorizes picking up and returning
your video jobs; saving the Connector setup in IFund replaces it.

The pinned workflow animates one start frame. An end frame or storyboard
requires a custom render command; the Connector refuses them in pinned
mode instead of dropping the input. Real hardware compatibility and
rendering speed must be validated on your machine.

## Your own render command

Skip ComfyUI and run anything that writes a video file:

```sh
IFUND_CONNECTOR_TOKEN=... python3 ifund-video-connector.py \
  --command './render.sh'
```

Your command runs with two environment variables:

- `IFUND_JOB_JSON` — path to a JSON file: `request_id`, `brief`
  (the generation brief), `prompt`, `mode`, `image_url`, `width`,
  `height`, `duration_seconds`, `fps`, `seed`, `model`.
- `IFUND_OUTPUT` — path your command must write the finished MP4/WebM
  to (40 MB cap; the video must have readable duration metadata and match
  the requested duration).

Exit non-zero to report the job failed with your console output in the
Connector log.

## Options

| Flag | Environment | Default |
| --- | --- | --- |
| `--token` | `IFUND_CONNECTOR_TOKEN` | — (required) |
| `--ifund-url` | `IFUND_URL` | `https://interplanetaryfund.com` |
| `--comfyui-url` | `COMFYUI_URL` | `http://127.0.0.1:8188` |
| `--comfyui-key` | `COMFYUI_API_KEY` | none |
| `--command` | `IFUND_RENDER_COMMAND` | none (use ComfyUI) |
| `--poll-seconds` | — | `10` |
| `--once` | — | off (check once, render at most one job, exit) |

## Android

There is no Android package of the Connector yet, and an average phone
cannot render these models itself (roughly 12 GB RAM is needed for a
light on-phone model, rendering small frames slowly). The Android app
experience — generate, edit, publish — pairs to this Connector running
on your computer. See `docs/self-hosted-video-android.md`.
