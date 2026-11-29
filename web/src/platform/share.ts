export interface ShareData {
  title?: string;
  text?: string;
  url?: string;
}

export type ShareResult = 'shared' | 'copied' | 'unsupported' | 'cancelled';

export interface Share {
  share(data: ShareData): Promise<ShareResult>;
}

/** Delning via systemets delningsruta, med urklipp som reserv. */
export const share: Share = {
  async share(data) {
    const nav = globalThis.navigator as Navigator | undefined;
    if (nav && typeof nav.share === 'function') {
      try {
        await nav.share(data);
        return 'shared';
      } catch (e) {
        if ((e as { name?: string }).name === 'AbortError') return 'cancelled';
        /* prova urklipp */
      }
    }
    const text = [data.text, data.url].filter(Boolean).join(' ');
    if (text && nav?.clipboard?.writeText) {
      try {
        await nav.clipboard.writeText(text);
        return 'copied';
      } catch {
        /* ingen åtkomst */
      }
    }
    return 'unsupported';
  }
};
