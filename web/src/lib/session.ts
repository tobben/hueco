import { api } from '../api';
import { getAuth, setMe } from './auth';
import { clearEmailBlock } from './gate';

/**
 * Hämtar kontoprofilen (`GET /me`) och sparar den, så att `activeCourseId` finns för innehållsanrop.
 * Misslyckas det (offline) behålls den sparade profilen. Returnerar true om en ny profil hämtades.
 */
export async function loadMe(): Promise<boolean> {
  if (!getAuth().user) return false;
  try {
    const me = await api.me();
    setMe(me);
    if (me.emailVerified) clearEmailBlock();   // adressen är bekräftad: lyft spärren
    return true;
  } catch {
    return false;
  }
}
