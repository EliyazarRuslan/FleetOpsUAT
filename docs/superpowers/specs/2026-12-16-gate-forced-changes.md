# Charcoal contrast gate

The matrix checks **148 distinct light pairs and 147 dark pairs per look**, or 2,065 pairs across seven looks. It also checks nine state changes per mode and look. Comparisons use unrounded sRGB contrast. For mixed colours the tests check rounded channels too. The ratios below show the fractional result rounded to three decimals, relative to 1.

The baseline is the Stage 2 charcoal fixture at `d40d46c4` and its component styles. The first two tables record the Stage 3 changes in `8a6b2c50` and `961d0f27`. A dark override can preserve the original rendering while the light fallback changes. The table distinguishes those cases from a failure on charcoal itself.

## Dark overrides

| Role | Stage 2 → shipped | Measured pair and reason | Before → after |
|---|---|---|---|
| `--color-pastel-action-bg` | `#FDF0D5` → `#392E1F` | Gold accent text on the resting action, minimum 4.5 | 1.795 → 6.539 |
| `--color-pastel-action-hover-bg` | `#FBE3B3` → `#4F3C1F` | Same text on hover, minimum 4.5 | 1.616 → 5.184 |
| `--color-pastel-action-border` | `#F0D193` → `#704E1B` | Border against resting fill. Companion to the two fill changes, no independent text threshold | 1.306 → 1.764 |
| `--calendar-hover-accent` | 22% → 9% of gold over selected day | Caption on hover, minimum 4.5. Hover against rest must reach 1.15 | 3.575 → 4.548 for caption, 1.502 → 1.181 for state |
| `--billing-hover-tone` | 100% status ink → explicit 100% in dark | Lowest of four dark label pairs, info on its 82% wash. The light mixes below required a separate mode setting | 5.568 → 5.568 |
| `--danger-press-base` | 88% → explicit 88% in dark | Danger label against pressed fill. Retain the original dark feedback when raising the light fallback | 7.557 → 7.557 for text, 1.182 → 1.182 against rest |

The intermediate 7% calendar tint produced only 1.138 against rest. At 9%, regular gold on hover would reach only 4.383. The stronger today label is therefore part of the fix. The dark `--ds-accent-line` also tracks the revised pastel border.

## Shared component changes

| Role | Stage 2 → shipped | Measured pair and reason | Before → after |
|---|---|---|---|
| Selected day hover, light | 22% → 26% accent over selected fill | Hover against rest, minimum 1.15 | 1.127 → 1.152 |
| Today on selected hover | Accent text → strong accent, light `#684300` → `#553600`, dark `#F5A623` → `#F7B84F` | Label on the old and new hover mixes, minimum 4.5 | Light 6.619 → 8.092, dark 3.445 → 5.044 |
| Billing hover labels, light | 100% status ink → 80% status ink with 20% primary text | Status label on 82% status wash with 18% status ink, minimum 4.5 | Success 3.804 → 4.856, danger 3.976 → 5.062, info 4.220 → 5.231, warning 4.849 → 5.928 |
| Danger press, light | 88% → 89% danger wash with remaining solid danger | Danger text on pressed background, minimum 4.5 | 4.471 → 4.536 |
| Dashboard links and labels | `text-primary-dark` → `text-primary-accessible`, `#D48E1A` → `#684300` light or `#F5A623` dark | Text on raised surface, minimum 7 | Light 2.733 → 8.781, dark 6.301 → 8.497 |
| EarningsPulse percentage | 80% → 100% opacity | Success, danger and neutral ink composited on the card. The light success percentage failed 4.5 | Light 3.746 → 5.484, 4.678 → 6.470, 5.394 → 9.556. Dark 7.632 → 11.298, 6.245 → 9.073, 7.334 → 10.789 |

## Final review corrections since 1c30ad90

Charcoal recipe values and pins are unchanged in this wave. Both generated tint edits are light-only, pink `#FFE5EC` → `#FFEAEF` and plum `#FBE4FE` → `#FCE9FF`. The following charcoal differences come from component styling. The usual comparison surface is a raised card, with exceptions named in the table.

| Element | Old → new | Pair or reason | Before → after |
|---|---|---|---|
| New job replacement choices, slot Save, recovery Assign and role Create | Black → on-accent `#1C1C1E` | Label on gold and its hover. Other light looks failed 4.5 | Both modes 10.361 → 8.395 at rest, 7.684 → 6.225 on hover |
| TV exit, progress, live dot and loading icon | Chrome focus or primary → primary-on-dark | Fixed `#1C1C1E` needs light ink in every look. All three charcoal roles are gold | 8.395 → 8.395 |
| Header menus, picker and search | Header focus → inset surface focus | Vault and plum failed 3 on overlay. Charcoal keeps its focus colours and moves the outline inside | Light 17.015 → 17.015, dark 12.289 → 12.289 on overlay |
| Kiosk empty period | Forced tertiary → 60% white on fixed charcoal | Restore the wallboard caption treatment | Light 2.016 → 6.847, dark 8.712 → 6.847 |
| Bill line removal and fleet keys | Danger or warning border → standard focus | Focus on raised surface, minimum 3 | Danger 1.447 → 17.015 light and 1.803 → 14.333 dark. Warning 1.245 → 17.015 light and 2.235 → 14.333 dark |
| Import errors | Red 400 → standard focus | Focus against danger tint, minimum 3 | Light 2.264 → 13.929, dark 5.811 → 13.379 |
| Report link and planner progress fallback | Gold → focus on report, accessible ink on progress | Report ring on card, minimum 3. Progress uses accessible fallback ink and keeps its gold fill | Report 2.027 → 17.015 light, 8.497 → 14.333 dark. Fallback ink against warm border 1.552 → 6.726 light, 6.055 → 6.055 dark |
| More menu and four settings fields | Suppressed outline → 2px focus | Category editor, workshop search, new role and audit filters gain an outline | No outline → 17.015 light or 14.333 dark on card |
| Workshop assignment and Failed label | Neutral 500 → disabled ink, assignment gets disabled fill | Disabled assignment ink against its box, minimum 4.5 | Light 6.465 → 5.486, dark 6.284 → 5.073 |
| Slot steppers and ghost controls | Transparent → boxed on steppers, boxed → transparent for chip removal and action rows | Standard disabled ink on raised versus disabled fill | Raised → disabled 6.211 → 5.486 light and 5.565 → 5.073 dark. Reverse for ghost controls on a card |
| Dashboard 404 | Leaked dark mode → default light | Fixed heading on a dark card versus a light card | 1.012 → 17.015 |

Other visible behaviour includes separate touch targets for category controls and replacement decisions, minimum sizes for editors and narrow controls, readable phone route fields, single error states with Retry, a sibling cell tooltip, signed-zero and number formatting, SGD labels, and removal of the previous user's cached look at sign-out. TV progress scales from the left. The shared contact input keeps dashboard ink and restores the original mobile colours. The user detail link changes shape only in pink.

## Slate borders

Charcoal retains `--ds-slate-300` at `#CBD5E1` and `--ds-slate-400` at `#94A3B8` in both modes. These values feed the mobile control border and the desktop control border mix.

CRM treats step 400 as metadata text and adjusts it to 5.2:1. FleetOps uses steps 300 and 400 for borders. Generated looks use the unadjusted neutral ramp at steps 300 and 400 in light mode and 700 and 500 in dark mode. Text starts at slate 500 and reaches 7:1 through slate 900 on all five text surfaces.
