// Bakes one picture into a plate, off the page's thread: decode and scale at the size it has on the
// page, print the plate, encode as PNG (the plate needs its alpha). One picture at a time. The
// original's Blob is made here too, so the page's thread never copies a picture's bytes.
import { cutOut, printCutOut, printPlate } from './plate';

export interface PlateRequest {
  id: number;
  bytes: ArrayBuffer;
  type: string;
  width: number;
  height: number;
  /** The sender set it on a dark ground: a cut-out picture gets the plate of printCutOut. */
  cut: 'paper' | 'ink' | null;
}
export type PlateReply = { id: number; ok: true; plate: Blob; original: Blob; ms: number } | { id: number; ok: false };

self.onmessage = async (e: MessageEvent<PlateRequest>) => {
  const { id, bytes, type, width, height, cut } = e.data;
  const started = performance.now();
  try {
    // an animated picture gives its first frame: nothing moves on the parchment
    const original = new Blob([bytes], { type });
    const bitmap = await createImageBitmap(original, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' });
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('no 2d context');
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const image = context.getImageData(0, 0, width, height);
    if (cut && cutOut(image.data, width, height)) printCutOut(image.data, width, height, cut === 'paper');
    else printPlate(image.data, width, height);
    context.putImageData(image, 0, 0);
    const plate = await canvas.convertToBlob({ type: 'image/png' });
    self.postMessage({ id, ok: true, plate, original, ms: Math.round(performance.now() - started) } satisfies PlateReply);
  } catch {
    self.postMessage({ id, ok: false } satisfies PlateReply);
  }
};
