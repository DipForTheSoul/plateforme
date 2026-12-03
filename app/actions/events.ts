"use server";

import { revalidatePath, updateTag } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getCurrentPractitioner, getCurrentProfile } from '@/lib/auth';
import { parseEventForm, occurrenceSchedule } from '@/lib/event-input';
import { sendEmail } from '@/lib/email';
import { submissionReceivedEmail } from '@/lib/email-templates';
import {actionLocale,actionMessage} from '@/lib/action-messages';
import {hasPublicationVenue, publicationVenueMessage} from '@/lib/venue-publication';

export interface ActionState { error?: string; fieldErrors?: Record<string, string>; success?: string; redirectTo?: string; updatedAt?: string; occurrences?: {id:string;start_date:string}[]; }

const labels: Record<string, string> = { title: 'Titre', description: 'Description (20 à 8 000 caractères)', category_ids: 'Univers : sélectionnez au moins un univers', venue_id: 'Lieu', start_date: 'Date et heure de début', end_date: 'Date et heure de fin (après le début)', duration_minutes: 'Durée en heures et minutes', price: 'Prix', languages: 'Langues : sélectionnez au moins une langue', recurrence_count: 'Nombre de dates : de 2 à 26', occurrence_dates: 'Dates supplémentaires : distinctes et après la première date', video_url: 'Lien vidéo', external_url: 'Lien d’inscription / document externe : adresse http(s) valide, maximum 2 048 caractères', images: 'Photos : maximum 6' };

async function save(eventId: string | null, formData: FormData, admin: boolean): Promise<ActionState> {
  const locale=actionLocale(formData);
  const profile = await getCurrentProfile();
  if (!profile || (admin && profile.role !== 'admin')) return { error: actionMessage(locale,'auth') };
  const practitioner = admin ? null : await getCurrentPractitioner();
  if (!admin && (!practitioner || practitioner.status !== 'approved')) return { error: actionMessage(locale,'profileApproval') };
  const parsed = parseEventForm(formData);
  if (!parsed.success) {
    const fieldErrors = Object.fromEntries(parsed.error.issues.map(i => [String(i.path[0]), labels[String(i.path[0])] ?? i.message]));
    return { error: actionMessage(locale,'fields'), fieldErrors };
  }
  const owner = admin ? String(formData.get('owner_practitioner_id') ?? '') : practitioner!.id;
  if (admin && !eventId && !/^[\da-f-]{36}$/i.test(owner)) return { error: actionMessage(locale,'owner'), fieldErrors: { owner_practitioner_id: actionMessage(locale,'owner') } };
  let occurrences;
  try { occurrences = occurrenceSchedule(parsed.data); }
  catch { return { error: actionMessage(locale,'dst') }; }
  const supabase = await createClient();
  // Check the stored venue too: an arbitrary UUID or an incomplete address
  // must not bypass the required field in the browser.
  const venueResult = parsed.data.venue_id
    ? await supabase.from('venues').select('name,address,country,contact').eq('id', parsed.data.venue_id).maybeSingle()
    : null;
  if (!venueResult || venueResult.error || !hasPublicationVenue(venueResult.data)) {
    const message = publicationVenueMessage(locale);
    return {error: message, fieldErrors: {venue_id: message}};
  }
  const { data, error } = await supabase.rpc('save_event_transaction', {
    p_event_id: eventId,
    p_practitioner_id: owner || null,
    p_input: { ...parsed.data, occurrences },
    p_submission_id: String(formData.get('submission_id') ?? '') || null,
    p_expected_updated_at: String(formData.get('updated_at') ?? '') || null,
  });
  if (error || !data) {
    const known = error?.message ?? '';
    return { error: known.includes('épuisé') ? actionMessage(locale,'credits') : known.includes('modifiée') ? actionMessage(locale,'conflict') : actionMessage(locale,'save') };
  }
  if (!eventId && !admin && !data.replayed && practitioner?.contact.email) {
    // A notification failure cannot turn a committed save into an apparent failure.
    try { await sendEmail({ to: practitioner.contact.email, ...submissionReceivedEmail(practitioner.name, parsed.data.title, profile.preferred_lang) }); }
    catch { console.error('[events] Notification de dépôt non envoyée'); }
  }
  updateTag('public-events');
  revalidatePath('/', 'layout');
  return { success: actionMessage(locale,eventId?'updated':'created'), updatedAt: data.updated_at, occurrences: data.occurrences,
    ...(!eventId || !admin ? { redirectTo: admin ? '/admin/soumissions?cree=1' : '/espace-praticien/evenements?' + (eventId ? 'modifie' : 'depose') + '=1' } : {}) };
}

export async function createEvent(_prev: ActionState, data: FormData) { return save(null, data, false); }
export async function updateEvent(id: string, _prev: ActionState, data: FormData) { return save(id, data, false); }
export async function adminCreateEvent(_prev: ActionState, data: FormData) { return save(null, data, true); }
export async function adminUpdateEvent(id: string, _prev: ActionState, data: FormData) { return save(id, data, true); }

export async function removeOccurrence(id: string, parentId: string, localeValue: string = "en"): Promise<ActionState> {
  const locale=localeValue==="fr"||localeValue==="de"?localeValue:"en";
  const msg=locale==="fr"?{auth:"Connexion requise.",remove:"Suppression non confirmée. Rechargez la page pour vérifier les dates avant de réessayer.",ok:"Date supprimée."}:locale==="de"?{auth:"Anmeldung erforderlich.",remove:"Löschen nicht bestätigt. Laden Sie die Seite neu und versuchen Sie es erneut.",ok:"Termin gelöscht."}:{auth:"Sign-in required.",remove:"Deletion was not confirmed. Reload the page to check the dates before trying again.",ok:"Date removed."};
  const profile = await getCurrentProfile();
  if (!profile) return { error: msg.auth };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('remove_event_occurrence', { p_occurrence_id: id, p_parent_id: parentId });
  if (error) return { error: msg.remove };
  revalidatePath('/', 'layout');
  const base = profile.role === 'admin' ? '/admin/soumissions' : '/espace-praticien/evenements';
  return { success: msg.ok, updatedAt: data?.updated_at,
    ...(id === parentId ? {redirectTo: data?.parent_id ? `${base}/${data.parent_id}` : base} : {}) };
}

export async function deleteAdminOccurrence(formData: FormData): Promise<void> {
  await removeOccurrence(String(formData.get('occurrence_id') ?? ''), String(formData.get('parent_event_id') ?? ''));
}

export async function deleteEvent(formData: FormData): Promise<void> {
  const practitioner = await getCurrentPractitioner();
  const id = String(formData.get('event_id') ?? '');
  if (!practitioner || !id) return;
  const supabase = await createClient();
  const { error } = await supabase.from('events').delete().eq('id', id).eq('practitioner_id', practitioner.id);
  if (error) throw new Error('Suppression impossible. Réessayez.');
  revalidatePath('/', 'layout');
}
