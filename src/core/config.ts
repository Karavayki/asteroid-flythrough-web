/**
 * Every tuning number of the game, mostly from the original src/config.py.
 * Distances are in the original's world units; times are in seconds.
 */

// Camera (src/camera.py, src/config.py)
/** The original's vertical field of view at its 1280 x 720 window. */
export const CAMERA_FOV = 100;
export const REF_ASPECT = 1280 / 720;
/** The original used 0.1, which leaves almost no depth precision at 22 000 units; the camera is never that close to anything. */
export const CAMERA_NEAR = 10;
export const CAMERA_FAR = 22000;
export const CAMERA_BASE_SPEED = 1500;
export const CAMERA_STRAFE_SPEED = 1000;
/** Degrees per second for the arrow keys (CAMERA_ROTATION_SPEED 0.5 x 100). */
export const CAMERA_TURN_SPEED = 50;
export const PITCH_LIMIT = 89;

// Field (src/config.py)
export const ASTEROID_COUNT = 800;
export const SPACE_STATION_COUNT = 120;
export const FLYING_SAUCER_COUNT = 4;
/** The field is a cube this wide that wraps around the camera. */
export const FIELD_SIZE = 45000;
export const HALF_FIELD = FIELD_SIZE / 2;
export const ASTEROID_SCALE_MIN = 50;
export const ASTEROID_SCALE_MAX = 200;
export const ASTEROID_ROT_SPEED_MIN = 1.5;
export const ASTEROID_ROT_SPEED_MAX = 6.0;
export const SHAPE_COUNT = 5;

// Space stations and flying saucers (src/asteroid_field.py)
export const STATION_SCALE_MIN = ASTEROID_SCALE_MAX * 0.01;
export const STATION_SCALE_MAX = ASTEROID_SCALE_MAX * 0.03;
export const SAUCER_SCALE_MIN = ASTEROID_SCALE_MIN * 0.03;
export const SAUCER_SCALE_MAX = ASTEROID_SCALE_MAX * 0.015;
export const SAUCER_SPEED_XZ = 2666;
export const SAUCER_SPEED_Y = 666;
/** A saucer zaps a rock it would reach within this many seconds... */
export const SAUCER_ZAP_LOOKAHEAD = 4;
/** ...that lies inside this cone around its flight direction (cos 30 degrees). */
export const SAUCER_ZAP_COS = 0.866;
export const SAUCER_ZAP_COOLDOWN = 1;

// Lasers and effects (src/asteroid_field.py, src/renderer.py)
/** A shot rock is gone for this long, then comes back at the far edge of the field. */
export const DEAD_TIME = 2;
export const LASER_TIME = 0.15;
export const SPARK_TIME = 0.2;
export const SPARK_COUNT = 250;
export const SPARK_SPEED_MIN = 10000;
export const SPARK_SPEED_MAX = 30000;
/** The gun sits this far ahead of and below the camera. */
export const GUN_AHEAD = 200;
export const GUN_BELOW = 100;
/** A miss is drawn this long. */
export const MISS_LENGTH = 15000;
/** The original's laser could hit rocks far past the drawing distance; the port keeps to what you can see. */
export const LASER_RANGE = CAMERA_FAR;
/** Shortest time between two shots (stops an auto-repeating key from firing a stream). */
export const FIRE_COOLDOWN = 0.12;

// Lighting (src/config.py)
export const LIGHT_DIR: readonly [number, number, number] = [0.7, 0.4, 0.2];
export const AMBIENT_STRENGTH = 0.01;
export const DIFFUSE_STRENGTH = 3.0;
export const ROCK_COLOR: readonly [number, number, number] = [0.19, 0.18, 0.18];
export const BACKGROUND = 0.02;

// Port additions (see PORT_NOTES.md)
/** The camera keeps at least this far from the surface of a rock or a station. */
export const BUMP_MARGIN = 40;
/** Sound distance: things farther than this make no sound. */
export const HEARING_RANGE = 9000;
