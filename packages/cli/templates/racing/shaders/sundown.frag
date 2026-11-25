// Golden hour: a soft bloom on the bright parts, shadows leaning violet and highlights
// leaning amber, a vignette and a little film grain.
// The engine declares u_image, u_resolution, u_time and v_uv, plus every
// uniform listed under "postfx.uniforms" in the scene.

float grainAt(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233)) + u_time * 3.1) * 43758.5453);
}

void main() {
  vec2 pixel = 1.0 / u_resolution;
  vec3 color = texture2D(u_image, v_uv).rgb;

  // Gaussian-weighted taps: far taps count less, so thin bright text doesn't leave a dotted grid.
  vec3 glow = vec3(0.0);
  float total = 0.0;
  for (int i = -4; i <= 4; i++) {
    for (int j = -4; j <= 4; j++) {
      float weight = exp(-float(i * i + j * j) / 8.0);
      glow += max(texture2D(u_image, v_uv + vec2(float(i), float(j)) * pixel * 2.0).rgb - 0.6, 0.0) * weight;
      total += weight;
    }
  }
  color += glow / total * bloom;

  float luma = dot(color, vec3(0.299, 0.587, 0.114));
  vec3 shadows = color * vec3(0.94, 0.9, 1.08);
  vec3 lights = color * vec3(1.1, 1.0, 0.84);
  color = mix(color, mix(shadows, lights, smoothstep(0.15, 0.75, luma)), warmth);

  vec2 centered = v_uv - 0.5;
  color *= 1.0 - vignette * dot(centered, centered) * 1.4;
  color += (grainAt(gl_FragCoord.xy) - 0.5) * grain;

  gl_FragColor = vec4(color, 1.0);
}
