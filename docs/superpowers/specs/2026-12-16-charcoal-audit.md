# Charcoal and sidebar colour audit

Base `29a72fd2`. 573 matching lines in 216 files. 22 chrome and 551 stays dark.

Each row represents one matching source line, including comments. The search covers `.ts`, `.tsx` and `.css` in `src`, excluding tests and specs. The pattern is `charcoal|sidebar-(bg|fg|muted|hover|active|border)|--color-sidebar`.

The verdict `chrome` covers dashboard navigation and the top bar. The verdict `stays dark` keeps the existing role outside the shell, including fixed surfaces, local ink, documentation and identifiers. Chart ink still follows its own mode rules.

## Additional chrome outside the search

These 14 lines use accent, surface or neutral tokens. Menus, search fields and status pills keep their own surface and semantic colours.

| Source at base | Verdict | Reason |
| --- | --- | --- |
| `src/components/layout/Sidebar.tsx:20` | chrome | Tenant name uses the chrome mark. |
| `src/components/layout/NavItemLink.tsx:33` | chrome | Active rail uses the mark while legacy palettes retain their primary fill. |
| `src/app/globals.css:410` | chrome | Active navigation icon uses the chrome mark. |
| `src/app/globals.css:412` | chrome | Keyboard outline uses chrome focus. |
| `src/app/globals.css:496` | chrome | Header surface, foreground and border. |
| `src/app/globals.css:497` | chrome | Header caption keeps its quieter default shade. |
| `src/app/globals.css:498` | chrome | Header control uses secondary text. |
| `src/app/globals.css:499` | chrome | Header hover fill and foreground. |
| `src/app/globals.css:500` | chrome | Header focus outline. |
| `src/components/layout/topbar/IconButton.tsx:23` | chrome | Header button resting surface, border and ink. |
| `src/components/layout/topbar/TopBar.tsx:28` | chrome | Breadcrumb caption, back link, hover or current page ink. |
| `src/components/layout/topbar/TopBar.tsx:30` | chrome | Breadcrumb caption, back link, hover or current page ink. |
| `src/components/layout/topbar/TopBar.tsx:38` | chrome | Breadcrumb caption, back link, hover or current page ink. |
| `src/components/layout/topbar/TopBar.tsx:45` | chrome | Breadcrumb caption, back link, hover or current page ink. |

## Search results

| Source at base | Verdict | Reason |
| --- | --- | --- |
| `src/app/(auth)/change-password/page.tsx:74` | stays dark | Sign-in flow uses a separate unauthenticated layout. |
| `src/app/(auth)/change-password/page.tsx:80` | stays dark | Sign-in flow uses a separate unauthenticated layout. |
| `src/app/(auth)/change-password/page.tsx:147` | stays dark | Sign-in flow uses a separate unauthenticated layout. |
| `src/app/(dashboard)/command-center/_components/SearchToolbar.tsx:112` | stays dark | Command centre loading indicator inside page content. |
| `src/app/(dashboard)/layout.tsx:122` | stays dark | Loading logo keeps its fixed dark backing. |
| `src/app/(dashboard)/management-dashboard/_components/RankChip.tsx:8` | stays dark | Rank text contrasts with the medal fill. |
| `src/app/(dashboard)/management-dashboard/_components/RankChip.tsx:9` | stays dark | Rank text contrasts with the medal fill. |
| `src/app/(dashboard)/management-dashboard/_components/TvMode.tsx:29` | stays dark | TV mode owns a fixed dark wallboard. |
| `src/app/(dashboard)/management-dashboard/_components/TvMode.tsx:80` | stays dark | TV mode owns a fixed dark wallboard. |
| `src/app/(dashboard)/settings/_components/SystemSection.tsx:36` | stays dark | Settings icon tile needs the fixed dark backing. |
| `src/app/(dashboard)/vehicle-checks/_components/ChecksFilterBar.tsx:95` | stays dark | Vehicle check filter, diagram or checkbox uses local control colours. |
| `src/app/(dashboard)/vehicle-checks/_components/ReadOnlyDiagram.tsx:87` | stays dark | Vehicle check filter, diagram or checkbox uses local control colours. |
| `src/app/(dashboard)/vehicle-checks/_components/assessment/AssessmentControls.tsx:132` | stays dark | Vehicle check filter, diagram or checkbox uses local control colours. |
| `src/app/(dashboard)/workshop/_components/quotation-review/MarkupTable.tsx:51` | stays dark | Quotation total divider belongs to table content. |
| `src/app/(dashboard)/workshop/_components/quotation-review/MarkupTable.tsx:110` | stays dark | Quotation total divider belongs to table content. |
| `src/app/(dashboard)/workshop/_components/quotation-review/MarkupTable.tsx:137` | stays dark | Quotation total divider belongs to table content. |
| `src/app/dark.css:9` | stays dark | Comment describes fixed colours in the current palette system. |
| `src/app/dark.css:10` | stays dark | Comment describes fixed colours in the current palette system. |
| `src/app/dark.css:13` | stays dark | Comment describes fixed colours in the current palette system. |
| `src/app/dark.css:28` | stays dark | Comment describes fixed colours in the current palette system. |
| `src/app/dark.css:54` | stays dark | Comment describes fixed colours in the current palette system. |
| `src/app/design-preview/page.tsx:78` | stays dark | Isolated design example or preview label. |
| `src/app/design-preview/ui/FormPreview.tsx:34` | stays dark | Isolated design example or preview label. |
| `src/app/design-preview/ui/page.tsx:48` | stays dark | Isolated design example or preview label. |
| `src/app/design-preview/ui/page.tsx:72` | stays dark | Isolated design example or preview label. |
| `src/app/design-preview/ui/page.tsx:97` | stays dark | Isolated design example or preview label. |
| `src/app/design-preview/ui/page.tsx:112` | stays dark | Isolated design example or preview label. |
| `src/app/error.tsx:35` | stays dark | Standalone error page keeps its fallback colours. |
| `src/app/error.tsx:47` | stays dark | Standalone error page keeps its fallback colours. |
| `src/app/error.tsx:54` | stays dark | Standalone error page keeps its fallback colours. |
| `src/app/global-error.css:10` | stays dark | Standalone error page keeps its fallback colours. |
| `src/app/global-error.css:57` | stays dark | Standalone error page keeps its fallback colours. |
| `src/app/global-error.css:58` | stays dark | Standalone error page keeps its fallback colours. |
| `src/app/global-error.css:59` | stays dark | Standalone error page keeps its fallback colours. |
| `src/app/globals.css:35` | stays dark | Accent contrast for content and fixed dark surfaces. |
| `src/app/globals.css:36` | stays dark | Accent contrast for content and fixed dark surfaces. |
| `src/app/globals.css:43` | stays dark | Fixed neutral ramp for tiles, bands and dark content. |
| `src/app/globals.css:44` | stays dark | Fixed neutral ramp for tiles, bands and dark content. |
| `src/app/globals.css:46` | stays dark | Describes the mode-dependent inverse controls. |
| `src/app/globals.css:47` | stays dark | Describes the mode-dependent inverse controls. |
| `src/app/globals.css:52` | stays dark | Fixed neutral ramp for tiles, bands and dark content. |
| `src/app/globals.css:53` | stays dark | Fixed neutral ramp for tiles, bands and dark content. |
| `src/app/globals.css:75` | stays dark | Fixed neutral ramp for tiles, bands and dark content. |
| `src/app/globals.css:92` | chrome | Legacy alias for the navigation chrome. Keep for compatibility and move consumers to the new names. |
| `src/app/globals.css:93` | chrome | Legacy alias for the navigation chrome. Keep for compatibility and move consumers to the new names. |
| `src/app/globals.css:94` | chrome | Legacy alias for the navigation chrome. Keep for compatibility and move consumers to the new names. |
| `src/app/globals.css:95` | chrome | Legacy alias for the navigation chrome. Keep for compatibility and move consumers to the new names. |
| `src/app/globals.css:96` | chrome | Legacy alias for the navigation chrome. Keep for compatibility and move consumers to the new names. |
| `src/app/globals.css:97` | chrome | Legacy alias for the navigation chrome. Keep for compatibility and move consumers to the new names. |
| `src/app/globals.css:98` | chrome | Legacy alias for the navigation chrome. Keep for compatibility and move consumers to the new names. |
| `src/app/globals.css:99` | chrome | Legacy alias for the navigation chrome. Keep for compatibility and move consumers to the new names. |
| `src/app/globals.css:258` | stays dark | Describes dashboard content bands. |
| `src/app/globals.css:371` | stays dark | Describes dashboard content bands. |
| `src/app/globals.css:392` | chrome | Shell background. |
| `src/app/globals.css:393` | chrome | Shell text. |
| `src/app/globals.css:394` | chrome | Outer divider. |
| `src/app/globals.css:396` | chrome | Section divider. |
| `src/app/globals.css:397` | chrome | Navigation metadata. |
| `src/app/globals.css:398` | chrome | Control text. |
| `src/app/globals.css:399` | chrome | Control hover. |
| `src/app/globals.css:401` | chrome | Search fill. |
| `src/app/globals.css:402` | chrome | Search outline. |
| `src/app/globals.css:403` | chrome | Search text. |
| `src/app/globals.css:406` | chrome | Search hint. |
| `src/app/globals.css:407` | chrome | Navigation link. |
| `src/app/globals.css:408` | chrome | Link hover. |
| `src/app/globals.css:409` | chrome | Active link fill and text. |
| `src/app/globals.css:462` | stays dark | Stat tone identifier controls the indicator dot. |
| `src/app/globals.css:1339` | stays dark | The TV kiosk has its own fixed dark canvas. |
| `src/app/globals.css:1351` | stays dark | The TV kiosk has its own fixed dark canvas. |
| `src/app/globals.css:1361` | stays dark | The TV kiosk has its own fixed dark canvas. |
| `src/app/globals.css:1417` | stays dark | Guide imagery and hints keep their own dark palette. |
| `src/app/globals.css:1419` | stays dark | Guide imagery and hints keep their own dark palette. |
| `src/app/globals.css:1428` | stays dark | Guide imagery and hints keep their own dark palette. |
| `src/app/globals.css:1439` | stays dark | Guide imagery and hints keep their own dark palette. |
| `src/app/globals.css:1440` | stays dark | Guide imagery and hints keep their own dark palette. |
| `src/app/globals.css:1441` | stays dark | Guide imagery and hints keep their own dark palette. |
| `src/app/globals.css:1442` | stays dark | Guide imagery and hints keep their own dark palette. |
| `src/app/globals.css:1516` | stays dark | Guide imagery and hints keep their own dark palette. |
| `src/app/globals.css:1527` | stays dark | Guide imagery and hints keep their own dark palette. |
| `src/app/guide/guide-pages.css:35` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide-pages.css:36` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide-pages.css:119` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide-pages.css:177` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide-pages.css:428` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide-shot.css:58` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide-shot.css:108` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide-shot.css:144` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide.css:35` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide.css:60` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide.css:70` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide.css:158` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/guide/guide.css:159` | stays dark | Guide controls and illustrations use a fixed dark palette. |
| `src/app/m/(app)/accidents/_components/AccidentWizard.tsx:64` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/DoneScreen.tsx:39` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/DoneScreen.tsx:41` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/DoneScreen.tsx:66` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/DoneScreen.tsx:73` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/DoneScreen.tsx:80` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/Fields.tsx:8` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/Fields.tsx:144` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/Fields.tsx:221` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/Fields.tsx:250` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/NewStatementForm.tsx:37` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/NewStatementForm.tsx:48` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/ReviewParts.tsx:22` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/ReviewParts.tsx:28` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/ReviewParts.tsx:42` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/ReviewParts.tsx:47` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/ReviewParts.tsx:61` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/ReviewParts.tsx:62` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/ReviewParts.tsx:75` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/ReviewParts.tsx:93` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/SketchPad.tsx:34` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/SketchPad.tsx:139` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepAccident.tsx:38` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepAccident.tsx:56` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepConditions.tsx:85` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepParties.tsx:19` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepParties.tsx:27` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepPhotos.tsx:92` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepPhotos.tsx:95` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepReview.tsx:25` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepReview.tsx:40` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepReview.tsx:64` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepSketch.tsx:52` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/StepSketch.tsx:62` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/_components/WizardChrome.tsx:41` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/accidents/page.tsx:33` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/_components/ActiveJobs.tsx:71` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/_components/JobsSummary.tsx:27` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/AmendClaimSheet.tsx:87` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/AmendClaimSheet.tsx:110` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/AmendClaimSheet.tsx:135` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/ClaimAllowanceSection.tsx:121` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/DetailReasonSheet.tsx:58` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/DetailReasonSheet.tsx:82` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/EarlyJobBar.tsx:45` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/FailedJobControl.tsx:51` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/JobTypeRows.tsx:41` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/JobTypeRows.tsx:58` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/JobTypeRows.tsx:82` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/PhotosSection.tsx:214` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/ScheduleSection.tsx:55` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/VehicleExpensesSection.tsx:35` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/VehicleExpensesSection.tsx:65` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/VehicleExpensesSection.tsx:67` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/VehicleExpensesSection.tsx:220` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/VehicleExpensesSection.tsx:236` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/VehicleOutcomeSection.tsx:86` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/VehicleOutcomeSection.tsx:103` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/VehicleOutcomeSection.tsx:176` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/VehicleOutcomeSection.tsx:189` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/VehicleOutcomeSection.tsx:190` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/WorkshopScopeRows.tsx:38` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/backToBack/BackToBackSheet.tsx:55` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/backToBack/ConfirmStep.tsx:20` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/backToBack/ReasonStep.tsx:31` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/backToBack/VehiclePicker.tsx:50` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/backToBack/VehiclePicker.tsx:68` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/backToBack/fieldClass.ts:5` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/backToBack/fieldClass.ts:6` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/condition/BreakdownFormBlock.tsx:9` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/condition/JobConditionActions.tsx:37` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/condition/JobConditionActions.tsx:44` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/condition/JobConditionParts.tsx:101` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/condition/JobConditionParts.tsx:105` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/condition/JobConditionParts.tsx:107` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/condition/JobConditionParts.tsx:133` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/condition/JobConditionParts.tsx:144` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/condition/JobConditionSheet.tsx:47` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/BatteryLevel.tsx:28` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/BatteryLevel.tsx:36` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/BatteryLevel.tsx:40` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/DashboardCheckParts.tsx:23` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/DashboardCheckParts.tsx:72` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/DashboardCheckParts.tsx:94` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/DashboardCheckSheet.tsx:105` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/DashboardCheckSheet.tsx:164` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/FuelGauge.tsx:68` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/OdometerReadout.tsx:35` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/OdometerReadout.tsx:49` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/ReplacementArrivalCheck.tsx:21` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/ReplacementArrivalCheck.tsx:28` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/mileage/ServiceGauge.tsx:68` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/start/StartVehiclePicker.tsx:34` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/start/StartVehiclePicker.tsx:39` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/assignments/detailing/_components/start/StartVehiclePicker.tsx:65` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/claims/_components/ClaimCard.tsx:34` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/claims/_components/ClaimCard.tsx:39` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/claims/_components/ClaimCard.tsx:42` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/claims/new/_components/ClaimFormParts.tsx:15` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/claims/new/_components/ClaimFormParts.tsx:50` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/claims/new/_components/ClaimFormParts.tsx:73` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/help/_components/StepList.tsx:28` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/help/install/page.tsx:37` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/help/install/page.tsx:49` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/help/install/page.tsx:101` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/help/install/page.tsx:108` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/help/install/page.tsx:122` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/help/job/page.tsx:27` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/help/job/page.tsx:31` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/help/page.tsx:55` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/help/page.tsx:64` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/job-statement/_components/StatementControls.tsx:46` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/job-statement/_components/StatementDayList.tsx:34` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/job-statement/_components/StatementDayList.tsx:36` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/job-statement/_components/StatementRowCard.tsx:37` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/job-statement/_components/StatementRowCard.tsx:52` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/job-statement/_components/StatementSummaryCard.tsx:9` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/job-statement/_components/StatementSummaryCard.tsx:12` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/job-statement/_components/StatementSummaryCard.tsx:31` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/lta/_components/InspectionCard.tsx:21` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/lta/_components/InspectionCard.tsx:27` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/lta/page.tsx:146` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/recoveries/_components/RecoveriesToolbar.tsx:39` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/recoveries/detail/_components/RecoveryFacts.tsx:23` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/recoveries/detail/_components/RecoveryFacts.tsx:54` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/recoveries/detail/_components/RecoveryHeader.tsx:28` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/recoveries/detail/_components/RecoveryLifecycle.tsx:15` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/recoveries/new/_components/RecoveryCreatedPanel.tsx:60` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/recoveries/new/_components/SituationSection.tsx:42` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/recoveries/new/_components/SituationSection.tsx:101` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalPicker.tsx:20` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalPicker.tsx:23` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalPicker.tsx:29` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalPicker.tsx:52` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalPicker.tsx:90` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalPicker.tsx:114` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalSections.tsx:10` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalSections.tsx:42` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalSections.tsx:44` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalSections.tsx:80` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalSections.tsx:85` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/_components/RentalSections.tsx:121` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/rentals/page.tsx:136` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/sync/_components/QueuedItemRow.tsx:292` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/GeneratedScreen.tsx:32` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/GeneratedScreen.tsx:38` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/GeneratedScreen.tsx:56` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/JobPickerSheet.tsx:75` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/JobPickerSheet.tsx:109` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/JobPickerSheet.tsx:136` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/OldFormNotice.tsx:13` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/OldFormNotice.tsx:51` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/OldFormNotice.tsx:64` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/OldFormNotice.tsx:71` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/PreviewPdfButton.tsx:61` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/RentalLegQuestion.tsx:33` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/RentalLegQuestion.tsx:45` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/SignatureSlotCard.tsx:71` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/SignatureSlotCard.tsx:72` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/SignatureSlotCard.tsx:159` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/SignatureSlotCard.tsx:243` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/StageParts.tsx:29` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/StageParts.tsx:43` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/TemplatePicker.tsx:42` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/TemplatePicker.tsx:63` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/TemplatePicker.tsx:68` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VehicleClassQuestion.tsx:27` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VehicleClassQuestion.tsx:48` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VehicleTabBar.tsx:22` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VehicleTabBar.tsx:57` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VehicleTabBar.tsx:65` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherEditorFooter.tsx:69` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherEditorHeader.tsx:94` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherEditorHeader.tsx:124` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherEditorHeader.tsx:130` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherFieldInput.tsx:80` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherFormRow.tsx:23` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherFormRow.tsx:24` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherGuide.tsx:21` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherGuide.tsx:22` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherMasthead.tsx:43` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherMasthead.tsx:77` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherSectionCard.tsx:74` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherSectionCard.tsx:192` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherSectionHead.tsx:8` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherSectionHead.tsx:41` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/VoucherSectionHead.tsx:75` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/CanvasChrome.tsx:19` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/CanvasChrome.tsx:26` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/CanvasChrome.tsx:84` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/ComparePanel.tsx:12` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/DiagramSvg.tsx:43` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/EnergyInputs.tsx:13` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/EnergyInputs.tsx:28` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/EnergyInputs.tsx:59` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/EnergyInputs.tsx:69` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkFields.tsx:11` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkFields.tsx:12` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkFields.tsx:61` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkFields.tsx:94` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkList.tsx:61` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkPhotoTiles.tsx:53` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkPin.tsx:118` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkPin.tsx:119` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkPin.tsx:124` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkSheet.tsx:67` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkSheet.tsx:74` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/MarkSheet.tsx:154` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/PreExistingChoice.tsx:28` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/PreExistingChoice.tsx:32` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/PreExistingChoice.tsx:37` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/PreExistingChoice.tsx:41` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/PreExistingChoice.tsx:54` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/ReadingsCard.tsx:51` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/ReadingsCard.tsx:81` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/ReadingsCard.tsx:123` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/StageDriven.tsx:17` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/UndoToast.tsx:26` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/VehicleConditionCard.tsx:138` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/condition/VehicleConditionCard.tsx:141` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/customerCopy/CustomerCopyStep.tsx:53` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/customerCopy/CustomerCopyStep.tsx:109` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/customerCopy/CustomerCopyStep.tsx:114` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/customerCopy/CustomerCopyStep.tsx:130` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/customerCopy/CustomerCopyStep.tsx:168` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/customerCopy/RecipientFields.tsx:50` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/customerCopy/RecipientFields.tsx:97` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/preopen/TyreGrid.tsx:188` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/voucherFieldKinds.tsx:25` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/voucherFieldKinds.tsx:31` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/voucherFieldKinds.tsx:101` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/voucherFieldKinds.tsx:106` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/voucherFieldKinds.tsx:127` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/voucherFieldKinds.tsx:149` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/voucher-forms/_components/voucherFieldKinds.tsx:164` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/vouchers/page.tsx:185` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/(app)/vouchers/page.tsx:186` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/m/login/page.tsx:124` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/app/not-found.tsx:12` | stays dark | Standalone error page keeps its fallback colours. |
| `src/app/not-found.tsx:18` | stays dark | Standalone error page keeps its fallback colours. |
| `src/app/palettes.css:3` | stays dark | Comment describes fixed colours in the current palette system. |
| `src/app/q/[token]/page.tsx:138` | stays dark | Public quotation view keeps its own colours. |
| `src/app/q/[token]/page.tsx:179` | stays dark | Public quotation view keeps its own colours. |
| `src/app/q/[token]/page.tsx:209` | stays dark | Public quotation view keeps its own colours. |
| `src/app/q/[token]/page.tsx:221` | stays dark | Public quotation view keeps its own colours. |
| `src/app/q/[token]/page.tsx:262` | stays dark | Public quotation view keeps its own colours. |
| `src/app/q/[token]/page.tsx:268` | stays dark | Public quotation view keeps its own colours. |
| `src/app/q/[token]/page.tsx:274` | stays dark | Public quotation view keeps its own colours. |
| `src/app/q/[token]/page.tsx:294` | stays dark | Public quotation view keeps its own colours. |
| `src/app/v/_components/AuthShell.tsx:23` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/AuthShell.tsx:82` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/FormControls.tsx:9` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/FormControls.tsx:11` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/FormControls.tsx:13` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/FormControls.tsx:14` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/FormControls.tsx:60` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/FormControls.tsx:61` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/FormControls.tsx:62` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/FormControls.tsx:100` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/FormControls.tsx:103` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/JobBuckets.tsx:43` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/JobBuckets.tsx:57` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/JobBuckets.tsx:58` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/JobBuckets.tsx:66` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/JobBuckets.tsx:120` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/JobCard.tsx:20` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/JobCard.tsx:25` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/JobCard.tsx:43` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/JobCard.tsx:46` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/JobCard.tsx:47` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/KpiStrip.tsx:37` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/OfflineNotice.tsx:21` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/PasswordChecklist.tsx:19` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/VendorHeader.tsx:30` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/VendorHeader.tsx:48` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/VendorHeader.tsx:49` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/VendorHome.tsx:42` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/VendorHome.tsx:53` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/vendorShell.module.css:9` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/vendorShell.module.css:108` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/vendorShell.module.css:109` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/vendorShell.module.css:165` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/_components/vendorShell.module.css:166` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/AuthorisedBanner.tsx:31` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/AuthorisedBanner.tsx:32` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/AuthorisedBanner.tsx:45` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/AuthorisedBanner.tsx:87` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/AuthorisedBanner.tsx:93` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/AuthorisedBanner.tsx:102` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/CcrNotes.tsx:8` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/CcrNotes.tsx:11` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/CcrNotes.tsx:13` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/JobQuotes.tsx:46` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/JobView.tsx:17` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/JobView.tsx:18` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/JobView.tsx:94` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/JobView.tsx:100` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/PhotoDialog.tsx:45` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/PhotoDialog.tsx:85` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/PhotoStrip.tsx:23` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/PhotoStrip.tsx:36` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/QuotationSummary.tsx:31` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/QuotationSummary.tsx:59` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/QuotationSummary.tsx:68` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/QuotationSummary.tsx:76` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/QuotationSummary.tsx:87` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/ReadyReturnSheet.tsx:50` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/ReadyReturnSheet.tsx:58` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/ReadyReturnSheet.tsx:66` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/ReadyReturnSheet.tsx:80` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/ReadyReturnSheet.tsx:92` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/SupplementaryButton.tsx:29` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/SupplementaryButton.tsx:32` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/SupplementaryButton.tsx:39` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/Timeline.tsx:12` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/Timeline.tsx:29` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/Timeline.tsx:33` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/VehiclePanel.tsx:11` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/DescriptionCombobox.tsx:83` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/DescriptionCombobox.tsx:84` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/DescriptionCombobox.tsx:85` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/DescriptionCombobox.tsx:94` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/DescriptionCombobox.tsx:107` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/LineRow.tsx:35` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/LineRow.tsx:36` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/LineRow.tsx:41` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/LineRow.tsx:99` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/LineRow.tsx:140` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/LineRow.tsx:141` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/LineRow.tsx:142` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/QuoteEditor.tsx:35` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/QuoteEditor.tsx:37` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/QuoteEditor.tsx:150` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/QuoteEditor.tsx:202` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/QuoteEditor.tsx:235` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/QuoteEditorSlot.tsx:50` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/QuoteEditorSlot.tsx:88` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/QuoteEditorSlot.tsx:95` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/ReviewSheet.tsx:40` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/ReviewSheet.tsx:49` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/ReviewSheet.tsx:54` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/ReviewSheet.tsx:58` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/ReviewSheet.tsx:72` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/ReviewSheet.tsx:85` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/ReviewSheet.tsx:100` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/SaveStatus.tsx:39` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/TotalsBar.tsx:24` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/TypeSegmented.tsx:48` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/TypeSegmented.tsx:50` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/TypeSegmented.tsx:51` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/UndoBar.tsx:28` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/jobs/[id]/_components/quote-editor/UndoBar.tsx:33` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/layout.tsx:25` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/layout.tsx:28` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/app/v/layout.tsx:45` | stays dark | Vendor portal uses an independent layout and palette. |
| `src/components/charts/AreaTrend.tsx:99` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/ColumnChart.tsx:92` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/ColumnChartParts.tsx:30` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/Donut.tsx:66` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/Leaderboard.tsx:27` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/LineChart.tsx:99` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/StatTile.tsx:10` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/StatTile.tsx:15` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/StatTile.tsx:22` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/chart-tokens.ts:32` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/chart-tokens.ts:34` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/charts/chart-tokens.ts:43` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/fleet/dashboard/FleetCompositionSection.tsx:35` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/fleet/dashboard/FleetCompositionSection.tsx:39` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/fleet/dashboard/FleetCompositionSection.tsx:85` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/incentives/time-record/EarningsPulse.tsx:88` | stays dark | Chart series, labels or tone metadata follow chart semantics. |
| `src/components/layout/AccessGuard.tsx:42` | stays dark | Access denial icon tile stays on the fixed neutral-800 equivalent. |
| `src/components/maintenance/MaintenanceDialog.tsx:33` | stays dark | Dialog scrim dims the page behind it. |
| `src/components/mobile/ChargeRow.tsx:162` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/ChargeRow.tsx:174` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/CompletedFilterBar.tsx:26` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/CompletedFilterBar.tsx:27` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/CompletedFilterBar.tsx:71` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/ContactLinks.tsx:4` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/FlashToast.tsx:41` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/MobileBackButton.tsx:24` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/MobileHeader.tsx:30` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/MobilePhotoPicker.tsx:369` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/PickedPhotoReview.tsx:38` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/PickedPhotoReview.tsx:56` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/PickedPhotoReview.tsx:64` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/RosterSlotChips.tsx:50` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/SignaturePad.tsx:17` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/VoucherRow.tsx:108` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/VoucherRow.tsx:118` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/breakdown/BreakdownSection.tsx:204` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/breakdown/BreakdownSection.tsx:211` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/breakdown/FormControls.tsx:33` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/CaptureChecklist.tsx:20` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/CompletionReceipt.tsx:45` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/CompletionReceipt.tsx:58` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/CompletionReceipt.tsx:66` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/FormSection.tsx:93` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/JobEvidenceStatus.tsx:39` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/JobEvidenceStatus.tsx:53` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/JobEvidenceStatus.tsx:60` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/MobileButton.tsx:25` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/SectionJumpList.tsx:35` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/SegmentedTabs.tsx:21` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/SegmentedTabs.tsx:42` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/SegmentedTabs.tsx:43` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/SummaryCard.tsx:30` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/SummaryCard.tsx:48` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/VehicleIdentity.tsx:40` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/VehicleIdentity.tsx:47` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/VehicleIdentity.tsx:56` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/VehicleIdentity.tsx:98` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/VisitHeader.tsx:32` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/VisitHeader.tsx:69` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/VisitHeader.tsx:80` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/VisitProgress.tsx:27` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/kit/VisitProgress.tsx:30` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/notifications/AlertsCard.tsx:64` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/notifications/AlertsCard.tsx:83` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/notifications/AlertsCard.tsx:97` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/notifications/AlertsCard.tsx:113` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/notifications/AlertsCard.tsx:125` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/notifications/NotificationBell.tsx:44` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/notifications/NotificationBell.tsx:90` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/mobile/notifications/NotificationBell.tsx:125` | stays dark | Field mobile UI keeps its own colours outside dashboard themes. |
| `src/components/runner/BreakdownForm.tsx:183` | stays dark | Runner forms keep their independent colours. |
| `src/components/runner/BreakdownForm.tsx:553` | stays dark | Runner forms keep their independent colours. |
| `src/components/runner/BreakdownForm.tsx:583` | stays dark | Runner forms keep their independent colours. |
| `src/components/runner/BreakdownForm.tsx:619` | stays dark | Runner forms keep their independent colours. |
| `src/components/runner/BreakdownForm.tsx:655` | stays dark | Runner forms keep their independent colours. |
| `src/components/runner/ClaimForm.tsx:222` | stays dark | Runner forms keep their independent colours. |
| `src/components/runner/ClaimForm.tsx:459` | stays dark | Runner forms keep their independent colours. |
| `src/components/runner/ClaimForm.tsx:475` | stays dark | Runner forms keep their independent colours. |
| `src/components/runner/ClaimForm.tsx:491` | stays dark | Runner forms keep their independent colours. |
| `src/components/traffic/LayerToggles.tsx:44` | stays dark | Map marker or layer toggle uses local map colours. |
| `src/components/traffic/map-icons.css:46` | stays dark | Map marker or layer toggle uses local map colours. |
| `src/components/traffic/map-icons.css:67` | stays dark | Map marker or layer toggle uses local map colours. |
| `src/components/ui/PhotoLightbox.tsx:82` | stays dark | Lightbox control ink contrasts with the white button. |
| `src/components/ui/PhotoLightbox.tsx:103` | stays dark | Lightbox control ink contrasts with the white button. |
| `src/lib/theme/build.ts:23` | stays dark | Theme identifier or preview data for the pinned default. |
| `src/lib/theme/pinned.ts:249` | stays dark | Theme identifier or preview data for the pinned default. |
| `src/lib/theme/pinned.ts:250` | stays dark | Theme identifier or preview data for the pinned default. |
| `src/lib/theme/previews.generated.ts:8` | stays dark | Theme identifier or preview data for the pinned default. |
| `src/lib/theme/recipes.ts:4` | stays dark | Theme identifier or preview data for the pinned default. |
| `src/lib/theme/recipes.ts:6` | stays dark | Theme identifier or preview data for the pinned default. |
| `src/lib/theme/recipes.ts:110` | stays dark | Theme identifier or preview data for the pinned default. |
| `src/lib/theme/recipes.ts:122` | stays dark | Theme identifier or preview data for the pinned default. |
| `src/lib/theme/resolve.ts:8` | stays dark | Reference colour for fixed dark surface contrast. |
| `src/lib/theme/resolve.ts:321` | stays dark | Reference colour for fixed dark surface contrast. |
| `src/lib/utils.ts:28` | stays dark | Example in a class-merging comment. |
| `src/lib/utils.ts:29` | stays dark | Example in a class-merging comment. |
| `src/server/accidents/pdf/render.ts:2` | stays dark | Exported document retains its print colours. |
| `src/server/damageBilling/pdf.ts:2` | stays dark | Exported document retains its print colours. |
| `src/server/pdf/houseStyle.ts:30` | stays dark | Exported document retains its print colours. |
| `src/server/pdf/houseStyle.ts:46` | stays dark | Exported document retains its print colours. |
| `src/server/pdf/houseStyle.ts:122` | stays dark | Exported document retains its print colours. |
| `src/server/preopen/qcPdf.ts:2` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleCondition/stamp.ts:87` | stays dark | Photo stamp needs a dark backing for white type. |
| `src/server/vehicleVoucherForms/pdf.ts:3` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutive.ts:38` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutive.ts:176` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutive.ts:194` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutive.ts:202` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutive.ts:211` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutive.ts:261` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:63` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:74` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:84` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:130` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:159` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:163` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:186` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:274` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:353` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:382` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:415` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:458` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:463` | stays dark | Exported document retains its print colours. |
| `src/server/vehicleVoucherForms/pdfExecutiveStage.ts:466` | stays dark | Exported document retains its print colours. |
| `src/server/vendorPortal/pdf.ts:2` | stays dark | Exported document retains its print colours. |
