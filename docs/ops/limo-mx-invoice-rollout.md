# Limousine / Chauffeur job → Maximo invoice — rollout runbook

Branch `feat/limo-mx-invoice`. Written 2026-12-14.

> **Nothing in this runbook runs against a live database without sign-off** (AGENTS.md → Migrations).
> The migration, the environment variables and the first live send each need the owner's sign-off
> for **each** environment.
>
> **The SQL in this feature has only run against a mocked pool.** The UAT rehearsal (§5) is the first
> time it runs on a real database. Watch for small problems there.
>
> **A live send is not reversible from FleetOps.** Each one creates a real Maximo sales order and
> takes a real `CXI` invoice number — on Maximo UAT as well as on production.

## 1. What ships

- A **Create Invoice** button on every **Completed** Limousine and Chauffeur job. It opens a panel
  that shows exactly what will be sent (customer number, cost centre, one line per charge, total
  before GST) and anything that blocks it.
- Confirming **queues** the invoice. The confirmed total travels with the request: if the job's
  charges changed after the panel was opened, nothing is queued and the user is asked to check again.
- A scheduled job on the socket server sends queued invoices to the Maximo automation script
  `GB_FLEETOPS_LIMOBILL`, **one at a time across every server on the database**, and stores the sales
  order, invoice number and amounts Maximo returns. The job row then shows the invoice number.
- The amount Maximo returns is checked against what FleetOps sent. A difference shows as an amber
  badge and a warning in the panel — check that invoice in Maximo before it is billed.
- Maximo creates the invoice at **REVIEWED**. A user routes it to BILLED in Maximo. FleetOps never does.
- **One invoice per job.** The Maximo reference is the FleetOps job code, and the script answers a
  repeat of the same reference with the same numbers, so a retry cannot make a second invoice.
- A failed send is retried after 1, 5, 15 and 60 minutes (5 attempts; at least 5 minutes after a
  timeout or network error, so Maximo has finished the first call). A refusal that a retry cannot
  fix (unknown customer, fee type not mapped, …) stops at once with Maximo's reason and a
  **Send again** button, which rebuilds the request from the job's current charges.
- **Accounts → an account's details → Maximo customer no.** — typed in per Limousine account
  (customers FleetOps already knows are suggested). A job cannot be invoiced until its account has one.
  The panel shows the customer's name beside the number, so a wrong number shows as a wrong name.

| | Limousine job | Chauffeur job |
|---|---|---|
| Fee type | Transfer → `MISC - TRANSFER SERVICE`, Disposal → `MISC - DISPOSAL SERVICE` | `MISC - CHAUFFEUR CHARGES` |
| Cost centre | `015` | `012` |

Each charge is one line; a discount is a negative line. A cancelled job is sent as a single line
"Cancellation charge - N% of S$x"; a job cancelled at 0% cannot be invoiced.

Not in this change: routing to BILLED, credit notes, changing or cancelling an invoice from FleetOps,
locking a job's charges after it is invoiced (the panel warns when they differ from what was sent),
a daily reconciliation against Maximo.

## 2. Prerequisites

- The automation script `GB_FLEETOPS_LIMOBILL` is installed and active in the target Maximo
  (installed and tested in Maximo UAT on 2026-12-14; **not** in production).
- A Maximo login allowed to run it. Production needs a **dedicated integration user**, not `maxadmin`.
- The Limousine tables exist in the FleetOps database (`dbo.Limousine`, `fc_limousine_job_charges`,
  `fc_chauffeur_jobs`, …).

## 3. Environments

| Step | UAT | PROD |
|---|---|---|
| Migration `scripts/add-limousine-mx-invoices.ts` | pending | **pending** — `--print-tsql` + SSMS |
| Env variables (below) | pending | **pending** — stays `off` until sign-off |
| Restart web **and** socket server | pending | **pending** |
| Access Control grant (§4) | pending | **pending** |
| Mock rehearsal (§5) | pending | not planned |
| Live test against Maximo UAT (§6) | pending | — |

### Migration

Two new tables; no existing table is altered.

```bash
npx tsx scripts/add-limousine-mx-invoices.ts               # dry run: lists the statements
npx tsx scripts/add-limousine-mx-invoices.ts --apply       # runs the DDL (idempotent)
npx tsx scripts/add-limousine-mx-invoices.ts --print-tsql  # T-SQL for SSMS (production)
```

- `dbo.fc_limousine_account_mx_customers` — the Maximo customer number per Limousine account. Kept
  apart from `dbo.Limousine`, which is filled by the account sync.
- `dbo.fc_limousine_mx_invoices` — one row per invoiced job: the request as sent, send state,
  attempts, and what Maximo returned.

Until the migration has run, the screens work as before and the invoice panel says invoicing is not
set up.

### Variables

Set on the server that runs the **socket server** (it sends) and the web app (it shows the state).

| Variable | Value |
|---|---|
| `LIMO_MX_INVOICE_MODE` | `off` (default) · `mock` · `live` |
| `LIMO_MX_INVOICE_URL` | live only. `https://<maximo-host>/maximomif/oslc/script/GB_FLEETOPS_LIMOBILL` |
| `LIMO_MX_INVOICE_USER` / `LIMO_MX_INVOICE_PASSWORD` | live only. Never commit them. |
| `LIMO_MX_INVOICE_TIMEOUT_MS` | optional, default `90000` (a send takes 10–40 s) |
| `LIMOUSINE_MX_INVOICE_CRON` (+ `_TZ`) | optional, default every minute |

`mock` runs the whole loop inside FleetOps: nothing is sent, and invoice numbers start with `MOCK`.
In `live` with the URL or login missing, the button is refused with a clear message and nothing is sent.

Each invoice is queued in the mode of the server that queued it, and only a sender in the same mode
sends it. Senders on one database take turns (one invoice out at a time), so two servers cannot call
Maximo at once. A sender that dies mid-send holds the queue until its lease runs out (the timeout plus
2 minutes). Still, if dev and UAT share one database, switch the mode on in **one** of them only: both
show the same jobs, and a job invoiced from one is invoiced on the other.

## 4. Access

- **Create invoice** is the action `bookings · invoice`, marked **sensitive**: under Access Control v2
  it is denied until granted explicitly (super_admin always has it). Under the legacy roles:
  super_admin, branch_manager, cce, customer_service.
- **Maximo customer no.** is the action `limousine · mx-customer`, also **sensitive** — it decides who
  is billed. Under the legacy roles: the Limousine write roles.
- Both actions are written to the audit log.
- Reading the invoice list and preview needs only a login, like the job charges beside them.

## 5. Mock rehearsal (UAT)

1. Run the migration. Set `LIMO_MX_INVOICE_MODE=mock`. Restart web and socket server.
2. The UAT database had **no** Limousine accounts or jobs on 2026-12-14. Seed accounts with
   `scripts/seed-limousine-test-accounts.ts`, then create a Limousine job and a Chauffeur job, give
   each charges, and let them reach Completed.
3. Accounts → the account → **Maximo customer no.** → type a number, Save.
4. Jobs → the Completed job → **Create Invoice** → check the lines and total → confirm.
5. Within about a minute the row shows `MOCK…`. Check `fc_limousine_mx_invoices`: `status = SENT`,
   `gateway_mode = mock`, `attempts = 1`.
6. Also try: a job whose account has no customer number (blocked, with the reason); a second click
   on an invoiced job (nothing new is queued); a job cancelled at 50% (one cancellation line).

## 6. Live test against Maximo UAT

1. Jobs invoiced in mock mode show a grey **Test MOCK…** badge. On a live server such a row does not
   count: **Create invoice in Maximo** replaces it with the real invoice. No clean-up is needed.
2. Set `LIMO_MX_INVOICE_MODE=live` and the URL, user and password of **Maximo UAT**. Restart both.
3. Use a customer number that is active in Maximo UAT. Create the invoice from one job.
4. Within about two minutes the row shows `CXI…`. In Maximo UAT, open the sales order: status
   REVIEWED, the fee type, cost centre, lines and total as in the panel.
5. **Do not route it to BILLED** until it is confirmed that the staging endpoint of Maximo UAT feeds
   UAT AX, not production.

## 7. Rollback

Set `LIMO_MX_INVOICE_MODE=off` and restart: the sender stops and the button is refused. Queued rows
stay queued (the panel says they are waiting) and are sent when the mode is switched on again. To drop
one, delete its row — but only a row that was never attempted (`attempts = 0`): a row that was
attempted may already have an invoice in Maximo.
Invoices already created in Maximo are cancelled in Maximo. The two tables can stay.

## 8. When a send fails

The job row shows **Invoice failed**; the panel shows Maximo's reason.

| Reason | Fix |
|---|---|
| `CUSTOMER_NOT_FOUND` / `CUSTOMER_NOT_ACTIVE` | Correct the account's Maximo customer no., then **Send again** |
| `FEE_TYPE_NOT_MAPPED`, `BILL_BATCH_MISSING`, `AGREEMENT_*` | Maximo setup — fix in Maximo, then **Send again** |
| `REFERENCE_CONFLICT`, `SALES_ORDER_CLOSED`, `INVOICE_CANCELLED` | The job code already has a different or closed order in Maximo — check there first |
| "sent to Maximo as X, and its job code is now Y" | The job code changed after a send was attempted. Look for X in Maximo before doing anything |
| "Job code … is already used by another job's invoice" | Two jobs share a code (or a deleted job left its invoice row). A Maximo reference is used once |
| `BAD_SNAPSHOT` | The saved request could not be read — **Send again** rebuilds it |
| `TIMEOUT`, `NETWORK`, `HTTP_5xx`, `MAXIMO_ERROR` | Retried automatically; after 5 attempts use **Send again** |
| `HTTP_401` / `HTTP_403` | The Maximo login or its rights — fix the variables, restart |

A timeout does not mean nothing was created: Maximo may have finished after FleetOps stopped waiting.
The retry is safe — the script returns the invoice it already made for that job code. If the charges
were changed before **Send again**, that older invoice comes back with the older amount: the row then
shows the amber amount warning, and the invoice is corrected in Maximo.

Every invoice number Maximo issues is written to the socket server log (`[limo-mx-invoice] <job code>
→ <invoice> / <sales order>`) before it is stored, so it is on record even if the database write fails.
