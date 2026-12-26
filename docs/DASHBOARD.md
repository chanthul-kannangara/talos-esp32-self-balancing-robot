# TALOS dashboard

Start with the [project overview](../README.md) and choose the view that fits the question.

| View | How to open it | What it shows |
| --- | --- | --- |
| Offline review | `pnpm review` then open `TALOS-Review.html` | Five saved MuJoCo traces, results for all 192 trials, a CAD pose exercise and recorded hip readings |
| Offline dashboard | `pnpm demo` then open `TALOS-Dashboard.html` | Synthetic telemetry and mock control states |
| Development workspace | `pnpm dev` with a personal, isolated Firebase test configuration | The full React application with cloud and USB integrations |

Install dependencies with `pnpm install --frozen-lockfile` first. The standalone HTML exports contain the original assembly, fonts and scripts. The [builder](../tools/build-field-review.mjs) rejects cloud and USB dependencies or external stylesheet resources. The synthetic dashboard exercise is independent of the stored physics trials.

![Offline dashboard with a synthetic connection and a CAD view](images/Dashboard-ready.png)

[Mobile example](images/Dashboard-phone-active.png) · [Offline review](images/Offline-review.png) · [CAD assembly and rig limitations](../public/models/README.md)

## Check a standalone export

The [offline check](../tools/verify-offline.py) uses Python with Playwright and an installed Google Chrome. Run from the repository root. For a quick check after `pnpm demo` or `pnpm review`, choose the matching command. Only that HTML file needs to exist.

```sh
python tools/verify-offline.py verification --smoke dashboard
python tools/verify-offline.py verification --smoke review
```

Each smoke check opens the initial desktop view, checks the 13-part model, fonts, layout and content security policy, and watches for browser errors and network requests. The dashboard check verifies the initial hip angles and disabled controls. The review check verifies the five trial choices and playback button.

Before release, build both exports and run `python tools/verify-offline.py verification`. This default runs the full interaction, playback and mobile layout tests and saves screenshots. Smoke checks skip those steps. For custom locations, pass a screenshot directory whose parent contains the exported HTML files.

## Interpreting the display

- The [control protocol](../src/services/controlProtocol.mjs) checks firmware identity, device uptime, report age, boot ID, sequence and safety epoch. A request, its acknowledgement and the reported state are distinct. Pose packets alone cannot renew the command heartbeat.
- **V17** is restricted to monitoring and **All off** in this dashboard. **V18** is an uncommissioned candidate. A software stop request depends on the communications path and device response.
- USB is a view-only pose feed. The [reader](../src/services/usbPoseStream.js) checks framing, timestamps and restarts. The browser marks stale measurements and keeps the last feasible pose when an input becomes unreliable.
- The CAD view uses measured joint positions when the extended reference and sensor data are trustworthy. A temporary visual reference affects only the view. Requested joint positions cannot confirm physical motion.
- The October V17 capture measured 200 disarmed packets at 25.02 Hz with no sequence gaps and a median 40.01 ms device interval. The V18 target is at least 30 ms between USB frames, with adaptive spacing. Neither figure measures end-to-end display latency.

## Isolated development

For the full workspace, copy [the configuration template](../.env.example) to `.env.local` and provide the fields required by [firebaseClient.js](../src/services/firebaseClient.js) from an isolated test project. Keep service credentials and device secrets outside Vite variables and source control. The repository has no default deployment project.

The [role-based rule candidate](../database.secure.rules.json) separates device and operator identities. The older [rule set](../database.rules.json) and serial bridge are historical references. The bridge requires an explicit serial port and dedicated endpoint. The offline exports require neither. Do not deploy the historical rules or connect the bridge to a running robot.

The [verification guide](VERIFICATION.md) covers the local emulator, desktop build and test commands. An offline replay cannot establish functioning Wi-Fi, live camera streaming, endpoint calibration or physical stop response.
