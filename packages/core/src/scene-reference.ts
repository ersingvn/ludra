/** `ludra components world`: what a scene file holds besides its entities. Keep in step with SceneDef and WorldSettings in types.ts. */
export const WORLD_REFERENCE = `A scene file (scenes/<name>.scene.json) is { "name", "world", ...scene-level keys, "entities": [...] }.

"world": the rules of the whole scene (all optional)
  width, height     world size in px (960 x 540). Wider or taller than the window: the camera scrolls
  gravity           downward px/s² (1800). 0 for top-down, space, cards, puzzles. 3D: m/s² (9.81)
  background        the colour behind everything, e.g. "#1d2b53"
  seed              seeds world.random() (1): a different seed, a different deterministic run
  lives             lives before game over; leave out for unlimited retries
  physics           "arcade" (boxes: tight, predictable platforming) or "rapier" (real physics:
                    rotation, circles, capsules, friction, mass, stacking, joints)
  dimensions        2 (default) or 3: a 3D world, in metres with +y up, always on Rapier
  fallLimit         3D: a player falling below this height dies (-50)
  respawnGrace      seconds after a respawn when enemies, hunters and hits spare the player, which
                    blinks (1; 0 turns it off). Spikes and lava still kill
  save              false: the browser never saves progress here and offers no Continue

Scene-level keys (each has its own topic):
  effects           sound, particles and shake on events: "ludra components effects"
  sounds, music     the game's own sounds and music: "ludra components sounds"
  fonts             { "Orbitron": "google", "Pixel": "assets/pixel.woff2" } for draw hooks' ctx.g.font
  postfx            { "shader": "shaders/crt.frag", "uniforms": { ... } }: a GLSL shader over every frame
  environment       3D: the sky, fog and how light turns into pixels
  grid, turns       a grid for gridMove things, and turn by turn play: "ludra components grid"
  waves             enemies sent in waves: "ludra components waves"
  prefabs           entity templates by name (prefabs/*.prefab.json are added by themselves)
  entities          the things in the scene: "ludra components" lists every component

ludra.json (the project): "name", "entry" (the first scene, e.g. "scenes/main.scene.json"),
  "window": { "width", "height", "pixelated" } (the canvas; pixelated scales by whole multiples),
  "testScenes": scenes only tests play (drills, fixtures): review doesn't hold them to being levels.
`;
