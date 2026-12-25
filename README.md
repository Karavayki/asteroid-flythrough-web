# Asteroid Fly-Through (browser edition)

**Play it at https://karavayki.github.io/asteroid-flythrough-web/** (keyboard is best; phones and tablets get on-screen controls).

![A space station with blue solar wings among tumbling grey rocks and stars](docs/screenshot.png)

Fly through an endless field of tumbling rocks, space stations and flying saucers, and break
rocks with your laser. A browser port of Andrei Kuznetsov's *Asteroid Fly-Through*, a pygame +
ModernGL game, written in TypeScript with [three.js](https://threejs.org/) (WebGL) and
[Vite](https://vite.dev/). The build is plain static files, so it can be hosted anywhere, for
example GitHub Pages.

The flight, the field and the lasers work as in the original: the same speeds, sizes, counts,
timings and saucer behaviour, from the original's `config.py` and `asteroid_field.py`. What
changed, and why, is in [PORT_NOTES.md](PORT_NOTES.md).

## Play

    npm ci
    npm run dev          # http://localhost:5173
    npm run build        # static site in dist/
    npm run preview      # serve dist/ at http://localhost:4173

| Key | Does |
| --- | --- |
| Arrows | turn up, down, left, right |
| W / S | fly faster / stop |
| A / D | slide left / right |
| Space | laser |
| P or Esc | pause |
| M | sound on/off |
| F2 | wire frame |
| double-click | full screen |

On phones and tablets on-screen controls appear: the arrows turn, Fast and Stop change speed,
Laser shoots, II pauses; tap the screen to start or go on.

You fly forward all the time. Every rock you break counts; the best score and the sound on/off
choice are kept in the browser's local storage.

Test and demo options in the address: `?seed=7` (the same field every time), `?quality=low`
(lower resolution for slow machines; the game also lowers it by itself when frames come too
slowly), `?touch=1` (show the on-screen controls).

### Sound

Gentle sound effects, kept soft and smooth on purpose, not arcade-like. The physical sounds are
real recordings: several takes of each, dealt like a shuffled deck so every take plays before any repeats (and never twice in a row), each time at
its own speed and loudness, so repeats never sound the same. The recordings are cut from the
[Versilian Community Sample Library](https://github.com/sgossner/VCSL) (CC0, public domain; the
same library Strudel uses) by `tools/bake_sounds.py`; every file and its source is listed in
[public/sounds/CREDITS.md](public/sounds/CREDITS.md). The laser has no real-world sound, so it is
made in the browser with the Web Audio API, in three slightly different shapes. Sounds in space
come from their side and get quieter with distance.

| Moment | Sound |
| --- | --- |
| Laser | a soft "fwip" gliding down, with a breath of air (made in the browser) |
| A rock breaks | pebbles rolling in an ocean drum, or gravel in a big shaker (10 takes), over a soft low thump; quick hits in a row add a rising hand chime |
| A saucer zaps a rock | a quick, soft shaker swish far away (6 takes) |
| A saucer flies close by | the glassy hum of a rubbed wine glass, falling a little as it passes (4 glasses) |
| Bumping into a rock or a station | a soft bass drum or muted frame drum (7 takes) |
| Start, pause, go on, a new best score | real hand chimes |

The recordings load after your first key press or tap (about 300 KB); until then, or if they
can't load, made-in-the-browser versions of the same sounds play.

## How it is built

| Original (Python) | Port (TypeScript) | Notes |
|---|---|---|
| `src/config.py` | `src/core/config.ts` | All tuning numbers. |
| `src/camera.py` | `src/core/camera.ts` | Same flight model and limits. |
| `src/asteroid_field.py` | `src/core/field.ts` | Field, wrapping, lasers, saucers, effects, bumping. |
| `generate_asteroids.py` | `src/core/shapes.ts` | Same recipe, seeded, built at four levels of detail. |
| `src/app.py` | `src/core/game.ts`, `src/main.ts` | Screens, keys, score; frame loop and touch input. |
| `src/renderer.py`, shaders | `src/render/view.ts` | Instanced drawing, the same sun and colours. |
| `assets/models/*.glb` | `src/render/models.ts` | Station and saucer rebuilt in code (see the notes). |
| (none) | `src/audio/`, `public/sounds/`, `tools/bake_sounds.py` | Sound effects: recorded takes and Web Audio recipes. |

Everything in `src/core` is plain TypeScript with no browser or three.js code, so the tests run
in Node. `src/render` reads the game state and draws it; it never changes the rules.

## Tests

    npm test             # logic, sound and soak tests (Vitest)
    npm run test:soak    # long soak: 10 seeds x 2 pilots x 10 minutes of flight
    npx playwright install chromium && npm run e2e   # the real build in a browser

- **Logic:** rock shapes (closed, outward-facing, the same at every level of detail, always inside
  their hit shape), the camera, wrapping, the laser hit test against the real rock surface,
  saucer zaps, effects, bumping, screens, keys and score.
- **Soak:** many seeds of flight with a test pilot and a "button masher", checking after every
  frame that all numbers are real, everything stays inside the field, the camera is never inside
  a rock, nothing piles up and the score only counts your own hits.
- **Sound:** every event makes its sound, panned and softer with distance; every sound is short,
  soft and fades out (checked in Node and by real rendering in the browser).
- **Browser:** every screen, the laser, close-ups, pause, mute, the phone layout, and a drawing
  audit on every frame (no bad numbers, nothing drawn twice, nothing broken drawn). Screenshots,
  including side-by-side moments to compare with the original, go to `e2e-shots/` and, on CI,
  to the `ci-shots` branch.

CI runs all of it on every push; a second workflow deploys `main` to GitHub Pages and then runs
the browser tests against the live site.

## License and credit

MIT, see [LICENSE](LICENSE). Game design and the original game by Andrei Kuznetsov. Ported to
the browser with the help of Claude (Anthropic). Recorded sounds: Versilian Community Sample
Library by Versilian Studios, CC0 (see [public/sounds/CREDITS.md](public/sounds/CREDITS.md)).
