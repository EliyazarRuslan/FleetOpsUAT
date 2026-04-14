# Fleet Module — VLOOKUP Cascade Map

> How sub-tab edits propagate to Fleet Listing (fc_fleet_listing), replicating Excel VLOOKUP behavior.
> Last updated: 2026-04-14

## Overview

In the Excel, Fleet Listing uses ~38 VLOOKUP formulas per row pulling data from 10 source tabs. In the app, each sub-tab PATCH endpoint includes a cascade step that updates the corresponding column(s) in `fc_fleet_listing` after saving to the domain table.

## Cascade Map

### 1. Accidents → Fleet Listing
| Source Table | Source Field | Fleet Listing Column | DB Column |
|---|---|---|---|
| `fc_accident_cases` | `action_follow_up` or `remarks` (latest by updated_at) | Accident Repair | `accident_repair` |

**API:** `PATCH /api/fleet/accidents`
**Logic:** After update, query latest accident for that vehicle_number, use `COALESCE(action_follow_up, remarks, 'Accident case')` as summary.

---

### 2. CCE Assignment → Fleet Listing
| Source Table | Source Field | Fleet Listing Column | DB Column |
|---|---|---|---|
| `fc_cce_assignments` | `cce_customer` | CCE Customer | `cce_customer` |
| `fc_cce_assignments` | `backup_cce` | Backup CCE | `backup_cce` |
| `fc_cce_assignments` | `towing_vendor` | Towing Vendor | `towing_vendor` |
| `fc_cce_assignments` | `tow_phone` | Tow Phone | `tow_phone` |

**API:** `PATCH /api/fleet/cce-assignment`
**Logic:** Match on `sales` = fleet listing `salesman`. Updates ALL vehicles for that salesman.
**Note:** This is a one-to-many cascade — one CCE assignment row can update multiple fleet listing rows.

---

### 3. VEP → Fleet Listing
| Source Table | Source Field | Fleet Listing Column | DB Column |
|---|---|---|---|
| `fc_vep_records` | `status` | VEP Install | `vep_install` |

**API:** `PATCH /api/fleet/vep`
**Logic:** Match on `vehicle_number` = fleet listing `vehicle_no`.

---

### 4. FMP → Fleet Listing
| Source Table | Source Field | Fleet Listing Column | DB Column |
|---|---|---|---|
| `fc_fmp_records` | `workshop_fmp` | DPS FMP | `dps_fmp` |

**API:** `PATCH /api/fleet/fmp`
**Logic:** Match on `vehicle_number` = fleet listing `vehicle_no`.

---

### 5. AVP → Fleet Listing
| Source Table | Source Field | Fleet Listing Column | DB Column |
|---|---|---|---|
| `fc_avp_records` | `avp_due_date` | AVP Due Date | `avp_due_date` |
| `fc_avp_records` | `days_to_due` | AVP Days to Due | `avp_days_to_due` |

**API:** `PATCH /api/fleet/avp`
**Logic:** Match on `vehicle_number` = fleet listing `vehicle_no`.

---

### 6. LTA Inspection → Fleet Listing
| Source Table | Source Field | Fleet Listing Column | DB Column |
|---|---|---|---|
| `fc_lta_inspections` | `inspection_open_date` | LTA Open Date | `lta_open_date` |
| `fc_lta_inspections` | `inspection_due_date` | LTA Due Date | `lta_due_date` |
| `fc_lta_inspections` | `days_left` | LTA Days to Due | `lta_days_to_due` |

**API:** `PATCH /api/fleet/lta-inspections`
**Logic:** Match on `vehicle_number` = fleet listing `vehicle_no`. Dates formatted as `d MMM yyyy` (en-SG).

---

### 7. Vehicle Keys → Fleet Listing
| Source Table | Source Field | Fleet Listing Column | DB Column |
|---|---|---|---|
| `fc_vehicle_keys` | `remote_key` | Key Remote | `key_remote` |
| `fc_vehicle_keys` | `manual_key` | Key Manual | `key_manual` |
| `fc_vehicle_keys` | `press_remote` | Key Press Remote | `key_press_remote` |
| `fc_vehicle_keys` | `press_manual` | Key Press Manual | `key_press_manual` |

**API:** `PATCH /api/fleet/vehicle-keys`
**Logic:** Match on `vehicle_number` = fleet listing `vehicle_no`.

---

### 8. OBU → Fleet Listing
| Source Table | Source Field | Fleet Listing Column | DB Column |
|---|---|---|---|
| `fc_obu_records` | `installed_by` | OBU Install By | `obu_install_by` |

**API:** `PATCH /api/fleet/obu`
**Logic:** Match on `vehicle_number` = fleet listing `vehicle_no`.

---

### 9. Car Track → Fleet Listing
| Source Table | Source Field | Fleet Listing Column | DB Column |
|---|---|---|---|
| `fc_car_track` | `company` | With Car Track GPS | `with_car_track` |

**API:** `PATCH /api/fleet/car-track`
**Logic:** Match on `vehicle_number` = fleet listing `vehicle_no`. Sets company name as GPS tracker presence.

---

## Summary Table

| # | Sub-Tab | API Route | Fields Cascaded | Join Key |
|---|---|---|---|---|
| 1 | Accidents | `/api/fleet/accidents` | 1 (accident_repair) | vehicle_number |
| 2 | CCE Assignment | `/api/fleet/cce-assignment` | 4 (cce, backup, towing, phone) | salesman |
| 3 | VEP | `/api/fleet/vep` | 1 (vep_install) | vehicle_number |
| 4 | FMP | `/api/fleet/fmp` | 1 (dps_fmp) | vehicle_number |
| 5 | AVP | `/api/fleet/avp` | 2 (avp_due, avp_days) | vehicle_number |
| 6 | LTA Inspection | `/api/fleet/lta-inspections` | 3 (lta_open, lta_due, lta_days) | vehicle_number |
| 7 | Vehicle Keys | `/api/fleet/vehicle-keys` | 4 (remote, manual, press_remote, press_manual) | vehicle_number |
| 8 | OBU | `/api/fleet/obu` | 1 (obu_install_by) | vehicle_number |
| 9 | Car Track | `/api/fleet/car-track` | 1 (with_car_track) | vehicle_number |

**Total: 18 fields cascaded from 9 sub-tabs to Fleet Listing**

---

## Not Implemented (External Sources)

The Excel also pulls data from 6 external Google Sheets via IMPORTRANGE. These are outside the app scope:

| External Source | Google Sheet ID | Tabs Referenced | Used By |
|---|---|---|---|
| Agreement/Idle | `1PYvlcGY71CwzOxEfbUMXh7puRp1p-LGw...` | Agreement!F:AR, Idle!A:V, Dispose!C:C | Working, Accident Backlog, VEP, Vehicle Key, RA FMP |
| Indeco Raeburn OBU | `1DUoU61YBhORulhPiG3wZudDsc6ENiJt...` | Indeco Raeburn OBU Install, SM Indeco OBU Install | OBU |
| DPS OBU | `1k3YQFgbpaGvP60zDGtd9ythOrnBn317...` | DPS OBU Install | OBU |
| AutoValue OBU | `1ahxWK5BuXC54eSUo1wqzSQlfhkDT-WY...` | AutoValue OBU Install | OBU |
| SM Esteem | `1nWxYfHrm8jvVSFpdBfUVYzZO2jljtCj...` | SM Esteem Install | OBU, Check |
| Stock List WIP | `19wxbu3DrwEaSAiMJ-hysW7zjdgmZH1p...` | Stock List WIP | Opel Corsa WMirror |

These would require Google Sheets API integration to replicate.

---

## Architecture

```
Sub-Tab Domain Table          Fleet Listing (fc_fleet_listing)
─────────────────────         ──────────────────────────────────
fc_accident_cases     ──────► accident_repair
fc_cce_assignments    ──────► cce_customer, backup_cce, towing_vendor, tow_phone
fc_vep_records        ──────► vep_install
fc_fmp_records        ──────► dps_fmp
fc_avp_records        ──────► avp_due_date, avp_days_to_due
fc_lta_inspections    ──────► lta_open_date, lta_due_date, lta_days_to_due
fc_vehicle_keys       ──────► key_remote, key_manual, key_press_remote, key_press_manual
fc_obu_records        ──────► obu_install_by
fc_car_track          ──────► with_car_track
```

Each arrow = a post-PATCH UPDATE query in the sub-tab's API route.
