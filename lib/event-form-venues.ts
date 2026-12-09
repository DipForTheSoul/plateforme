import {createClient} from '@/lib/supabase/server';
import {readPages} from '@/lib/read-pages';
import type {Venue} from '@/types/database';

/** Form choices use the signed-in user's RLS, never the public directory cache.
 * Pending/private destinations remain selectable by their owner and admins. */
export async function getEventFormVenues(): Promise<Venue[]> {
  const client = await createClient();
  const query = client.from('venues').select('*').order('name').order('id');
  return await readPages((from, to) => query.range(from, to)) as Venue[];
}
