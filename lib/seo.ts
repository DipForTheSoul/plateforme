import type { EventWithRelations, Practitioner } from "@/types/database";
import { SITE_URL } from '@/lib/metadata';
import { descriptionText } from '@/lib/description-text';
import {publicPath} from '@/i18n/public-pathnames';
import {isDestinationVenue,isOnlineVenue} from '@/lib/venue-publication';

/** Builders JSON-LD Schema.org (Phase 9). */


export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "ForTheSoul",
    url: SITE_URL,
    logo: `${SITE_URL}/logo.svg`,
    description:
      "Plateforme suisse curée d'expériences conscientes : danse libre, méditation, yoga, voyages sonores et retraites, validées par Didier.",
    founder: { "@type": "Person", name: "Didier Picamoles" },
    areaServed: "CH",
  };
}

export function eventJsonLd(event: EventWithRelations,locale='fr') {
  // An unspecified meeting place cannot qualify as an offline Event. Keep the
  // page described as a WebPage until a real venue is supplied, without inventing one.
  const hasLocation=Boolean(event.start_date) && !isOnlineVenue(event.venue) && !isDestinationVenue(event.venue) && Boolean(event.venue?.name?.trim() && event.venue?.address?.trim());
  const starts=Date.parse(event.start_date ?? "");
  const duration=event.duration_minutes;
  const endDate=event.end_date ?? (Number.isFinite(starts) && duration != null && Number.isFinite(duration) && duration > 0
    ? new Date(starts + duration * 60000).toISOString() : undefined);
  return {
    "@context": "https://schema.org",
    "@type": hasLocation ? "Event" : "WebPage",
    name: event.title,
    description: event.description ? descriptionText(event.description) : undefined,
    startDate: hasLocation ? event.start_date : undefined,
    endDate: hasLocation ? endDate : undefined,
    eventStatus: hasLocation ? "https://schema.org/EventScheduled" : undefined,
    eventAttendanceMode: hasLocation ? "https://schema.org/OfflineEventAttendanceMode" : undefined,
    url: `${SITE_URL}${publicPath(`/experiences/${event.slug}`,locale)}`,
    image: event.images[0] ?? undefined,
    inLanguage: event.languages,
    location: hasLocation && event.venue
      ? {
          "@type": "Place",
          name: event.venue.name,
          address: {
            '@type': 'PostalAddress',
            streetAddress: event.venue.address,
            addressLocality: event.venue.city ?? undefined,
            addressRegion: event.venue.canton ?? undefined,
            addressCountry: event.venue.country,
          },
          geo:
            event.venue.lat !== null && event.venue.lng !== null
              ? {
                  "@type": "GeoCoordinates",
                  latitude: event.venue.lat,
                  longitude: event.venue.lng,
                }
              : undefined,
        }
      : undefined,
    organizer: hasLocation && event.practitioner
      ? {
          "@type": "Person",
          name: event.practitioner.name,
          url: `${SITE_URL}${publicPath(`/praticiens/${event.practitioner.slug}`,locale)}`,
        }
      : undefined,
    offers:
      hasLocation && event.price !== null && (event.price_mode === 'free' || Number(event.price) > 0)
        ? {
            "@type": "Offer",
            price: Number(event.price),
            priceCurrency: event.currency,
            url: `${SITE_URL}${publicPath(`/experiences/${event.slug}`,locale)}`,
            availability: "https://schema.org/InStock",
          }
        : undefined,
  };
}

export function practitionerJsonLd(practitioner: Practitioner,locale='fr') {
  return {
    "@context": "https://schema.org",
    "@type": "Person",
    name: practitioner.name,
    description: practitioner.bio ?? undefined,
    url: `${SITE_URL}${publicPath(`/praticiens/${practitioner.slug}`,locale)}`,
    image: practitioner.photos[0] ?? undefined,
    knowsLanguage: practitioner.languages,
    jobTitle: practitioner.specialties.join(" · ") || undefined,
  };
}
