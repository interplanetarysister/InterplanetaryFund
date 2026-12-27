#!/usr/bin/env python3
"""IFund Video Connector — render IFund videos on your own computer.

The Connector polls IFund for video jobs you queued with the
"My own server (self-hosted)" provider, renders each one locally, and
uploads the finished MP4/WebM back to your private IFund media library.
Because the Connector reaches out to IFund, your computer needs no
public address and no port forwarding.

Standard library only — Python 3.10+, nothing to install.

Setup:
  1. In IFund Media Studio -> Video, choose "My own server
     (self-hosted)", type "IFund Connector", and save. Copy the
     connector token shown once.
  2. Start ComfyUI on this computer (default http://127.0.0.1:8188)
     with the Wan2.2-TI2V-5B model files installed, or prepare your own
     render command (see --command below).
  3. Run:
       IFUND_CONNECTOR_TOKEN=ifund_connector_... python3 ifund-video-connector.py

Options (flags override environment variables):
  --token        Connector token        (IFUND_CONNECTOR_TOKEN)
  --ifund-url    IFund base URL         (IFUND_URL, default https://interplanetaryfund.com)
  --comfyui-url  Local ComfyUI URL      (COMFYUI_URL, default http://127.0.0.1:8188)
  --comfyui-key  Local ComfyUI API key  (COMFYUI_API_KEY, optional)
  --command      Your own render command instead of ComfyUI. It runs
                 with IFUND_JOB_JSON (path to a JSON file describing
                 the job) and IFUND_OUTPUT (path the finished video
                 must be written to) in its environment.
  --poll-seconds Seconds between checks (default 10)
  --once         Check once, render at most one job, then exit.

The token is a secret for your account's video queue: keep it on this
computer, never paste it into chat or commit it to a repository.
"""

import argparse
import json
import mimetypes
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

MODEL_FILES = {
    "unet": "wan2.2_ti2v_5B_fp16.safetensors",
    "clip": "umt5_xxl_fp8_e4m3fn_scaled.safetensors",
    "vae": "wan2.2_vae.safetensors",
}
NEGATIVE_PROMPT = "blurry, distorted, watermark, text, letters, logo, low quality, deformed hands"
MAX_VIDEO_BYTES = 40 * 1024 * 1024  # IFund private library video cap


def log(message):
    print(time.strftime("[%H:%M:%S]"), message, flush=True)


def http_json(url, token=None, body=None, timeout=30):
    headers = {"Accept": "application/json"}
    if token:
        headers["x-ifund-connector-token"] = token
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, data=data, headers=headers,
                                     method="POST" if data is not None else "GET")
    with urllib.request.urlopen(request, timeout=timeout) as response:
        raw = response.read()
        return json.loads(raw) if raw else {}


def build_workflow(job, image_name=None):
    """Pinned Wan2.2-TI2V-5B workflow, mirroring worker/selfHostedVideo.js."""
    width = int(job.get("width") or 480)
    height = int(job.get("height") or 848)
    fps = int(job.get("fps") or 24)
    length = max(9, int(job.get("duration_seconds") or 5) * fps + 1)
    latent = {"width": width, "height": height, "length": length,
              "batch_size": 1, "vae": ["3", 0]}
    if image_name:
        latent["start_image"] = ["10", 0]
    workflow = {
        "1": {"class_type": "UNETLoader",
              "inputs": {"unet_name": MODEL_FILES["unet"], "weight_dtype": "default"}},
        "2": {"class_type": "CLIPLoader",
              "inputs": {"clip_name": MODEL_FILES["clip"], "type": "wan"}},
        "3": {"class_type": "VAELoader", "inputs": {"vae_name": MODEL_FILES["vae"]}},
        "4": {"class_type": "CLIPTextEncode",
              "inputs": {"text": job.get("brief") or job.get("prompt") or "", "clip": ["2", 0]}},
        "5": {"class_type": "CLIPTextEncode",
              "inputs": {"text": NEGATIVE_PROMPT, "clip": ["2", 0]}},
        "6": {"class_type": "Wan22ImageToVideoLatent", "inputs": latent},
        "7": {"class_type": "KSampler", "inputs": {
            "seed": int(job.get("seed") or 0), "steps": 20, "cfg": 5.0,
            "sampler_name": "uni_pc", "scheduler": "simple", "denoise": 1.0,
            "model": ["1", 0], "positive": ["4", 0], "negative": ["5", 0],
            "latent_image": ["6", 0]}},
        "8": {"class_type": "VAEDecode", "inputs": {"samples": ["7", 0], "vae": ["3", 0]}},
        "9": {"class_type": "SaveVideo", "inputs": {
            "video": ["11", 0], "filename_prefix": "ifund-self-hosted",
            "format": "mp4", "codec": "h264"}},
        "11": {"class_type": "CreateVideo", "inputs": {"images": ["8", 0], "fps": fps}},
    }
    if image_name:
        workflow["10"] = {"class_type": "LoadImage", "inputs": {"image": image_name}}
    return workflow


def comfy_headers(api_key):
    return {"Authorization": "Bearer " + api_key} if api_key else {}


def fetch_frame_bytes(frame, ifund_url, token):
    """Bytes for one start/end/scene still: a library still is downloaded
    from IFund with the connector token (it has no public URL); an
    external still is fetched from its link."""
    if not frame:
        return None, None
    if frame.get("download_path"):
        request = urllib.request.Request(
            ifund_url + frame["download_path"],
            headers={"x-ifund-connector-token": token})
    elif frame.get("url"):
        request = urllib.request.Request(frame["url"])
    else:
        return None, None
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read(10 * 1024 * 1024 + 1)
        content_type = response.headers.get_content_type()
    if not data or len(data) > 10 * 1024 * 1024:
        raise RuntimeError("frame still is empty or larger than 10 MB")
    return data, content_type


def comfy_upload_image(comfy_url, api_key, image_url, request_id,
                       frame=None, ifund_url=None, token=None, slot="start"):
    """Hand ComfyUI the member's exact frame still (library or link)."""
    if frame:
        data, content_type = fetch_frame_bytes(frame, ifund_url, token)
    else:
        with urllib.request.urlopen(image_url, timeout=60) as response:
            data = response.read(10 * 1024 * 1024 + 1)
            content_type = response.headers.get_content_type()
    if not data or len(data) > 10 * 1024 * 1024:
        raise RuntimeError("starting image is empty or larger than 10 MB")
    extensions = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif"}
    if content_type not in extensions:
        raise RuntimeError("frame still type is unsupported")
    filename = "ifund-%s-%s.%s" % (slot, request_id, extensions[content_type])
    boundary = "ifund-" + uuid.uuid4().hex
    body = b"".join([
        ("--%s\r\n" % boundary).encode(),
        ('Content-Disposition: form-data; name="image"; filename="%s"\r\n' % filename).encode(),
        ("Content-Type: %s\r\n\r\n" % (content_type or "image/jpeg")).encode(),
        data, b"\r\n",
        ("--%s\r\n" % boundary).encode(),
        b'Content-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n',
        ("--%s--\r\n" % boundary).encode(),
    ])
    headers = {"Content-Type": "multipart/form-data; boundary=" + boundary}
    headers.update(comfy_headers(api_key))
    request = urllib.request.Request(comfy_url + "/upload/image", data=body,
                                     headers=headers, method="POST")
    with urllib.request.urlopen(request, timeout=60) as response:
        uploaded = json.loads(response.read())
    name = uploaded.get("name")
    if not name:
        raise RuntimeError("ComfyUI did not accept the starting image")
    subfolder = uploaded.get("subfolder") or ""
    return (subfolder + "/" + name) if subfolder else name


def render_with_comfyui(job, comfy_url, api_key, ifund_url=None, token=None):
    # Unified image+video: animate from the member's exact start still.
    # The pinned Wan workflow takes a start image; an end still and
    # storyboard scenes ride the brief (a custom render command receives
    # them in the job JSON with local frame files).
    if job.get("end_frame") or job.get("scenes"):
        raise RuntimeError("The bundled ComfyUI workflow only animates a start frame. Use --command for an end frame or storyboard, or choose another renderer.")
    image_name = None
    start_frame = job.get("start_frame")
    if start_frame:
        image_name = comfy_upload_image(
            comfy_url, api_key, None, job["request_id"],
            frame=start_frame, ifund_url=ifund_url, token=token, slot="start")
    elif job.get("mode") == "image" and job.get("image_url"):
        image_name = comfy_upload_image(comfy_url, api_key, job["image_url"], job["request_id"])
    payload = {"prompt": build_workflow(job, image_name),
               "client_id": "ifund-connector-" + job["request_id"]}
    headers = {"Content-Type": "application/json"}
    headers.update(comfy_headers(api_key))
    request = urllib.request.Request(comfy_url + "/prompt",
                                     data=json.dumps(payload).encode(),
                                     headers=headers, method="POST")
    with urllib.request.urlopen(request, timeout=60) as response:
        prompt_id = json.loads(response.read()).get("prompt_id")
    if not prompt_id:
        raise RuntimeError("ComfyUI did not accept the job (check the model files are installed)")
    log("Rendering on your ComfyUI (prompt %s)..." % prompt_id)
    deadline = time.time() + 2 * 60 * 60
    while time.time() < deadline:
        time.sleep(5)
        request = urllib.request.Request(
            comfy_url + "/history/" + urllib.parse.quote(prompt_id),
            headers=comfy_headers(api_key))
        with urllib.request.urlopen(request, timeout=30) as response:
            history = json.loads(response.read() or b"{}")
        entry = history.get(prompt_id)
        if not entry:
            continue
        status = entry.get("status") or {}
        if status.get("status_str") == "error":
            raise RuntimeError("ComfyUI reported an error while rendering; check its console")
        for output in (entry.get("outputs") or {}).values():
            files = (output.get("videos") or []) + (output.get("gifs") or []) + (output.get("images") or [])
            for file in files:
                filename = file.get("filename") or ""
                if filename.lower().endswith((".mp4", ".webm")):
                    params = urllib.parse.urlencode({
                        "filename": filename,
                        "subfolder": file.get("subfolder") or "",
                        "type": file.get("type") or "output"})
                    request = urllib.request.Request(
                        comfy_url + "/view?" + params, headers=comfy_headers(api_key))
                    with urllib.request.urlopen(request, timeout=300) as response:
                        data = response.read(MAX_VIDEO_BYTES + 1)
                    if len(data) > MAX_VIDEO_BYTES:
                        raise RuntimeError("finished video is larger than the 40 MB library limit")
                    return data, ("video/webm" if filename.lower().endswith(".webm") else "video/mp4")
        if status.get("completed"):
            raise RuntimeError("ComfyUI finished but produced no MP4/WebM file")
    raise RuntimeError("rendering timed out after 2 hours")


def render_with_command(job, command, ifund_url=None, token=None):
    with tempfile.TemporaryDirectory() as tmp:
        # Download frame stills next to the job JSON so a custom renderer
        # can animate the exact start/end/scene stills.
        frame_files = {}
        slots = [("start", job.get("start_frame")), ("end", job.get("end_frame"))]
        slots += [("scene-%d" % (i + 1), (scene or {}).get("frame"))
                  for i, scene in enumerate(job.get("scenes") or [])]
        for slot, frame in slots:
            data, _ = fetch_frame_bytes(frame, ifund_url, token)
            if data:
                path = os.path.join(tmp, "frame-%s.jpg" % slot)
                with open(path, "wb") as handle:
                    handle.write(data)
                frame_files[slot] = path
        if frame_files:
            job = dict(job, frame_files=frame_files)
        job_path = os.path.join(tmp, "job.json")
        output_path = os.path.join(tmp, "output.mp4")
        with open(job_path, "w", encoding="utf-8") as handle:
            json.dump(job, handle)
        env = dict(os.environ, IFUND_JOB_JSON=job_path, IFUND_OUTPUT=output_path)
        log("Running your render command...")
        result = subprocess.run(command, shell=True, env=env, timeout=2 * 60 * 60)
        if result.returncode != 0:
            raise RuntimeError("your render command exited with code %d" % result.returncode)
        if not os.path.exists(output_path):
            raise RuntimeError("your render command did not write IFUND_OUTPUT")
        with open(output_path, "rb") as handle:
            data = handle.read(MAX_VIDEO_BYTES + 1)
        if len(data) > MAX_VIDEO_BYTES:
            raise RuntimeError("finished video is larger than the 40 MB library limit")
        guessed, _ = mimetypes.guess_type(output_path)
        return data, guessed if guessed in ("video/mp4", "video/webm") else "video/mp4"


def upload_result(ifund_url, token, request_id, data, content_type):
    request = urllib.request.Request(
        "%s/api/ai/videos/self-hosted/jobs/%s/complete" % (ifund_url, request_id),
        data=data, method="POST",
        headers={"x-ifund-connector-token": token, "Content-Type": content_type})
    with urllib.request.urlopen(request, timeout=300) as response:
        return json.loads(response.read() or b"{}")


def report_failure(ifund_url, token, request_id, reason):
    try:
        http_json("%s/api/ai/videos/self-hosted/jobs/%s/fail" % (ifund_url, request_id),
                  token=token, body={"reason": str(reason)[:240]})
    except Exception as error:  # the job stays queued; a later run can retry
        log("Could not report the failure to IFund: %s" % error)


def main():
    parser = argparse.ArgumentParser(description="IFund Video Connector")
    parser.add_argument("--token", default=os.environ.get("IFUND_CONNECTOR_TOKEN", ""))
    parser.add_argument("--ifund-url", default=os.environ.get("IFUND_URL", "https://interplanetaryfund.com"))
    parser.add_argument("--comfyui-url", default=os.environ.get("COMFYUI_URL", "http://127.0.0.1:8188"))
    parser.add_argument("--comfyui-key", default=os.environ.get("COMFYUI_API_KEY", ""))
    parser.add_argument("--command", default=os.environ.get("IFUND_RENDER_COMMAND", ""))
    parser.add_argument("--poll-seconds", type=int, default=10)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    if not args.token:
        parser.error("set IFUND_CONNECTOR_TOKEN or pass --token (from Media Studio -> Video -> My own server)")
    ifund_url = args.ifund_url.rstrip("/")
    comfy_url = args.comfyui_url.rstrip("/")
    log("IFund Video Connector started. Waiting for jobs from your account...")
    log("Rendering with: %s" % ("your command" if args.command else "ComfyUI at " + comfy_url))
    while True:
        try:
            pending = http_json(ifund_url + "/api/ai/videos/self-hosted/pending",
                                token=args.token, timeout=30)
            jobs = pending.get("jobs") or []
        except urllib.error.HTTPError as error:
            log("IFund refused the connector token (HTTP %d). Save the Connector setup again in Media Studio for a fresh token." % error.code)
            return 1
        except Exception as error:
            log("Could not reach IFund (%s). Retrying..." % error)
            jobs = []
        for job in jobs[:1]:
            request_id = job["request_id"]
            log("Job %s: %s" % (request_id, (job.get("prompt") or "")[:80]))
            try:
                if args.command:
                    data, content_type = render_with_command(job, args.command, ifund_url, args.token)
                else:
                    data, content_type = render_with_comfyui(job, comfy_url, args.comfyui_key, ifund_url, args.token)
                result = upload_result(ifund_url, args.token, request_id, data, content_type)
                state = (result.get("job") or {}).get("state")
                log("Uploaded. IFund job state: %s" % state)
            except Exception as error:
                log("Job failed: %s" % error)
                report_failure(ifund_url, args.token, request_id, error)
        if args.once:
            return 0
        time.sleep(max(2, args.poll_seconds))


if __name__ == "__main__":
    sys.exit(main())
