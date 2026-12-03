import type { FieldSpec } from "./components.ts";
import type { SceneDef } from "./types.ts";

/** Sounds synthesized at runtime, so a game needs no audio files to have sound. */
export const SOUND_PRESETS = ["jump", "coin", "hit", "explosion", "powerup", "blip", "thud"] as const;
export type SoundPreset = (typeof SOUND_PRESETS)[number];

export const AUDIO_EXTENSIONS = [".wav", ".mp3", ".ogg"] as const;
export const IMAGE_EXTENSIONS = [".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp"] as const;
export const FONT_EXTENSIONS = [".woff2", ".woff", ".ttf", ".otf"] as const;
export const MODEL_EXTENSIONS = [".glb", ".gltf"] as const;

export const EFFECT_FIELDS: Record<string, FieldSpec> = {
  sound: {
    type: "string",
    default: "",
    description: `One of the scene's own "sounds" (see "ludra components sounds"), a preset (${SOUND_PRESETS.join(", ")}) or an audio file path relative to the project (${AUDIO_EXTENSIONS.join(", ")}).`,
  },
  shake: { type: "number", min: 0, default: 0, description: "Screen shake strength in pixels." },
};

export const EFFECTS_DESCRIPTION =
  'Scene-level "effects" map a game event (jump, land, collect, die, stomp, win, bounce, checkpoint, gameover, goto, or a custom one) to feedback: a particle burst at the event position, a sound and a screen shake. They never affect gameplay.';

export function isSoundPreset(sound: string): sound is SoundPreset {
  return (SOUND_PRESETS as readonly string[]).includes(sound);
}

export interface AssetReference {
  /** Path relative to the project, as written in the scene. */
  path: string;
  /** JSON path of the field that references it. */
  at: string;
  kind: "image" | "audio" | "script" | "font" | "shader" | "scene" | "model";
}

/** Every file a scene points at, so tools can check that they exist. */
export function collectAssetPaths(scene: SceneDef): AssetReference[] {
  const refs: AssetReference[] = [];
  const fromComponents = (c: Record<string, Record<string, unknown> | undefined>, at: string, add: (ref: AssetReference) => void) => {
    const image = c.sprite?.image;
    if (typeof image === "string" && image !== "") add({ path: image, at: `${at}.sprite.image`, kind: "image" });
    const variants = c.sprite?.variants;
    if (Array.isArray(variants)) {
      variants.forEach((path, v) => {
        if (typeof path === "string" && path !== "") add({ path, at: `${at}.sprite.variants[${v}]`, kind: "image" });
      });
    }
    const texture = c.mesh?.texture;
    if (typeof texture === "string" && texture !== "") add({ path: texture, at: `${at}.mesh.texture`, kind: "image" });
    const model = c.mesh?.model;
    if (typeof model === "string" && model !== "") add({ path: model, at: `${at}.mesh.model`, kind: "model" });
    const collider = c.body?.model;
    if (typeof collider === "string" && collider !== "") add({ path: collider, at: `${at}.body.model`, kind: "model" });
    const next = c.goal?.next;
    if (typeof next === "string" && next !== "") add({ path: next, at: `${at}.goal.next`, kind: "scene" });
    const src = c.script?.src;
    if (typeof src === "string" && src !== "") add({ path: src, at: `${at}.script.src`, kind: "script" });
    // Images named in script params are preloaded for draw hooks (ctx.image).
    const params = c.script?.params;
    if (params && typeof params === "object") {
      for (const [key, value] of Object.entries(params)) {
        if (typeof value === "string" && IMAGE_EXTENSIONS.some((ext) => value.toLowerCase().endsWith(ext))) {
          add({ path: value, at: `${at}.script.params.${key}`, kind: "image" });
        }
      }
    }
  };
  scene.entities.forEach((entity, i) => fromComponents(entity.components, `entities[${i}].components`, (ref) => refs.push(ref)));
  // Prefabs too: what only world.spawn, waves or drops make must be loaded (and exist) as well. Once per file.
  const seen = new Set(refs.map((ref) => `${ref.kind}:${ref.path}`));
  for (const [name, prefab] of Object.entries(scene.prefabs ?? {})) {
    const components = (prefab as { components?: Record<string, Record<string, unknown>> } | undefined)?.components;
    if (!components || typeof components !== "object") continue;
    fromComponents(components, `prefabs.${name}.components`, (ref) => {
      const key = `${ref.kind}:${ref.path}`;
      if (seen.has(key)) return;
      seen.add(key);
      refs.push(ref);
    });
  }
  for (const [event, effect] of Object.entries(scene.effects ?? {})) {
    const sound = effect?.sound;
    if (typeof sound === "string" && sound !== "" && !isSoundPreset(sound) && !Object.hasOwn(scene.sounds ?? {}, sound)) refs.push({ path: sound, at: `effects.${event}.sound`, kind: "audio" });
  }
  for (const [name, def] of Object.entries(scene.sounds ?? {})) {
    if (typeof def === "string") refs.push({ path: def, at: `sounds.${name}`, kind: "audio" });
  }
  const music = scene.music;
  if (typeof music === "string") refs.push({ path: music, at: "music", kind: "audio" });
  else if (typeof music?.src === "string") refs.push({ path: music.src, at: "music.src", kind: "audio" });
  for (const [family, src] of Object.entries(scene.fonts ?? {})) {
    if (typeof src === "string" && src !== "google") refs.push({ path: src, at: `fonts.${family}`, kind: "font" });
  }
  if (typeof scene.postfx?.shader === "string" && scene.postfx.shader !== "") refs.push({ path: scene.postfx.shader, at: "postfx.shader", kind: "shader" });
  return refs;
}
