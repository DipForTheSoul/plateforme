import type { Venue } from '@/types/database';

/** Undefined only covers legacy snapshots while the additive migration rolls out. */
export function isVenuePublished(venue: Pick<Venue, 'review_status' | 'is_public'>) {
  return !isOnlineVenue(venue as PublicationVenue) && venue.review_status !== 'pending' && venue.is_public !== false;
}

type PublicationVenue = {name?: string | null; address?: string | null; country?: string; contact?: {location_precision?: string}};

export function onlineLabel(locale: string): string { return locale === 'de' ? 'Online' : locale === 'en' ? 'Online' : 'En ligne'; }

export function isOnlineVenue(venue: PublicationVenue | null | undefined): boolean {
  return venue?.contact?.location_precision === 'online' || Boolean(venue && /^(online|en ligne)$/i.test(venue.name?.trim() ?? '') && /^(online|en ligne)$/i.test(venue.address?.trim() ?? ''));
}

export function isDestinationVenue(venue: PublicationVenue | null | undefined): boolean {
  return venue?.contact?.location_precision === 'destination';
}

export function hasPublicationVenue(venue: PublicationVenue | null | undefined): boolean {
  return isOnlineVenue(venue) || Boolean(venue?.name?.trim() && (isDestinationVenue(venue)
    ? /^[A-Z]{2}$/.test(venue?.country ?? '') : venue?.address?.trim()));
}

export function publicationVenueMessage(locale: string): string {
  return locale === 'de'
    ? 'Wählen Sie vor der Veröffentlichung einen Ort mit Adresse oder ein ausdrücklich als solches gekennzeichnetes Reiseziel. Jeder Termin muss einen Ort oder ein Reiseziel haben.'
    : locale === 'en'
      ? 'Choose a venue with an address or an explicitly identified destination before publishing. Every date must have a venue or destination.'
      : 'Choisissez un lieu avec une adresse ou une destination indiquée comme telle avant publication. Chaque date doit avoir un lieu ou une destination renseignée.';
}
