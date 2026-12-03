import type { Venue } from '@/types/database';

/** Undefined only covers legacy snapshots while the additive migration rolls out. */
export function isVenuePublished(venue: Pick<Venue, 'review_status' | 'is_public'>) {
  return venue.review_status !== 'pending' && venue.is_public !== false;
}

export function hasPublicationVenue(venue: {name?: string | null; address?: string | null} | null | undefined): boolean {
  return Boolean(venue?.name?.trim() && venue?.address?.trim());
}

export function publicationVenueMessage(locale: string): string {
  return locale === 'de'
    ? 'Wählen Sie vor der Veröffentlichung einen Ort mit vollständiger Adresse. Ein Ort muss für jeden Termin angegeben sein.'
    : locale === 'en'
      ? 'Choose a venue with a complete address before publishing. Every date must have a venue.'
      : 'Choisissez un lieu avec une adresse complète avant publication. Chaque date doit avoir un lieu renseigné.';
}
