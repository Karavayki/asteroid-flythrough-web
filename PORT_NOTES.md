# Port notes

What is different from the original Python game, and why. Everything not listed here works as
in the original.

## Fixes

- **The laser hit test follows the rock's shape.** The original tested a ball of 1.5 x scale,
  which missed the tips of long rocks and hit empty space beside round ones. The port tests the
  egg shape (ellipsoid) that holds the whole rock, turned the way the rock is turned. A test
  checks that every ray that touches the real rock surface counts as a hit.
- **The laser only reaches as far as you can see** (22 000 units). The original could break
  rocks far beyond the drawing distance, so you heard and scored hits on nothing.
- **The player's beam stays on the gun.** The original fixed the beam's start in space, so at
  full speed it was left behind during its 0.15 s. The beam now starts at the gun every frame.
- **You can't fly through rocks and stations any more.** The original let the camera pass
  inside rocks, so the screen filled with a rock's inside. The camera now slides off them with a
  small shake, a thud and an orange flash at the edges. Saucers are still passed through, as
  they move far too fast to dodge.
- **F2 wire frame works.** The original set a flag that nothing used.
- **Depth precision.** The original's near plane was 0.1 with a far plane of 22 000, which makes
  far rocks flicker through each other on many graphics chips. The port uses 10; the camera
  never gets that close to anything.
- **Wrapping after a long frame.** A very long frame could move the camera more than a whole
  field width; wrapping now repeats as often as needed so nothing is left outside the field.
- **Yaw stays a small number** however long you circle (it used to grow without limit).

## Polish

- **Speed.** The original drew every rock with its own draw call at 20 480 triangles each. The
  port draws each shape and detail level in one instanced call, picks the detail by how big the
  rock is on screen (5 120 down to 80 triangles), and skips what is outside the view. If frames
  still come too slowly, it lowers the drawing resolution by itself (`?quality=low` starts low).
- **Far rocks fade into the dark** instead of popping in at the edge of sight.
- **Stars.** A faint star field behind everything, so turning is easy to see. The original
  showed plain near-black.
- **Night side of the rocks.** The original's ambient light was 0.01, so the dark side of a
  rock vanished. A faint bluish fill light from the other side keeps its outline.
- **The window can be any shape.** The original was a fixed 1280 x 720 window. The port keeps
  the original's sideways view on wide screens and never goes past its 100 degree height on
  narrow ones, so phones held upright don't get a fish-eye view.
- **A game around the flight.** Title screen with a demo flight, a crosshair, a score of rocks
  you broke, a best score, pause (P, Esc, or when you switch tabs), sound effects, on-screen
  controls for phones. Enter or Space starts; Esc pauses instead of quitting (it's a web page).
- **Sparks** look like the original's (250 points, 10 000 to 30 000 units a second, fading in
  0.2 s), drawn round and with a little warmth, plus a short glow where the rock was.
- **A shot needs at least 0.12 s since the last one,** so a key that repeats can't fire a stream.

## Models

The original's station and saucer models (`space_station.glb`, `flying_saucer.glb`) have no
recorded source or licence, so this public repo doesn't include them. They are rebuilt from
simple shapes in `src/render/models.ts` with the same size and look: a station with a long gold
truss, eight blue solar wings and white modules; a blue saucer with a pink ring, a glass dome
and blinking rim lights. The five rock shapes are made the same way as the original's
`generate_asteroids.py`, but from a fixed seed, so everyone gets the same rocks. The unused
capybara model and the Poly Pizza asteroid are not used by the game and are not included.

## Colours

The original's shaders wrote colours straight to the screen with no colour conversion, and the
port does the same (`ColorManagement` off, linear output), so the same numbers give the same
greys. Lights are scaled for three.js's lighting maths so that a rock facing the sun is exactly
`0.19 x 3.0` bright, as in the original.

## Sounds

The original had no sound. The port's physical sounds (rocks breaking, bumps, saucers) are real
recordings from the CC0 Versilian Community Sample Library, with several takes each so repeats
vary; the laser and nothing-but-tone moments are made in the browser. See the README's Sound
section and `public/sounds/CREDITS.md`.
