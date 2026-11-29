import { api } from '../api';
import { getAuth, setMe } from './auth';

/**
 * Hämtar kontoprofilen (`GET /me`) och sparar den, så att `activeCourseId` finns för innehållsanrop.
 * Misslyckas det (offline) behålls den sparade profilen. Returnerar true om en ny profil hämtades.
 */
export async function loadMe(): Promise<boolean> {
  if (!getAuth().user) return false;
  try {
    setMe(await api.me());
    return true;
  } catch {
    return false;
  }
}
