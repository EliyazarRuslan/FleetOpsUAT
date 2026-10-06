# Self-hosted fonts

Latin-subset variable `woff2` files served through `next/font/local` so production
builds never reach Google Fonts (a build-time network dependency that broke the
Docker image build on 2026-10-06).

| File | Family | Axes | Source |
|---|---|---|---|
| `InterTight-latin.woff2` | Inter Tight | wght 100–900 | fonts.google.com/specimen/Inter+Tight (OFL) |
| `JetBrainsMono-latin.woff2` | JetBrains Mono | wght 100–800 | fonts.google.com/specimen/JetBrains+Mono (OFL) |
| `Fraunces-latin.woff2` | Fraunces | opsz 9–144, wght 100–900 | fonts.google.com/specimen/Fraunces (OFL) |

All three are licensed under the SIL Open Font License 1.1. To refresh, download the
`/* latin */` slice from the Google Fonts CSS API with a modern browser UA.
