// Pure pixel helpers shared by the pipeline and the encoders. No browser
// APIs here, so everything is unit-testable in the node test environment.

// True when any pixel's alpha is below full opacity — the 8-bit straight
// RGBA equivalent of Go imgfmt.AlphaPresent.
export function hasAlphaRGBA(rgba: Uint8Array): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i]! < 255) return true;
  }
  return false;
}

// r' = round((r*a + 255*(255-a)) / 255) — straight-alpha compositing over
// an opaque white background.
function overWhite(channel: number, alpha: number): number {
  return Math.round((channel * alpha + 255 * (255 - alpha)) / 255);
}

// Composite straight RGBA over opaque white (Go imgfmt.FlattenWhite) for
// opaque targets like JPEG; the returned buffer is fully opaque. Exported
// files must not depend on the window theme, hence white.
export function flattenWhiteRgba(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba);
  for (let i = 0; i + 3 < out.length; i += 4) {
    const a = out[i + 3]!;
    if (a === 255) continue;
    if (a === 0) {
      out[i] = 255;
      out[i + 1] = 255;
      out[i + 2] = 255;
    } else {
      out[i] = overWhite(out[i]!, a);
      out[i + 1] = overWhite(out[i + 1]!, a);
      out[i + 2] = overWhite(out[i + 2]!, a);
    }
    out[i + 3] = 255;
  }
  return out;
}
