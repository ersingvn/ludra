// Winter night: bloom on bright things (lamps, the keeper, the aurora), a cold grade in the
// shadows with warm highlights kept warm, a vignette and a breath of film grain.
// The engine declares u_image, u_resolution, u_time and v_uv, plus every uniform listed under
// "postfx.uniforms" in the scene.

vec3 sampleAt(vec2 uv) {
  return texture2D(u_image, uv).rgb;
}

float grainAt(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 pixel = 1.0 / u_resolution;
  vec3 color = sampleAt(v_uv);

  // Bloom: a Gaussian-weighted average of the bright parts around this pixel.
  vec3 glow = vec3(0.0);
  float total = 0.0;
  for (int i = -5; i <= 5; i++) {
    for (int j = -5; j <= 5; j++) {
      float weight = exp(-float(i * i + j * j) / 12.0);
      glow += max(sampleAt(v_uv + vec2(float(i), float(j)) * pixel * 2.0) - 0.55, 0.0) * weight;
      total += weight;
    }
  }
  color += glow / total * bloom;

  // Cold shadows, warm lights.
  float light = dot(color, vec3(0.299, 0.587, 0.114));
  vec3 cold = color * vec3(0.9, 1.0, 1.12);
  float warm = smoothstep(0.35, 0.8, light);
  color = mix(cold, color, mix(1.0 - chill, 1.0, warm));

  vec2 centered = v_uv - 0.5;
  color *= 1.0 - vignette * dot(centered, centered) * 1.6;
  color += (grainAt(gl_FragCoord.xy + fract(u_time) * 100.0) - 0.5) * grain * 0.06;

  gl_FragColor = vec4(color, 1.0);
}
