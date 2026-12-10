# Rental voucher split + Executive voucher look — design

Date: 2026-12-10 · Base: uat/main dcff192c · Worktree `../FleetOps/fleetops-rental-split`, branch `feat/rental-voucher-split`
Mockup (approved direction A · Executive): https://claude.ai/artifact/PS8HNAwvTVFxRyBwNJwnME

## Why

Today a rental job has ONE voucher (one VF number) holding both the Open and the Close
section. After the Open visit the voucher stays DRAFT ("Close: Pending") even though the
office marks the job Completed — the CCR's work and incentive are done, but the paperwork
hangs. When Open and Close are on separate jobs (Long-Term split: open car X, close car Y)
each job gets its own two-section voucher and neither can ever become final. The user wants
each leg to be its own, final document, and wants Close blocked while that car's Open
voucher is unfinished. Separately, the voucher PDF should look more elegant and enterprise
("customers impressed, management impressed, CCR/CCE love it").

## Goals

1. **Separate vouchers per leg.** An Open Rental visit makes an Open Rental Voucher; a Close
   Rental visit makes a Close Rental Voucher. Each has its own VF number and becomes SIGNED
   (final PDF) as soon as its one leg is signed.
2. Works the same whether Close happens on a **reopened** job (Completed → Ready to Return →
   Pending/In progress/rescheduled) or on a **separate** job.
3. **Close blocking rule (user chose "b"):** look up the car's (vehicle number) latest Open
   voucher.
   - Exists and still unsigned (DRAFT) → Close cannot start; message names that VF number.
   - Exists and signed → Close goes ahead and is linked to it.
   - None (rentals opened before vouchers) → Close goes ahead; the Close voucher says
     "No open voucher on record".
4. **Close compares with Open** (nice to have, mostly free): the Close damage page already
   falls back to the plate's latest signed CHECK_OUT on another voucher; keep that working.
5. **Short/Long-term is not asked twice:** a Close voucher takes ST/LT from the linked Open
   voucher; asked only when there is none.
6. **New PDF look — direction A "Executive"** (see Look below), A4.

## Non-goals

- No change to how a job is detected as a rental (`isOpenRentalDetailingJob`), to job
  statuses, reopen flow, incentives or claims.
- No change to the phone voucher editor's look (PDF only).
- No change to the checklist rows, acknowledgement wording or signature slots.
- No automatic ST/LT detection from job type/agreement (separate topic; the "Long Term
  Rental" job-type gap found on 2026-12-09 is out of scope).

## Anti-goals

- Never strand a CCR: an old rental with no Open voucher must still close.
- Never change or re-issue an existing SIGNED voucher or its PDF.
- Never silently guess ST/LT or the vehicle class.

## Approaches considered

- **A. New one-leg forms (chosen).** 8 new templates — Open/Close × ST/LT × Passenger/
  Commercial — each with Details + one stage section + one hirer signature. Current 4
  two-section rental templates are retired for new vouchers but stay readable; drafts
  already in progress finish on them as today. PDF titles say the leg. Costs the most code
  (job marking, sign gates, server Submit check, picker, PDF title) but no special cases
  hidden inside shared readers.
- **B. Same 4 forms, one voucher per leg with the other section hidden.** Fewer ids, but
  every reader (PDF, finalize, office viewer, sign gates) needs a "hidden section" exception
  and the PDF title still says "Rental Voucher". Rejected: scattered special cases.
- **C. One voucher, Close optional.** Cannot give two VF numbers. Rejected.

## Decided behaviour

### Forms
- New voucher type ids (strings in existing NVARCHAR column — no migration):
  `rental-st-open-passenger`, `rental-st-open-commercial`, `rental-st-close-passenger`,
  `rental-st-close-commercial`, and the same four with `lt`.
- Titles: "Short-Term Rental Voucher (Open) — Passenger Vehicle" etc.
- Each = `rentalDetails()` + the existing `open` OR `close` section, unchanged rows,
  acknowledgement and `Hirer / On behalf of the Hirer` slot. Close section keeps
  `baselineFrom: 'open'` semantics via the existing other-voucher fallback.
- Old `rental-st-*` / `rental-lt-*` templates: no new vouchers; existing DRAFTs continue and
  finish exactly as today; existing SIGNED untouched.

### Phone (job page, job marking)
- The visit's rental leg (`JobVisit.rentalLeg`: open / close) picks the form family; the CCR
  is still asked ST/LT only on an Open leg (Close inherits; asked only with no Open voucher).
  Passenger/Commercial as today (`vehicleClassOf`, asked when unknown).
- **Open-Close trip** (one visit delivers car X and takes car Y back): two vouchers on the
  one visit — Open for X, Close for Y; the CCR fills in both plates. Delivered needs X's
  Open signed; Submit needs both (changed from today's "both before Delivered").
- Sign gates per leg as today: Open leg → Open voucher's open stage; Close leg → Close
  voucher's close stage. Server Submit check (`checkSubmitSignatures`) follows the same.
- A job that already has an in-progress old two-section DRAFT keeps using it (no switch
  mid-job).

### Close blocking (rule b)
- Server-side, when a Close voucher is about to be created (ensure step): find the plate's
  latest non-VOID Open voucher (new Open types, or an old two-section voucher — its open
  section counts). DRAFT with the open stage unsigned → refuse with a code (e.g.
  `OPEN_VOUCHER_UNSIGNED`) and that VF number; phone shows "Open voucher VF-000123 for
  SPC9289U isn't signed yet." Office can void a stale one (existing Void button).
- Signed → store the link (Open VF number) on the Close voucher's data; PDF prints
  "Follows open voucher VF-000123".
- None → PDF prints "No open voucher on record".

### Standalone Voucher Forms page (`/m/voucher-forms`)
- Picker keeps Short-Term / Long-Term / Exchange; choosing a rental asks **Open or Close**,
  then class as today. Same blocking rule for Close.

### Look — direction A "Executive" (PDF)
Per the approved mockup:
- Charcoal top bar (6px) + gold hairline (2px); header with logo, "GOLDBELL CAR RENTAL"
  letter-spaced, address/phone/web; right side: leg eyebrow ("SHORT-TERM RENTAL · OPEN"),
  VF number large, class + issued date/time.
- Summary strip (warm light background, 1px border, 6px radius): Vehicle (plate, large),
  Make/model, Hirer, Handed over / Returned (date + time).
- Stage heading with a 1.5px charcoal rule; "n of 12 recorded" counter.
- Checklist in two columns; each row: item label left, options right — chosen option as a
  dark pill (charcoal fill, white bold), other options plain grey text.
- Row: vehicle condition box (outline drawing + summary "No damage marked" / marks list) |
  readings box (odometer, fuel/EV) + remarks.
- Acknowledgement + signature panel (warm light background): wording left; signature
  image, slot label, signed time, signer name right.
- Footer: company · job id (short) left; "VF-xxxxxx · Page n of m" right.
- Colours: charcoal `#1C1C1E`, gold `#F5A623` (bars/hairlines only, never text on white),
  gold-dark text `#8A5A00`, greys `#3A3A3C` / `#5F5F63` / `#6E6E73`, borders `#E4DDD5`,
  `#ECE7E1`, warm panel `#FAF8F5`, success `#15803D`. Must read in grayscale.
- Font: Helvetica (pdf-lib standard fonts) — no new dependency. (Mockup's Inter Tight
  option is not taken.)
- **Content parity (user, 2026-12-10): restyle only — nothing printed today is dropped.** Every
  block stays: details, checklist, remarks, acknowledgement, signature cards (image, slot,
  name, time), the full vehicle-condition block (diagrams with numbered pins + legend, mark
  table, readings/comparison, mark photo sheet), the job photo contact sheet (up to 18,
  captioned, incl. labelled dashboard-check photos), footnotes, continuation headers. The
  mockup's small condition box is shorthand for that full block.
- Page 1 carries header, summary, checklist, remarks and signature; condition block and photo
  sheets follow on the next pages as today. A voucher with no marks and no photos fits one page.
- Executive styling lives in the voucher renderer; `src/server/pdf/houseStyle` is shared with
  other PDFs, so it is not restyled in place for this work.

## Constraints

- Next 16 / React 19; react-doctor must stay 100; tsc 0; lint 0 errors; vitest green.
- Tokens only in web code (no hex); the PDF uses `rgb()` mirrors of tokens (existing pattern).
- Offline phone flow: voucher creation and signing still work queued; the new Close-blocking
  refusal must come back as a clear, retry-safe answer (existing `conflict409` pattern).
- Money / dual vehicle master / workflow engine untouched.
- Deploy: UAT first; PROD only on the user's word. No DB migration expected.

## Calls I made (user to check)

1. Readings box shows odometer/fuel from the visit's dashboard reading when one exists;
   hidden when there is none (no new form fields).
2. Font stays Helvetica.
3. Old two-section DRAFTs finish on the old form; no automatic conversion.
4. Close inherits ST/LT from the linked Open voucher; asks only when none.
5. Stale DRAFT Open voucher is cleared by the office with the existing Void button (no new
   override). The hirer does not sign an Open stage late at Close (it would misstate the
   hand-over condition).
6. **Which Open voucher a Close follows:** same plate, created before the Close voucher,
   newest first, and NOT already closed — i.e. not linked by another Close voucher and (for an
   old two-section voucher) its close section not signed/locked. So a voided stale draft never
   falls back onto the previous hirer's completed rental.
7. **Old two-section DRAFT (Open signed, Close pending) closed on another job:** when a new
   Close voucher links to it, its close section is waived/locked with the note "Closed on
   VF-xxxxxx" and the old voucher is finalised (SIGNED) — reusing the existing waived-stage
   lock path. Nothing else in it changes.
8. **Standalone `/m/voucher-forms` Close:** vehicle number is required before a Close voucher
   is created, so the blocking rule can run at creation.

## Answered by the user (2026-12-10)

- **Open-Close trip plates:** the CCR who delivers fills in both plates on the phone — the car
  going out (Open voucher) and the car coming back (Close voucher). Call (mine): the Open
  voucher's plate is prefilled from the job's Vehicle No.; the Close plate is entered by the
  CCR (required) before its voucher is created; both editable until signed.
- **Close blocked on an Open-Close trip:** the CCR may still deliver the new car. Delivered
  needs only the Open voucher signed; Submit needs both (the blocked Close must be resolved —
  office voids the stale draft — before the visit can be submitted).
- **Executive look scope: ALL voucher PDFs** — rental Open/Close, Vehicle Exchange, Service
  Breakdown, Pre-Open.

## Phasing (call: mine)

- **Part 1:** rental split + Executive look for the rental Open/Close vouchers, with the shared
  Executive frame (top bars, header, summary strip, footer, signature panel) built so the other
  forms can use it.
- **Part 2:** Executive look for Vehicle Exchange (4 stages, two vehicles), Service Breakdown
  and Pre-Open — mockups shown to the user and approved first, then built on the Part 1 frame.
  Golden PDF snapshots for those forms are redone in Part 2.

## Left to the builder

File layout, exact names, how the leg is threaded through job facts / sign gates / server
check, PDF drawing code structure, test shape (TDD), golden PDF snapshots update.
