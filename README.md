# Disc Rush — Caldera Beach

**Play now:** extract the ZIP, then open `dist\index.html` in a recent Chrome or Edge with WebGPU and graphics acceleration enabled. No server, network, or install is needed to play. Use a keyboard and a landscape window. If your browser restricts local files, use the development server below.

## First rally

Press **Enter** to start. You're Pip, on the left. Run diagonally with **W + D** and tap **J** while moving to bank off the upper rail. Meet the disc to catch it automatically. Both you and Koa can run with the disc before throwing. You have 2.2 seconds after a catch before Pip drives automatically. Your opening serve waits for you.

| Keys | Action |
| --- | --- |
| Arrows or WASD | Move on your half, with or without the disc. |
| J or Z | Drive in your movement direction, following the dots. Stop to throw straight ahead. Running backward can score an own goal. Drives speed up with each return. |
| K or X | Lob to the yellow ring. Left for short, right for deep, up/down to choose the lane. Get under a descending lob to catch it. |
| Shift or Space | Without the disc, tap to dash in your movement direction or forward from rest. Your catch reach increases during the lunge. The mint bar fills as the dash recharges (0.72 s). |
| Esc or P / M | Pause or resume / toggle music and sound effects together. |

Red center goal: **5**. Gold wings: **3**. Uncaught lob: **2**. The player who conceded serves next. First to 12 or ahead after 30 seconds of live play wins the set. Ties go to sudden death. Take two sets to win.

Try **Up + J** from the opening serve for a double bank. A purely sideways drive goes straight to the rail, then rebounds at 45 degrees toward the opponent. Other rail hits mirror the incoming angle. Each hit sends gold sparks and a short shake toward the struck rail. Goals trigger a stronger, longer shake as the camera zooms toward the cage. The scoreboard stays steady. The system's reduced-motion preference disables screen shake, the scoring zoom and HUD pop animations.

## Build and test

Use Node.js 22.18+ and npm. From the extracted project folder:

```powershell
npm ci
npm test
npm run build
npm run dev
```

`build` type-checks and writes the offline game to `dist`. `dev` watches TypeScript, CSS and the GLB at `http://127.0.0.1:5173`; refresh after changes. Restart it after editing `index.html`. Stop with Ctrl+C. `npm test` exercises the match simulation without a GPU.

## Characters

Pip and Koa use the same `assets\droid1-hair.glb` with independent skeletons. Look for the mint and coral rings and dash trails to tell them apart. The rig uses Mixamo bone names plus three hair strands (`Hair_L`, `Hair_R`, `Hair_Back`, three bones each) under the head. The game poses the body at runtime and ignores animation clips in the GLB. The hair bones are driven by point springs in `src\hair.ts`: one particle per bone tail, solved from root to tip in world space so head and body motion swing the strands. Each particle has inertia, damping, light gravity and a strong pull back to its authored shape, keeps its bone length, can't swing more than about 29° from its rest direction and is pushed out of a sphere around the head. On the title screen, the character dances (bounce, sway and a hop every few seconds), with a light breeze, so the hair moves visibly. The build embeds the GLB in `game.js`, so playing or rebuilding doesn't need Blender.

`assets\Beachside.glb` is the earlier 15-joint character. To regenerate it from the original T-pose, run this optional step from the project folder with Blender 5.3, then rebuild:

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' -b --factory-startup --disable-autoexec --python-exit-code 1 -P .\tools\skin.py -- "$HOME\Downloads\Meshy_AI_Beachside_Android_Adventure_20261214_texture-cleaned.glb"
```

The script is fitted to this specific mesh. It welds the seams, reduces the triangle count, and writes joints, inverse bind matrices and normalized weights into `assets\Beachside.glb`. It does not modify the original.

`assets\droid1.glb` and `assets\droid1.fbx` hold the full-resolution character with a humanoid rig using Mixamo bone names (`mixamorig:*`) plus the nine hair bones, for animating in Mixamo or Blender. The game uses `droid1-hair.glb`.

## Palm and rocks asset

`assets\palm_rocks.glb` and `assets\palm_rocks.fbx` contain a low-poly cartoon palm tree with coconuts and five rocks (about 1.5k triangles). Their PBR materials use base color, normal and ORM maps (R = occlusion, G = roughness, B = metallic). The fronds are alpha-masked, double-sided cards. The textures are also in `assets\palm_rocks_textures`. The game doesn't load this asset yet. Regenerate everything, including `palm_rocks.blend`, with:

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.3\blender.exe' -b --factory-startup -P .\tools\palm_rocks.py
```

## Project map

- `src/match.ts`: 120 Hz simulation, automatic catches, CPU prediction, scoring and sets.
- `src/geometry.ts`, `island.ts`, `court.ts`: generated geometry, vertex colours, court markings, Babylon-lite and Babylon.js sponsor boards, goal cages, weighted palm skins and WGSL water/sky.
- `src/player.ts`: Babylon Lite skinning, match-driven poses, dash trails and the disc.
- `src/view.ts`, `impact.ts`: Babylon Lite cameras, disc flight, trajectory guides, pooled WGSL impact effects, goal lights and celebrations.
- `src/main.ts`, `style.css`, `index.html`: input, Web Audio synthesis, menus, vector lettering and scoreboard.

The renderer is **@babylonjs/lite 1.45.0** (WebGPU only). The environment, court, disc, visual effects and sound effects are procedural. The bundle includes Babylon Lite's license and notices. Development references: [BabylonSkills](https://github.com/RaananW/BabylonSkills) and the [arcade rules FAQ](https://gamefaqs.gamespot.com/arcade/564208-windjammers/faqs/10804). Disc Rush is an original game; its clock pauses for serves and camera cuts, and tied sets use sudden death.

## Music

[Tropical Sensation (Instrumental)](https://www.free-stock-music.com/mike-leite-tropical-sensation-instrumental.html) by [Mike Leite](https://soundcloud.com/mikeleite), via [Free Stock Music](https://www.free-stock-music.com), licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/deed.en_US). The original MP3 loops at 5% volume during matches so the sound effects stand out. Pausing or muting preserves playback position. Keep `music/CREDITS.txt` with the track; it includes the credit text for gameplay videos.
