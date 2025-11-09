# WebGL Basketball Court

Static-to-interactive THREE.js project: a regulation basketball court with complete scene infrastructure and a fully featured shooting system (physics, controls, UI).
⸻

# Getting Started

    •	Clone the repository
    •	Install Node.js (LTS recommended)
    •	Start the local server:

node index.js

    •	Open your browser at: http://localhost:8000

⸻

# Complete Instructions

All detailed requirements and specs are provided in:

basketball_exercise_instructions.html

⸻

# Programmer

• Lidor Amraby

⸻

# Technical Details

• Run the server with: node index.js
• Access in browser at: http://localhost:8000￼
• Stack: WebGL via THREE.js, minimal Node HTTP server, WebAudio for sounds

⸻

# Controls

• Shooting & Aiming
• C: Auto-aim toward the nearest hoop
• A: Aim at Home hoop (in Three-Point mode: switch shooter to Home side)
• D: Aim at Away hoop (in Three-Point mode: switch shooter to Away side)
• Arrow keys: Manual ball positioning when not in flight
• Shift: Faster movement with arrows
• Camera
• 0–3: Camera presets
• O: Toggle OrbitControls
• Game Flow
• R: Full stateful reset (scores, modes, physics toggles, UI)
• +: Increment period counter (persisted in local state)

⸻

# Physics System Overview

• State vectors
Ball position p, velocity v, spin ω tracked each frame.
• Forces
• Gravity: g = (0, -9.8, 0)
• Drag (air resistance): F*d = ½ ρ C_d A |v|^2 opposite to v ⇒ acceleration a_d = - (F_d/m) * (v/|v|)
• Magnus (lift from spin): F*m ∝ ω × v ⇒ acceleration a_m = k * (ω × v)
• Wind: constant vector w added into velocity update when enabled
• Time integration (semi-Euler)

v ← v + (g + a_d + a_m + w) · Δt
p ← p + v · Δt
rotate ball mesh from v and ω (rolling/spin)

    •	Launch computation
    •	Aim toward target hoop, compute horizontal distance d
    •	Launch angle θ interpolated: θ = 60° + bias(d) · (−30°)  (in [30°, 60°])
    •	Shot power % → speed s = minSpeed + percent · (maxSpeed − minSpeed)
    •	Initial velocity set from (θ, dir)
    •	Collisions
    •	Backboard/poles: reflect v about surface normal n, apply restitution e
    •	Rim: split velocity into radial/tangential around hoop circle, reflect/damp, transfer tangential energy into ω
    •	Ground: when p.y ≤ radius, invert v.y ← −e·v.y then settle to v=0
    •	Game rules integration
    •	Flight flag: ball “in flight” until near-rest on ground; input disabled until settle
    •	Out-of-bounds: clamp to court; stop motion; count miss if mid-flight
    •	Entry-from-below guard: prevents scoring if ball passes upward through rim first
    •	Scoring: detect descending pass through hoop plane within rim radius after being above; award points; stop flight
    •	Wind refresh: randomize w after each settled shot and update HUD when enabled

⸻

# Scene Infrastructure (THREE.js)

• Regulation court (~28m × 15m) with floor mesh
• Markings: midcourt line, center circle, three-point arcs, etc.
• Implemented as thin meshes slightly above the floor to avoid z-fighting
• White MeshBasicMaterial for stable visibility
• Hoops (both ends):
• Backboard: white, slight transparency
• Rim: orange torus at 3.05m
• Net: segmented lines (≥ 8 segments)
• Support structure placed behind backboard
• Basketball:
• Orange sphere with black seams; physically simulated during shots
• Lighting & shadows:
• Ambient + shadow-casting directional light
• Appropriate cast/receive flags on court, hoops, and ball
• Camera:
• Perspective camera framing the full court
• OrbitControls toggle with O
• Responsiveness:
• Renderer size and camera aspect update on window resize

⸻

# Additional Features

• Multiple game modes: default, free shoot, timed challenge, and three-point mode with tailored rules and UI
• Dynamic scoreboard faces: only the camera-facing side is visible; updates per frame
• Period counter: displays “PERIOD n”; adjustable with +; persisted per game
• Power & aim controls: adjustable shot power; manual/home/away/auto-aim with on-screen feedback
• Manual movement: arrow-key ball positioning with sprint/friction when allowed
• Visual trail: per-shot trajectory line, color-coded for made vs. swish
• Particle bursts: celebratory effects on made shots (pooled)
• Net animation: procedural swing on rim contact or score
• Audio feedback: shoot, bounce, score, and chain sounds via WebAudio (with unlock and overrides)
• Air resistance & Magnus effect: optional toggles for realistic curves
• Spin effects: lift from ω × v, visible spin, gradual spin decay
• Wind simulation: toggle with HUD; randomized between shots
• Responsive UI panels: stats, free-shoot totals, timed challenge timer & leaderboard, and three-point controls
• Leaderboards: localStorage persistence of top scores per time duration with modal display
• Camera presets & orbit toggle: four preset views (0–3) and OrbitControls toggle
• Adaptive visuals: procedural court markings, environment reflections (cube camera), instanced bleachers
• Stateful reset: R resets scores, modes, physics toggles, and UI
• Entry-from-below guard: prevents scoring exploits
• Period counter persistence: remembered across resets
• Shift: faster movement with arrows
• C Auto-Aim, A/D Home/Away aim and three-point side switching

⸻

# Sources of External Assets

• Sounds: https://pixabay.com/sound-effects/￼

⸻

# Notes

• Tested in latest Chrome/Edge; enable “hardware acceleration.”
• If your GPU is constrained, consider lowering shadow map size or disabling reflections.
