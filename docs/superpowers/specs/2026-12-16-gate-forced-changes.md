# Charcoal contrast gate

No existing charcoal colour needed adjustment. All 103 light pairs and 99 dark pairs passed with the FleetOps values from `tokens-d40d46c4.json` and the derived roles. The gate has no exemptions.

The smallest light margin was the new off-switch track on the page and hover surface at 3.0061:1 against a 3:1 target. In dark mode, chart series 3 on the raised surface measured 3.1403:1 against 3:1.

## Slate borders

Charcoal retains `--ds-slate-300` at `#CBD5E1` and `--ds-slate-400` at `#94A3B8` in both modes. These values feed the mobile control border and the desktop control border mix.

CRM treats step 400 as metadata text and adjusts it to 5.2:1. FleetOps uses steps 300 and 400 for borders. Generated looks use the unadjusted neutral ramp at steps 300 and 400 in light mode and 700 and 500 in dark mode. Text starts at slate 500 and reaches 7:1 through slate 900 on all five text surfaces.
