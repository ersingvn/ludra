// Aurora night: soft Gaussian bloom on everything that glows, a cool-shadow / warm-highlight
// grade, a gentle vignette and a whisper of film grain.
// The engine declares u_image, u_resolution, u_time and v_uv, plus every
// uniform listed under "postfx.uniforms" in the scene.

vec3 sampleAt(vec2 uv) {
  return texture2D(u_image, uv).rgb;
}

float noise(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 uv = v_uv;
  vec2 pixel = 1.0 / u_resolution;
  vec3 color = sampleAt(uv);

  // Bloom: Gaussian-weighted, so far taps count less and text leaves no dotted grid.
  vec3 glow = vec3(0.0);
  float total = 0.0;
  for (int i = -5; i <= 5; i++) {
    for (int j = -5; j <= 5; j++) {
      float weight = exp(-float(i * i + j * j) / 10.0);
      glow += max(sampleAt(uv + vec2(float(i), float(j)) * pixel * 2.0) - 0.45, 0.0) * weight;
      total += weight;
    }
  }
  color += glow / total * bloom;

  // Grade: shadows lean toward the night's blue, highlights toward the ship's gold.
  float light = dot(color, vec3(0.299, 0.587, 0.114));
  color = mix(color * vec3(0.92, 0.98, 1.08), color * vec3(1.06, 1.0, 0.92), smoothstep(0.2, 0.8, light) * grade);

  vec2 centered = v_uv - 0.5;
  color *= 1.0 - vignette * dot(centered, centered) * 1.6;
  color += (noise(gl_FragCoord.xy + fract(u_time) * 100.0) - 0.5) * grain;

  gl_FragColor = vec4(color, 1.0);
}
