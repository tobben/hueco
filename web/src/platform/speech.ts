/** Taligenkänning. Stub: Web Speech API är opålitligt på iOS Safari (se E13-11), så tala-läget väntar på en riktig lösning. */
export interface Speech {
  supported(): boolean;
}

export const speech: Speech = {
  supported: () => false
};
