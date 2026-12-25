# Media Hues landing intro + Explorer A7

## The landing page
Open http://localhost:5173/ (see "View"). The astronaut wades through an endless sea under cloud and the galaxy; one scroll opens the portal and flies through it to white. Scrolling up plays it back.

- `index.html` - page, wordmark, scroll cue. `js/main.js` - timeline, camera, lights, quality control.
- `js/light.js` - sky, colour wheel and portal, shared by backdrop, water and suit. `js/ocean.js` - wave spectrum, leg wake, reflections. `js/suit.js` - rigged suit and materials.
- Sky motion: galaxy sweep, turn and gas flow are in `sky()` (`js/light.js`); sliding star layers and shooting stars (`heavens`) are in `js/main.js`. Everything stands still for visitors who ask for reduced motion.
- Water: `SWELL` in `js/light.js` is the low swell; the wind chop is the wave spectrum in `js/ocean.js` (the `0.043` there sets how rough the sea is); `WATER_Y` is the water level. The water is fully opaque.
- Water round his legs: a real 3D fluid simulation (`js/fluid-core.js`, FLIP method: 33,000 particles on weak computers, 76,000 on strong ones). His shins and boots push it; surface, splash, drops and foam all come from it. It runs in the background (`js/fluid-worker.js`). `js/splash.js` feeds it the coming leg movement and draws what rises above the surface; `js/ocean.js` carries its foam out over the sea and makes the ripples: shin and boot of each leg are solid objects there too, pushing in proportion to how fast they move through the water (`force` in `js/splash.js`), and the wind waves break the rings up within a few metres. `npm run test:fluid` checks it without a browser.
- Sky: `sky()` in `js/light.js` puts the galaxy above a bank of cloud. The cloud picture is `textures/sky/clouds.jpg`, painted by `tools/make_clouds.py` (about a minute).
- Parallax: `parallax()` in `js/main.js` follows the pointer (or a tilted phone where the browser allows it) and drifts slowly by itself; `uLook` in `js/light.js` moves each sky layer by a different amount. Scrolling lifts the galaxy.
- Suit shading (`js/suit.js`): procedural stains and grain, water drops, normal and roughness maps, baked + moving ambient occlusion, subsurface scattering (`sss` per material), caustics, fresnel rim. Weak GPUs read the noise from a texture instead of computing it.
- `js/haze.js` - fog, starlight shafts and portal rays (the astronaut casts real shadows in them).
- `js/synth.js` generates all sound in code on a background thread; `js/sound.js` mixes it and syncs it to the walk and portal. Browsers only allow sound after a click, tap or key press.
- `tools/make_sky.py` - paints the Milky Way and the fog/foam noise into `textures/sky`.
- `models/explorer-a7-rigged.glb` (powerful GPUs), `-light.glb` (integrated GPUs, phones, first paint), `-mirror.glb` (reflection only). 23 bones and a baked `walk` clip.
- `tools/rig.py` - skeleton, skin weights and walk cycle: `python tools/rig.py 1.3 explorer-a7-rigged.glb` (light: 3.5, mirror and shadows: 6.0). The walk is 6 strides, each different. `npm run walk` replaces only the walk in both suit files (about a second).
- `backup/2026-12-25-fluid/` - the first fluid version, before the leg ripples.
- `backup/2026-12-25-sea/` - the version before the fluid simulation.
- `backup/2026-12-25-beach/` - the version with the beach. Backups stay on this computer; they are not on GitHub, and neither are `textures/4k/` and `reference/`.
- `backup/2026-12-25/` - code and `rig.py` from before the calm beach and the present walk.
- `backup/2026-12-24/` - the code as it was before the swell, opaque water and new walk. Its walk can be rebuilt with its own `rig.py`; the model files were not copied.
- When the screen is fully white the page fires `mediahues:intro-complete`; attach the next section there.
- `?quality=high` or `?quality=low` overrides the automatic GPU check. `FLIGHT` in `js/main.js` is the flight length in seconds.

## The suit

Astronaut suit sculpted entirely in code (Python + numpy) and rendered with three.js. No downloads needed.

- `viewer/index.html`, `viewer/suit.js` - the page: only the suit, on a reflective floor. Drag to rotate, scroll to zoom.
- `models/explorer-a7.glb` - full detail (about 2.0M triangles). `explorer-a7-light.glb` - shown while moving and in the reflection.
- `textures/suit/` - 4096x4096 artwork: seams, rivets, markings, wear (colour, normal, roughness).
- `textures/web/` - 4096x4096 tiling materials used by the page. `textures/4k/` - their lossless masters.
- `reference/` - the reference image.

Note: the full look (4K textures, artwork, ambient shading) is applied by `suit.js`. The GLB files hold shape and material names only.

## Rebuild
    python tools/art.py
    python tools/sculpt.py 1.0
    python tools/sculpt.py 2.0 explorer-a7-light.glb

## View
    python -m http.server 5173 --bind 127.0.0.1 --directory .
Then open http://localhost:5173/viewer/ (add `?view=front`, `back`, `side`, `helmet`, `chest`, `pack`, `legs` for set angles).
