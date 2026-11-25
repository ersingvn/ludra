// Candlelight: a soft Gaussian bloom on bright things (gold, flame), a warm grade,
// a candle's flicker, a deep vignette and a little film grain.
// The engine declares u_image, u_resolution, u_time and v_uv, plus every
// uniform listed under "postfx.uniforms" in the scene (bloom, warmth, vignette, grain).

vec3 sampleAt(vec2 uv) {
  return texture2D(u_image, uv).rgb;
}

float noise(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 uv = v_uv;
  vec3 color = sampleAt(uv);

  // Bloom: Gaussian weights, so text keeps clean edges.
  vec2 pixel = 1.0 / u_resolution;
  vec3 glow = vec3(0.0);
  float total = 0.0;
  for (int i = -4; i <= 4; i++) {
    for (int j = -4; j <= 4; j++) {
      float weight = exp(-float(i * i + j * j) / 8.0);
      glow += max(sampleAt(uv + vec2(float(i), float(j)) * pixel * 2.5) - 0.55, 0.0) * weight;
      total += weight;
    }
  }
  color += glow / total * bloom * vec3(1.0, 0.85, 0.6);

  // Warm grade: lift reds in the lights, keep the shadows plum.
  float luma = dot(color, vec3(0.299, 0.587, 0.114));
  color = mix(color, color * vec3(1.08, 1.0, 0.88), warmth * smoothstep(0.2, 0.9, luma));

  // The candle breathes.
  float flicker = 0.97 + 0.02 * sin(u_time * 7.3) + 0.01 * sin(u_time * 17.1);
  vec2 c = v_uv - vec2(0.5, 0.45);
  color *= flicker * (1.0 - vignette * dot(c, c) * 1.6);

  color += (noise(gl_FragCoord.xy + fract(u_time) * 100.0) - 0.5) * grain;
  gl_FragColor = vec4(color, 1.0);
}
