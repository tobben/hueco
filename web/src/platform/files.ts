import { isStandalone, platformName } from './env';
import { isTouchMac, userAgent } from './install';

/**
 * Spara en fil åt användaren (till exempel Anki-export och dataexport). På native byts det mot Filesystem/Share.
 *
 * Webben på iOS: en blob-nedladdning via `<a download>` fungerar dåligt, särskilt i hemskärmsläge (sidan navigerar bort eller
 * inget händer). Där används Web Share API med filer (iOS 15+), som öppnar delningsrutan med "Spara i Filer". Annars
 * (dator, Android, äldre iOS) används vanlig nedladdning.
 */
export type SaveResult = 'shared' | 'downloaded' | 'cancelled';

export interface Files {
  /** Sparar eller delar filen. Anropa direkt från ett tryck: Safari kräver en gest för delningsrutan. */
  save(filename: string, blob: Blob): Promise<SaveResult>;
}

export interface FilesDeps {
  isIos: () => boolean;
  isStandalone: () => boolean;
  nav: () => { share?: (d: unknown) => Promise<void>; canShare?: (d: unknown) => boolean } | undefined;
  makeFile: (blob: Blob, filename: string) => unknown;
  download: (filename: string, blob: Blob) => void;
}

export function mimeFor(filename: string, blob: Blob): string {
  if (blob.type) return blob.type;
  if (/\.json$/i.test(filename)) return 'application/json';
  if (/\.(txt|tsv|csv)$/i.test(filename)) return 'text/plain';
  return 'application/octet-stream';
}

export function createFiles(deps: FilesDeps): Files {
  return {
    async save(filename, blob) {
      const nav = deps.nav();
      // Delningsrutan där den fungerar bättre än nedladdning: iOS (särskilt installerad), eller native-skal.
      const preferShare = deps.isIos() || platformName() !== 'web';
      if (preferShare && nav?.share && nav.canShare) {
        try {
          const file = deps.makeFile(blob.type ? blob : new Blob([blob], { type: mimeFor(filename, blob) }), filename);
          if (nav.canShare({ files: [file] })) {
            await nav.share({ files: [file], title: filename });
            return 'shared';
          }
        } catch (e) {
          if ((e as { name?: string }).name === 'AbortError') return 'cancelled'; // användaren stängde rutan
          /* NotAllowedError (gesten hann gå ut) eller annat fel: prova nedladdning */
        }
      }
      deps.download(filename, blob);
      return 'downloaded';
    }
  };
}

function anchorDownload(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // iOS läser filen asynkront: ge den tid
}

export const files: Files = createFiles({
  isIos: () => /iPhone|iPad|iPod/.test(userAgent()) || isTouchMac(),
  isStandalone,
  nav: () => (typeof navigator === 'undefined' ? undefined : (navigator as unknown as ReturnType<FilesDeps['nav']>)),
  makeFile: (blob, filename) => new File([blob], filename, { type: blob.type }),
  download: (filename, blob) => {
    // Hemskärms-PWA på iOS utan delning: öppna filen i en ny vy i stället för en nedladdning som aldrig sker.
    if ((/iPhone|iPad|iPod/.test(userAgent()) || isTouchMac()) && isStandalone()) {
      const url = URL.createObjectURL(blob);
      if (window.open(url, '_blank')) { setTimeout(() => URL.revokeObjectURL(url), 60_000); return; }
      URL.revokeObjectURL(url);
    }
    anchorDownload(filename, blob);
  }
});
