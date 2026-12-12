// Minimal ambient declarations for utif (Photopea's TIFF decoder/encoder,
// plain CJS, no bundled types). Only the surface the image pipeline uses.

declare module "utif" {
  export interface UtifIfd {
    width: number;
    height: number;
    // Tagged values keyed "t<number>": t256 ImageWidth, t257 ImageLength,
    // t258 BitsPerSample, ...
    [tag: string]: unknown;
  }

  const UTIF: {
    decode(buffer: ArrayBuffer): UtifIfd[];
    decodeImage(buffer: ArrayBuffer, ifd: UtifIfd): void;
    toRGBA8(ifd: UtifIfd): Uint8Array;
    encodeImage(
      rgba: ArrayBuffer | Uint8Array,
      width: number,
      height: number,
      metadata?: unknown,
    ): ArrayBuffer;
  };

  export default UTIF;
}
