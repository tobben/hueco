import { api } from '../api';
import { setActiveCollection } from './activeCollection';
import { clearSeen } from './achievementsSeen';
import { getAuth, signOut } from './auth';
import { clearSavedWords } from './savedWords';
import { flushQueue, purgeUser, queueSize } from './queue';

/**
 * Utloggning som lämnar så lite som möjligt kvar på enheten (L3).
 *
 * Tokens ligger i localStorage, och därutöver sparar appen rundor (kort, svar, anteckningar) i IndexedDB-cachen, en sparad
 * halvfärdig runda (`hueco.round.*`) och vald samling per kurs. Allt det rensas här, så att nästa person på en delad enhet inte
 * ser något av den förra. Det gäller också vilka prestationer som visats (`achievementsSeen`).
 *
 * Undantag, medvetet: **osynkade svar i offline-kön behålls**. De är användarens egna svar som annars skulle gå förlorade. Vi försöker
 * därför skicka dem först (om nätet finns). Går det inte ligger de kvar, märkta med användarens id, och skickas bara när just det
 * kontot loggar in igen. Användaren får veta hur många som väntar. Inställningar för utseende och API-adress är enhetens, inte kontots,
 * och rensas inte.
 */
export interface LeaveResult {
  /** Osynkade svar som ligger kvar på enheten åt användaren. */
  kept: number;
}

export async function leaveAccount(everywhere: boolean): Promise<LeaveResult> {
  const auth = getAuth();
  const userId = auth.user?.id;

  // 1. Skicka köade svar medan vi ännu har en giltig inloggning. Misslyckas det (offline, obekräftad e-post) blir de kvar.
  if (userId && (await queueSize(userId)) > 0) {
    try {
      await flushQueue();
    } catch {
      /* kvarvarande svar räknas nedan */
    }
  }

  // 2. Logga ut på servern. "Överallt" kräver nätet och kastar annars (då ändras inget lokalt); vanlig utloggning klarar offline.
  if (everywhere) await api.logoutAll();
  else await api.logout(auth.refreshToken);

  // 3. Rensa det lokala, men behåll kön om något återstår.
  const kept = userId ? await queueSize(userId) : 0;
  if (userId) {
    const courseIds = [0, ...(auth.me?.courses.map((c) => c.id) ?? [])];
    await purgeUser(userId, { keepQueue: true });
    for (const courseId of courseIds) setActiveCollection(null, { userId, courseId });
    clearSeen(userId, courseIds);   // sedda prestationer är kontots, inte enhetens (E6)
  }
  clearSavedWords();
  signOut();
  return { kept };
}

/** Meddelandet som visas på inloggningssidan när svar blev kvar. */
export function keptNotice(kept: number): string | undefined {
  if (kept <= 0) return undefined;
  return kept === 1
    ? 'Du är utloggad. 1 svar har inte hunnit synkas och ligger kvar på den här enheten. Det skickas när du loggar in igen med samma konto.'
    : `Du är utloggad. ${kept} svar har inte hunnit synkas och ligger kvar på den här enheten. De skickas när du loggar in igen med samma konto.`;
}
