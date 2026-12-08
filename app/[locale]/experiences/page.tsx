import {isOnlineVenue} from '@/lib/venue-publication';
import type { Metadata } from "next";
import { pageAlternates } from '@/lib/metadata';
import { parseSearchFilters } from "@/lib/search-filters";
import { toEventLocalInput } from "@/lib/event-time";
import { formatEventSchedule } from '@/lib/event-display';
import { groupEventSeries } from '@/lib/event-series';
import { eventPriceMode, priceLabelKey } from '@/lib/event-price';
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { EventCard } from "@/components/EventCard";
import { EventsMapExplorer, type MapItem } from "@/components/EventsMapExplorer";
import { ExplorerControls } from "@/components/ExplorerControls";
import { ViewToggle } from "@/components/ViewToggle";
import { ExplorerNavigation } from "@/components/ExplorerNavigation";
import { countryName, formatPrice } from "@/lib/utils";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/types/database";
import {
  getApprovedEvents,
  getApprovedPractitioners,
  getCategories,
} from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "events" });
  return { title: t("title"), description: t("subtitle"), alternates: pageAlternates('/experiences', locale) };
}

interface SearchParams {
  q?: string;
  categorie?: string;
  langue?: string;
  praticien?: string;
  pays?: string;
  canton?: string;
  prix?: string;
  duree?: string;
  du?: string;
  au?: string;
  lat?: string;
  lng?: string;
  rayon?: string;
  vue?: string;
}

/** Catalogue + recherche (Phase 3) — état piloté par l'URL, rendu serveur. */
export default async function ExperiencesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations("events");
  const tCommon = await getTranslations("common");
  const currentLocale = (await getLocale()) as Locale;

  const filters = parseSearchFilters({ ...sp });

  const [matchingEvents, allEvents, categories, practitioners] = await Promise.all([
    getApprovedEvents(filters),
    getApprovedEvents(), // pour pastiller le calendrier + régions disponibles
    getCategories(),
    getApprovedPractitioners(),
  ]);
  const events = groupEventSeries(matchingEvents, allEvents);

  const eventDays = [...new Set(allEvents.filter(e=>e.start_date).map((e) => toEventLocalInput(e.start_date).slice(0, 10)))];

  // §2.1 — Pays (tous) + Cantons (uniquement pour la Suisse).
  const countries = [
    ...new Map(
      allEvents
        .map((e) => e.venue?.country)
        .filter((c): c is string => Boolean(c))
        .map((code) => [code, countryName(code, locale)] as const)
    ),
  ]
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const cantons = [
    ...new Set(
      allEvents
        .filter((e) => !isOnlineVenue(e.venue) && e.venue?.country === "CH")
        .map((e) => e.venue?.canton)
        .filter((c): c is string => Boolean(c))
    ),
  ].sort();

  return (
    <div className="mx-auto max-w-6xl px-4 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="text-3xl text-soul-brown">{t("title")}</h1><p className="mt-2 max-w-2xl text-soul-bronze">{t("subtitle")}</p></div><Link className="btn-secondary !py-2" href="/devenir-praticien">{t("practitionerCta")}</Link></div>

      <ExplorerNavigation>
      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside>
          <ExplorerControls
            categories={categories}
            practitioners={practitioners.map((p) => ({ slug: p.slug, name: p.name }))}
            countries={countries}
            cantons={cantons}
            eventDays={eventDays}
          />
        </aside>

        <section className="min-w-0">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-soul-bronze">
              {t("resultCount", { count: events.length })}
            </p>
            <ViewToggle />
          </div>
          {events.length === 0 ? (
            <p className="rounded-2xl bg-soul-sand/40 p-8 text-center text-soul-brown">
              {t("empty")}
            </p>
          ) : sp.vue === "carte" ? (
            <EventsMapExplorer
              key={events.map(event => event.id).join(',')}
              hrefPrefix={currentLocale === "fr" ? "" : `/${currentLocale}`}
              items={events.reduce<MapItem[]>((acc, e) => {
                if (!isOnlineVenue(e.venue) && e.venue?.lat != null && e.venue?.lng != null) {
                  acc.push({
                    id: e.id,
                    slug: e.slug,
                    title: e.title,
                    venueName: e.venue.name,
                    regionLabel: e.venue.canton ?? e.venue.country,
                    priceLabel: eventPriceMode(e.price, e.price_mode) === 'fixed' ? formatPrice(e.price, e.currency) : tCommon(priceLabelKey(eventPriceMode(e.price, e.price_mode))),
                    recurrenceLabel: e.series_date_count ? tCommon('recurringDates', { count: e.series_date_count }) : undefined,
                    dateLabel: formatEventSchedule(e.start_date, e.end_date, currentLocale),
                    image: e.images[0],
                    featured: e.is_top,
                    lat: e.venue.lat,
                    lng: e.venue.lng,
                  });
                }
                return acc;
              }, [])}
            />
          ) : (
            <div className="grid gap-6 sm:grid-cols-2">
              {events.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          )}
        </section>
      </div>
      </ExplorerNavigation>
    </div>
  );
}
