# Android Dev Bridge

Zero-dependency Node.js CLI toolkit for authorized Android hardware diagnostics, boot image validation/staging, safe bootloader unlock dry-runs, read-only Enterprise MDM policy auditing, A/B partition slot health checks, and automated `.json`/`.md` diagnostic reporting.

## Quick Start

- `npm start` — Launch the interactive 9-option menu
- `npm test` — Run all 16 unit tests (`node --test`)
- `npm run help` — Show all CLI flags and usage
- `npm run check` — Auto-resolve USB ADB / Fastboot / Wireless ADB transport
- `npm run report` — Export unified JSON and Markdown reports to `./reports`

## WSL2 USB Setup

Attach your Android device from an elevated Windows PowerShell terminal using `usbipd list` and `usbipd attach --wsl --busid <BUSID>`.
