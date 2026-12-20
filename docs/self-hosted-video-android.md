# Self-hosted video on Android — plan and honest status

Status: **scaffold/documentation only. No APK is built or shipped by
this change**, and nothing here should be read as an Android download
being available. Building and signing an Android package needs the
Android toolchain and a signing identity, which are not part of this
repository change; that is a remaining blocker, named plainly.

## Direction (owner, 2026-12-20)

Android first, then Apple, desktop after — as the **app experience**:
generate in the editor, watch real progress, edit (trim, captions,
soundtrack, cover, overlays), and publish through IFund automation
from the phone. Rendering happens wherever the member's hardware
allows, inside the same editor flow:

1. **Paired computer (average phones):** the phone queues the job; the
   member's own computer renders it through the IFund Connector
   (`tools/ifund-video-connector.py`, Wan2.2-TI2V-5B via ComfyUI —
   8 GB VRAM with offloading, 12 GB realistic, Apache 2.0, no native
   audio). This works today through the web app; the Android package
   wraps the same flow.
2. **On-device light model (flagship RAM only):** current evidence
   puts on-phone Wan rendering at roughly **12 GB RAM** for a light
   build (Wan 2.1 T2V-1.3B quantized/light, Apache 2.0, ~4.75 GB
   download), rendering 320×192 in about 13 minutes in one published
   test; 16 GB RAM reaches 832×480. A 5B light build (~7.95 GB) may
   run out of memory on 12 GB. Battery and heat limits are real, and
   generation needs a foreground service.
3. **Concierge:** no suitable hardware — the existing queue, same
   editor.

## Packaging plan (not yet built)

- Android package: the existing Capacitor shell (`apps/web`,
  `capacitor.config.json`, `build:android`) is the packaging route for
  the IFund app experience (editor/publish/agents) + optional
  on-device runtime module offered **only after a hardware check**
  (RAM, storage, thermal class) passes, with resolution/time
  expectations shown before any model download. Model weights download
  from the official source with checksum verification; IFund does not
  re-host weights. Pairing to a computer Connector uses the existing
  connector token flow (shown once, stored hashed server-side).
- Below the hardware threshold, the app offers pairing or concierge —
  never an on-device promise it cannot keep.
- Apple follows with the same tiering adapted to iOS background
  execution and App Store rules, verified at build time.
- Updates: version check against IFund, user-approved, never silent
  weight swaps.
- Excluded from any bundle: LTX-2.5 (32 GB+ VRAM, 32 GB RAM, 100 GB
  disk; community license caps free use and competing products) and
  other large/community-license models — bring-your-own on big GPUs
  only.

## Remaining blockers

- Android toolchain + signing identity + store/direct-download
  decision; benchmark the light model on real 12 GB/16 GB devices and
  publish measured times before promising any speed.
- Image-to-video on phone is unverified (the 1.3B light model is
  text-to-video); do not promise it until tested.
- Desktop bundle packaging (pinned ComfyUI portable runtime + Connector
  + workflow + model files) and 8 GB/12 GB benchmark publication.
