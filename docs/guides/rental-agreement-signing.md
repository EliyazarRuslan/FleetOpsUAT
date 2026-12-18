# Rental agreement signing — staff guide

For: Command Center office staff (web) and CCRs (phone app at `/m`).
Feature: the customer signs the rental agreement on the CCR's phone at handover.

> The pictures in this guide come from a test run on UAT. All names, plates and
> ID numbers in them are made-up test data.

---

## 1. What it is

- The office uploads the **scanned** rental agreement PDF to the job and marks it for signing.
- At the Open Rental handover, the customer signs the **Hirer** section on the CCR's phone.
  The CCR is the witness automatically.
- FleetOps writes the signature, name, designation, masked NRIC (`XXXXX123A`), witness name
  and date into the PDF, and adds a **Signing record** page at the end.
- The car cannot be marked **Delivered** (or handed out from the Rentals lane) until the
  agreement is signed, or the CCR records **Can't get signature** with a reason.

Which jobs: **Open Rental** and **Open-Close** jobs only.

---

## 2. Office (Command Center)

### 2.1 Attach the agreement and ask for a signature

1. In Command Center, expand the job card and go to the attachments area.
2. Click **+ Add attachments**. A panel opens that says **Drag files here**.
3. Drag the PDF onto the panel, or click **Browse files**.
   - You can add several files at once: PDF or photos, up to 10 files, 10 MB each.
4. Under the PDF, tick **Customer signs this on the CCR phone**.
   - Only one PDF per upload can be ticked.
   - The tickbox only shows on Open Rental / Open-Close jobs that do not already have an
     active agreement.
5. Click **Upload** (or **Upload 2 files**, etc.).

![Drop panel with the PDF picked and "Customer signs this on the CCR phone" ticked](rental-agreement-signing/office-01-add-attachments-tick.png)

After upload you see **Uploaded 1 attachment. Place the signature box to send it to the
CCR phone.** and the placement window opens.

**Which PDFs can be signed:** only scanned PDFs (from the office scanner — each page is a
picture). If the file cannot be used for signing, it is still attached as a normal file and
you see a yellow message starting **Signing not started:** with the reason, for example:

| Message | What to do |
|---------|-----------|
| Only scanned PDFs can be signed on the phone for now. | Print and scan the agreement, then upload the scan. |
| PDFs over 9 MB cannot be signed. | Rescan at a lower resolution or in black and white. |
| Password-protected PDFs can't be signed. | Upload an unprotected scan. |
| This PDF already has digital signatures. | Upload a plain scan instead. |
| PDFs over 30 pages can't be signed. | Upload only the agreement pages. |
| This job already has an active signing. | The job already has an agreement. Replace or void that one first. |
| Only Open Rental or Open-Close jobs can request a signature. | Check the job type. |

If the car is already handed over you also see: **The car is already handed over — the CCR
can still sign while the visit is open.**

### 2.2 Place the signature box

The window **Place the customer's signature** shows the pages of the PDF.

1. The **last page** is picked and the **Signature** box is already placed over the usual
   Hirer signature area.
2. Check that the box sits over the line under **SIGNED for and on behalf of the Hirer by**.
3. If it does not:
   - Drag the box to move it, or drag a corner to resize it.
   - Or click the box and use the arrow keys (hold Shift for bigger steps).
   - If the scan ends with a blank page, click the right page on the left.
   - **Reset to default** puts the box back where it started.
4. Click **Confirm**. You see **Sent to the CCR phone for the customer to sign.**

![Placement window with the Signature box over the Hirer section](rental-agreement-signing/office-02-place-signature-box.png)

Leave the box over the signature line only. FleetOps prints the name, designation, NRIC,
witness and date on the lines under the box by itself.

**Cancel signing** closes the window and stops the signing. The PDF stays attached as a
normal file (**Signing cancelled. The PDF stays attached.**).

If you close the window without confirming, the badge says **Place signature box** and a
**Place signature box** button lets you open it again.

### 2.3 What the badges mean

The badge shows on the PDF tile (short text) and next to **Rental agreement** (full text).

| Full badge | Short (tile) | Colour | Meaning |
|-----------|--------------|--------|---------|
| Place signature box | Place box | Amber | Uploaded, but the box is not confirmed yet. The phone does not see it. |
| Awaiting signature | Awaiting | Amber | Sent to the CCR phone. Delivered is held until it is signed. |
| Awaiting signature — no open visit | No open visit | Amber | Still unsigned, but no CCR has an open handover visit on this job any more, so no phone can sign it. |
| Job failed — not signed | Job failed | Red | The job was marked failed before the customer signed. |
| Signed by *name* — preparing PDF | Signed | Green | Signed. FleetOps is making the signed PDF (usually seconds). |
| Signed by *name* | Signed | Green | Done. **Download signed** is available. |
| Signed — stamping failed (Retry) | Stamp failed | Red | The signature is saved but the signed PDF could not be made. Click **Retry**. |
| Agreement unsigned — *reason* | Unsigned | Red | The CCR chose **Can't get signature**. The reason is Customer refused, Signatory absent or Other; any note shows underneath. |
| Voided | Voided | Grey | Cancelled by the office. Kept for history. |
| Replaced | Replaced | Grey | An older PDF that was replaced before signing. Kept for history. |

![Awaiting signature, with Replace PDF and Download original](rental-agreement-signing/office-03-awaiting-signature.png)

When signed, the designation and masked NRIC show next to the badge, for example
`Manager · XXXXX456B`.

### 2.4 Actions

| Button / link | When you see it | What it does |
|---------------|-----------------|--------------|
| **Replace PDF** | Awaiting signature only | Pick a new PDF. The old one becomes **Replaced**. Place the box again (**PDF replaced. Place the signature box again.**). |
| **Void** | Signed or Agreement unsigned | Cancels the agreement. You must type a reason (3–300 characters). The record stays in history. Then upload a new PDF to collect a new signature. |
| **Retry** | Stamping failed, or "preparing PDF" for more than about a minute | Makes the signed PDF again. Shows **Signed copy saved.** when it works. |
| **Download original** | Always | The PDF as uploaded. |
| **Download signed** | After signing | The signed PDF with the signing record page. |

Notes:

- **Void** needs the permission **Void Signed Agreements** (branch managers and super admins
  by default). If you don't see Void, ask one of them.
- Agreement files have no **Remove** (×) button. Void the agreement instead.
- You cannot replace a PDF after it is signed. Void it first, then upload the new one.

![Void dialog with a reason](rental-agreement-signing/office-05-void-dialog.png)

![Unsigned agreement with the Void button](rental-agreement-signing/office-04-agreement-unsigned.png)

After a void and a new upload, the history stays on the tiles:

![Voided, Replaced and Signed tiles with Download signed](rental-agreement-signing/office-06-signed-with-history.png)

### 2.5 "No open visit"

The phone can only sign while a CCR has an open handover visit on the job (Open Rental or
Open-Close leg not yet submitted). Signing still works after Delivered, until the CCR taps
**Submit Job**. After that the badge says **Awaiting signature — no open visit**.

To get it signed then: arrange a new visit for the customer, or **Void** it and handle the
agreement on paper.

---

## 3. CCR (phone app)

### 3.1 See that a document needs signing

On **Jobs**, the job card shows a gold **1 document to sign** tag when the office has sent
an agreement and you hold the open handover on that job.

![Job card with "1 document to sign"](rental-agreement-signing/ccr-01-document-to-sign.png)

**Tip:** open the job once while you have signal. The agreement pages are then saved on the
phone, so the customer can sign even with no signal at the handover.

### 3.2 Delivered is held

On the job form, **Delivered** is greyed out and says **Customer must sign the rental
agreement.** Tap **Get agreement signed**. The job is saved first, then the
**Rental agreement** screen opens.

![Delivered held with "Get agreement signed"](rental-agreement-signing/ccr-02-delivered-held.png)

### 3.3 The sign screen

1. Let the customer read the pages (scroll down through them). The yellow box shows where the
   signature goes.
2. Under **Signed for and on behalf of the Hirer**, fill in:
   - **Name** — filled in from the job. **Check the name matches the customer's ID.** English
     letters only.
   - **Designation (optional)** — for example Director, Manager.
   - **NRIC / FIN (last 4)** — the last 3 digits and the letter, for example `123A`. Only
     these 4 are kept; the PDF shows `XXXXX123A`.
   - No NRIC or FIN? Tick **No NRIC/FIN** and fill in **Passport no. or note** (up to 40
     characters).
3. The customer signs in **Customer's signature**. Use **Undo** or **Clear** to redo it.
4. Check the line **Witness: *your name* (you) · *date, time***. You are the witness; you do
   not sign.
5. The customer ticks **I have read and agree to the terms of this agreement**.
6. Tap **Sign agreement**.

**Sign agreement** only works when the name, the NRIC (or the passport note), the
signature and the tick are all filled in.

![Sign form filled in](rental-agreement-signing/ccr-03-sign-form.png)

After signing you see **Signed by *name***, then **Preparing the signed PDF…**, then:

- **Open signed PDF** — show the customer the final copy.
- **Email customer a copy** — opens **Email the signed copy**. The **Customer email** is
  filled in when the job has one. **+ Add another** adds up to 3 addresses. Tap
  **Send copy**. Nothing is emailed unless you send it.

Both need signal.

Go back to the job and tap **Delivered** as usual.

### 3.4 Signing with no signal

You can sign offline if you opened the job earlier with signal.

1. Sign as normal. You see **Saved on this phone — will upload when online**, and the
   signature is drawn on the page.
2. When you have signal again, tap **Delivered**. The phone sends the signature first, then
   marks Delivered.

![Signature saved on the phone while offline](rental-agreement-signing/ccr-04-signed-offline.png)

If the signature has not reached the office yet, Delivered shows **Signature still
uploading** with **Retry** and **Can't get signature**. Tap **Retry** once you have signal.

If you never opened the agreement with signal, the screen says **You're offline — Open this
agreement once with signal so it is saved on the phone.**

### 3.5 Can't get signature

Use this only when the customer will not or cannot sign. The handover can then go ahead and
the office follows up.

1. On the sign screen, tap **Can't get signature**.
2. Pick a reason:
   - **Customer refused to sign**
   - **Person who can sign is not here**
   - **Other** (a note is required)
3. Add a note if useful and tap **Confirm**.

You see **Marked as can't sign — the office will follow up.** Delivered is no longer held.
The office sees a red **Agreement unsigned** badge.

![Can't get signature sheet](rental-agreement-signing/ccr-05-cant-get-signature.png)

**Can't get signature** also works after you signed offline but the signature could not
upload. It throws away the saved signature and records the reason instead.

### 3.6 Signing after Delivered

If the office sends the agreement late (or voids and re-sends it) after you tapped Delivered,
a **Get agreement signed** link shows on the job until you tap **Submit Job**. Use it to get
the signature before you leave.

### 3.7 Rentals lane (hand-out)

When the handover is done from **Rentals**, the hand-out is held the same way:

- The Rentals screen and the **Hand out** form show **Customer must sign the rental
  agreement.** with **Get agreement signed**.
- **Confirm hand-out** stays greyed out until the agreement is signed (or marked
  **Can't get signature**).
- **Back** on the sign screen returns you to Rentals.

![Rentals screen held for the agreement](rental-agreement-signing/ccr-06-rentals-held.png)

![Hand out form held, Confirm hand-out greyed out](rental-agreement-signing/ccr-07-hand-out-held.png)

Other messages you may see:

| Message | Meaning |
|---------|---------|
| Signature saved on this phone — it uploads before the hand-out. | You signed offline. Confirm hand-out sends it first. |
| The CCR on this job's handover gets it signed, or ask the office. | The agreement belongs to a job handover held by someone else. You cannot sign it from your phone. |
| Open this car's job from Jobs to get it signed. | Open the job from **Jobs**, then sign. |

Returning a car (check-in) is never held.

### 3.8 Sync page: "Not sent — delete"

Signatures saved offline show on the **Sync** page as **Agreement signature** (or
**Agreement — can't sign**).

If the office changed the agreement while your signature was waiting, the item shows a red
**Not sent — delete** with the reason, for example:

- The office replaced the agreement after it was signed. Ask the customer to sign the new one.
- The office voided this agreement.
- This agreement was already signed on another phone.
- This visit can no longer take the agreement signature.

That saved signature can never be sent. Tap **Discard**, then follow the message (usually:
open the agreement again and get the new one signed).

![Sync page with "Not sent — delete"](rental-agreement-signing/ccr-08-sync-not-sent.png)

---

## 4. What the signed PDF looks like

**Download signed** (office) or **Open signed PDF** (phone) gives the same file.

On the signing page, the Hirer section shows the signature, name, designation, masked NRIC,
the CCR as witness, and the date and time (Singapore time). The witness NRIC line stays
blank on purpose.

![Hirer section after signing](rental-agreement-signing/pdf-01-hirer-block-signed.png)

A **Signing record** page is added at the end: job, plate, document name, who signed,
designation, ID (masked), witness, the time on the phone and the time the server received it,
and two fingerprints (SHA-256) that prove the original PDF and the signature were not
changed.

![Signing record page](rental-agreement-signing/pdf-02-signing-record.png)

---

## 5. Troubleshooting and FAQ

**The CCR has no signal at the handover.**
If the CCR opened the job with signal earlier, the customer can still sign. The signature
uploads when the CCR taps Delivered with signal. If the job was never opened with signal,
the sign screen cannot load: find signal, or use **Can't get signature**.

**Delivered says "Signature still uploading".**
The phone still holds the signature. Get signal and tap **Retry**. If it keeps failing, use
**Can't get signature** and tell the office.

**The office replaced the PDF after the customer signed offline.**
The old signature is not used. The Sync page shows **Not sent — delete**. Discard it, open
the agreement again and have the customer sign the new one.

**The badge says "Signed — stamping failed (Retry)".**
The signature is safe; only the signed PDF is missing. Click **Retry**. If it fails again,
contact IT support.

**"Signed by … — preparing PDF" does not go away.**
After about a minute a **Retry** button appears. Click it.

**The signature box was placed in the wrong spot.**
Before anyone signs: **Replace PDF** with the same file and place the box again. After
signing: **Void** (with a reason), upload again, place the box, and ask the CCR to get it
signed again.

**The customer refuses to sign.**
CCR: **Can't get signature** → **Customer refused to sign**. The handover goes ahead; the
office sees the red badge and follows up.

**The customer has no NRIC or FIN.**
Tick **No NRIC/FIN** and type the passport number or a short note. A passport number is
printed masked, showing only its last four characters (for example `Passport XXXX4567`);
anything else is printed as `N/A`.

**The name has Chinese or other non-English characters.**
Type it in English letters. The PDF cannot print other scripts yet.

**Two jobs are open on the same plate.**
The Rentals hand-out is held if **any** open rental job on that plate has an agreement
waiting. Close or submit the old job, or ask the office to void its agreement.

**The office checked the car out on the web.**
The web (Command Center) check-out is **not** held by the agreement. Only the phone's
Delivered and Rentals hand-out are held. Office staff: check the badge before checking a
car out on the web.

**Older iPhones.**
The sign screen, offline signing and **Retry** are built to work on older iPhones (before
iOS 16) as well. If a screen does not respond, update iOS and try again, and tell the office
which iPhone model and iOS version it was.

**I don't see the tickbox "Customer signs this on the CCR phone".**
The job is not Open Rental / Open-Close, or it already has an active agreement (check the
**Rental agreement** line), or the file is not a PDF.

---

## 6. For admins

- **Turn on:** two settings, both must be on (`true`):
  - `AGREEMENT_SIGNING_ENABLED` (server)
  - `NEXT_PUBLIC_AGREEMENT_SIGNING_ENABLED` (screens; built into the app, so rebuild and
    redeploy after changing it)

  With either off, or the database tables missing, the feature stays hidden and nothing is
  held.
- **Database:** two tables must exist: `fc_job_agreement_signings` and
  `fc_job_agreement_signing_events` (the signing history). They are created by
  `scripts/add-agreement-signing.ts` (`--print-tsql` prints the SQL for SSMS). UAT is done.
  PROD needs its own sign-off before the script is run.
- **Files:** the original and signed PDFs are stored where job attachments already go
  (the plate's folder on SharePoint). The signed copy is named after the original with
  `-signed` at the end.
- **Permissions:** uploading, placing and replacing use the normal attachment-upload
  permission. **Void Signed Agreements** is a separate, sensitive permission.
- **History:** every change (upload, place, sign, can't sign, void, replace) is written to
  the signing history table.
