# Mobile video upload + camera/gallery picker — design (2026-09-03)

## Goal
Field crew on the mobile web app (`/m`) can attach short videos wherever they can attach photos today, and can pick photos/videos from the phone's photo app as well as the camera.

## Scope
All five photo spots: breakdown report, detailing visit photos + Front/Back/OBU checklist, detailing expense receipts, customer claims, rental check-in/out.

## Caps
Video: `video/mp4 | quicktime | webm | 3gpp | x-m4v`, ≤ 100MB, ≤ 60s, ≤ 3 clips per picker. Images unchanged (10MB, downsampled to 1600px JPEG). Constants live in `src/lib/mediaKind.ts`.

## Capture (`MobilePhotoPicker`)
"Add" opens a sheet: Take Photo (`image/*` + `capture`), Record Video (`video/*` + `capture`), Choose from Gallery (`image/*,video/*`, multiple, no `capture` → OS photo app). Videos are validated client-side (`src/lib/mobile/video.ts`: duration via `<video>` metadata, size, count) and previewed with a duration badge. `PickedPhoto` gains `kind` + `durationSec`.

## Upload
Same endpoint `/api/mobile/photos`, same multipart field `photo` (offline queue replay untouched). Route allows video mimes with a 100MB cap, keeps 10MB for images, derives extension from mime (or filename when the browser sends an empty type). Storage path unchanged (SharePoint via Graph upload session, or local disk). Existing `mime_type` / `size_bytes` columns hold the metadata. `proxyClientMaxBodySize` raised to 110mb.

## Serving
`/api/media/*` and `/api/uploads/[id]` gain HTTP Range support for video (`src/server/media/rangeServe.ts`): local files stream with 206 partial responses; SharePoint-backed files forward the `Range` header to Graph and stream the upstream body. Images keep the existing buffered path.

## Display
`src/components/ui/MediaThumb.tsx` renders `<video preload="metadata">` (thumb) / `<video controls>` (full) for video URLs, `<img>` otherwise. Used by AttachmentGrid, PhotoLightbox, ClaimPhotoGrid, TimelineRow, RecoveryCaseDetail and the two mobile thumbnail strips. Voucher PDFs skip video URLs.

## Out of scope (v1)
Server transcoding, poster thumbnails, in-app recorder with bitrate control. iPhone HEVC `.mov` will not play in desktop Chrome (Edge/Safari fine).
