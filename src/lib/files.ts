// Browser file interaction shared by all tool pages: open the native
// picker (Chromium gets the File System Access dialog, everything else
// falls back to <input type=file>) and save blobs (Chromium save dialog,
// fallback to a plain download).

import { fileOpen, fileSave } from "browser-fs-access";

export interface PickOptions {
  /** Acceptable MIME types, e.g. ["image/png", "image/jpeg"]. */
  mimeTypes?: string[];
  /** Acceptable extensions (with dot), e.g. [".png", ".jpg"]. */
  extensions?: string[];
  /** Human-readable picker description (shown in the Chromium dialog). */
  description?: string;
  multiple?: boolean;
}

/** Open the browser file picker; resolves to the picked files (empty when
 * the user cancels). The returned File objects are self-contained: the web
 * pipeline reads bytes from them directly. */
export async function pickFiles(opts: PickOptions): Promise<File[]> {
  const picked = await fileOpen({
    mimeTypes: opts.mimeTypes,
    extensions: opts.extensions,
    description: opts.description,
    multiple: opts.multiple ?? false,
  });
  return Array.isArray(picked) ? picked : [picked];
}

/** Save a blob to disk. Chromium shows a real save dialog (any folder);
 * other browsers download into the download folder with the given name.
 * Resolves to the file name actually used (the save dialog lets the user
 * rename it), or null when the user cancelled. */
export async function saveBlob(blob: Blob, defaultName: string): Promise<string | null> {
  try {
    const handle = await fileSave(blob, { fileName: defaultName });
    // The returned handle (Chromium only) knows the name the user typed.
    return handle?.name ?? defaultName;
  } catch (err) {
    // The save dialog reports cancellation as an AbortError; anything else
    // is a real failure the page should surface.
    if (err instanceof DOMException && err.name === "AbortError") return null;
    throw err;
  }
}

/** Trigger a plain browser download under the given name: the file lands
 * in the download folder with no dialog. Unlike the File System Access
 * save dialog this needs no user activation, so it works from background
 * jobs (auto-save after a long download). */
export function downloadBlob(blob: Blob, name: string): void {
  const link = document.createElement("a");
  link.download = name;
  link.href = URL.createObjectURL(blob);
  link.click();
  // Give the download a head start before freeing the blob URL (same
  // grace period browser-fs-access uses for its legacy path).
  setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
}
