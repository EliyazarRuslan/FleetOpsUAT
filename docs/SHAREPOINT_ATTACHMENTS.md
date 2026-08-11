# SharePoint-primary attachments

FleetOps stores new uploads in SharePoint site **PowerAppForm** → library **Documents** (Shared Documents), under:

```
FleetOps/{vehicleNumber|_unlinked}/{category}/…
```

The database still stores **app-relative** URLs (`/uploads/…`, `/api/uploads/{id}`, `/api/files/…`). Web and mobile open those same links; FleetOps proxies bytes from Graph (or falls back to local disk for legacy files).

## Entra / Graph permissions (ops)

Reuse the existing app registration (`AZURE_AD_TENANT_ID`, `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET`).

1. Prefer **application** permission **Sites.Selected** (least privilege).
2. Grant the app write access to site `https://goldbellcorp.sharepoint.com/sites/PowerAppForm` (Documents drive). Example with Microsoft Graph (run as a Global Admin / SharePoint Admin):

```http
POST https://graph.microsoft.com/v1.0/sites/{site-id}/permissions
Content-Type: application/json

{
  "roles": ["write"],
  "grantedToIdentities": [
    {
      "application": {
        "id": "<AZURE_AD_CLIENT_ID>",
        "displayName": "FleetOps"
      }
    }
  ]
}
```

Resolve `{site-id}` with:

`GET https://graph.microsoft.com/v1.0/sites/goldbellcorp.sharepoint.com:/sites/PowerAppForm`

3. If IT requires a broader grant, **Sites.ReadWrite.All** also works (admin consent required).
4. Admin-consent the chosen permission in Entra before enabling the flag in UAT/prod.

## Environment

See `.env.example`:

| Variable | Example |
|----------|---------|
| `SHAREPOINT_ENABLED` | `true` (off by default) |
| `SHAREPOINT_SITE_HOST` | `goldbellcorp.sharepoint.com` |
| `SHAREPOINT_SITE_PATH` | `/sites/PowerAppForm` |
| `SHAREPOINT_DRIVE_NAME` | `Documents` |
| `SHAREPOINT_ROOT_FOLDER` | `FleetOps` |

When `SHAREPOINT_ENABLED` is false, uploads keep writing to local `public/uploads` / `FILE_STORAGE_ROOT` as before.

## Database mapping

```bash
npx tsx scripts/add-sharepoint-files-table.ts
```

Creates `fc_sharepoint_files` (`app_url` → `drive_item_id`).

## UAT checklist

With `SHAREPOINT_ENABLED=true` and Graph access granted:

1. **Web detailing** — upload an image and a PDF on a job with a plate (e.g. `SNM5478M`). Confirm folder `FleetOps/SNM5478M/detailing/` (or category path) appears in SharePoint. Open both from the Attachment grid (inline PDF, image preview).
2. **Mobile photos** — capture/upload a job photo; open it in Command Center and on device via the in-app URL (not a raw SharePoint login).
3. **Claims** — upload claim photos; open from customer-charges / mobile claims.
4. **Voucher PDF** — sign a voucher; open via mobile voucher PDF route (`application/pdf`, inline).
5. **Breakdown / runner / inspections / LTA / quotation portal** — one upload each; confirm view via existing UI links.
6. **Legacy** — an old `/uploads/…` file that exists only on disk still opens (disk fallback).
7. **Failure** — with bad Graph credentials, a new upload must return an error (no “success” with a missing file).

## Out of scope (first ship)

- Bulk migrate historical local files into SharePoint
- “Open in SharePoint” UI using `web_url` (optional follow-up)
