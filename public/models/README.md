# TALOS CAD and telemetry views

`talos-assembly.glb` is a read-only SOLIDWORKS export of the user's `Assem1.SLDASM` assembly. The original assembly and part files were hash-checked and left unchanged.

The export contains 13 structural components. The dashboard adds two nominal 85 mm wheels and ten visible pin heads (four M4 and one M3 per side) in `src/components/cadHardware.js`. These are visual overlays, not replacements for physical measurements, bolt lengths or simulated thread contact. The wheel axle is located at the lower servo output, not at the center of its mounting plate.

The login model's decorative motion supports pause, reduced-motion preferences, background/offscreen suspension, and an SVG fallback when WebGL is unavailable.

The sign-in preview and each pose view share a single parsed CAD source per page through `cadStudio.js`. Each instance gets isolated geometry, transforms and materials. Camera framing includes the articulated links and instanced tread. Control, Posture and offline replays use `RobotPoseModel.jsx`. No controller state is written by a camera change.

`cadLegRig.js` articulates the five original components on each leg independently. Drive/support pivots are inferred from the exported part holes; a planar circle-intersection linkage preserves the reference component transforms. The native assembly's exported holes are not perfectly coincident (approximately 5–7 mm at the lower coupling), and glTF does not contain the SOLIDWORKS mates. Consequently, this is an inferred display rig, not a validated SOLIDWORKS constraint solution. Fully extended registration is estimated from maximum vertical wheel reach. Its angular offset, axis alignment, range and linkage motion must be checked against the physical robot during commissioning; matching geometry does not prove calibrated forward kinematics.

Trusted leg animation uses fresh, healthy raw encoders and the controller's captured extended reference. The browser computes each bend as `encoderSign * wrapDegrees(extendedReference - rawAngle)` independently; slider targets never drive the drawing. Missing calibration or bad magnetic fields hold the reference/previous legs by default. A separately enabled diagnostic preview uses a browser-only extended reference to show manual encoder changes, with an explicit untrusted label. It never unlocks powered controls. Browser references expire on reload or a changed robot boot identifier.

IMU pitch/roll update only with fresh, valid samples. The CAD uses negative MPU pitch (matching the reported mounting) and retains the roll sign. A latched controller fault and sample validity are distinct: a recovered valid sample can be displayed while motion is still blocked. Invalid samples leave the last body pose in place and blank the numerical angles. Delayed cloud samples are labelled. Unsolvable linkages retain the last feasible drawing with a warning. No wheel spin or absolute yaw is inferred from the hip encoders.

The client uses requestAnimationFrame with an 18 ms time constant for live pose, independent of the 330 ms 3D/Front/Side view transition. Reduced motion switches directly. Drawing stops at convergence and while hidden/offscreen. WebGL failures show an unavailable message; numerical readouts still work. V18 targets up to 33 Hz via Web Serial at 115200 baud. The app marks USB samples stale at 250 ms (checked every 100 ms) and cloud pose delayed at 3 s. The nominal 200 ms cloud pose interval is subject to network delays; it is not the onboard controller rate.

`node tools/validate-cad-rig.mjs` checks preservation of the 13 meshes, independent leg motion, nominal tire diameter, corrected bore alignment, cache recovery and 80 camera framings. At estimated full extension and a level body, the CAD places left/right servo pivots 235.67 / 234.99 mm above the tire contact plane. This is not clearance, body-top height, measured travel, a safe operating range or hardware proof.

`tools/pose-preview.html` is a development-only synthetic fixture, not part of the production Vite build. It tests independent leg interpolation and offline freezing without sending any commands to the robot.
