import {isOnlineVenue,onlineLabel} from '@/lib/venue-publication';
import Image from "next/image";
import {descriptionText} from '@/lib/description-text';
import { getLocale, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { FavoriteButton } from "@/components/FavoriteButton";
import { categoryVisual } from "@/lib/gradients";
import { formatVenueLocationFull } from "@/lib/utils";
import { formatEventSchedule } from '@/lib/event-display';
import { Price } from "@/components/Price";
import type { EventWithRelations, Locale } from "@/types/database";
import { MapPin } from "lucide-react";

/** Carte d'expérience — vignette dégradée par catégorie si aucune photo. */
export async function EventCard({ event }: { event: EventWithRelations }) {
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations("common");
  const tCat = await getTranslations("categories");
  const visual = categoryVisual(event.category?.slug);

  return (
    <article className="card group relative flex h-full flex-col">
      <Link href={{pathname:"/experiences/[slug]",params:{slug:event.slug}}} className="absolute inset-0 z-10">
        <span className="sr-only">{event.title}</span>
      </Link>

      <div className="relative h-52 w-full overflow-hidden">
        {event.images[0] ? (
          <Image
            src={event.images[0]}
            alt={event.title}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            className="object-cover transition duration-500 group-hover:scale-105"
          />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center text-5xl"
            style={{ background: visual.gradient }}
            aria-hidden="true"
          >
            <span className="opacity-80">{visual.emoji}</span>
          </div>
        )}
        {/* Étiquette « mise en avant » retirée côté visiteur (PDF §2 — source de
            confusion sur la page d'accueil ; la sélection reste gérée en admin). */}
        <div className="absolute right-3 top-3 z-20">
          <FavoriteButton kind="event" id={event.id} />
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-6">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <span className="font-semibold text-soul-brown">
            {formatEventSchedule(event.start_date, event.end_date, locale)}
          </span>
        </div>
        {(event.series_date_count || event.recurrence || event.parent_event_id) && (
          <span className="self-start rounded-full bg-soul-violet px-3 py-1 text-xs font-semibold text-white">
            {event.series_date_count || event.recurrence_count ? t('recurringDates', { count: event.series_date_count ?? event.recurrence_count ?? 1 }) : t('recurring')}
          </span>
        )}
        <h3 className="font-serif text-xl leading-snug text-soul-brown">
          {event.title}
        </h3>
        <p className="text-sm text-soul-bronze">
          {event.practitioner?.name}
          {event.categories.length > 0 && (
            <> · {event.categories.map((c) => (tCat.has(c.slug as never) ? tCat(c.slug as never) : c.name)).join(" · ")}</>
          )}
        </p>
        {event.description && (
          <p className="line-clamp-2 text-sm leading-relaxed text-soul-ink/70">
            {descriptionText(event.description)}
          </p>
        )}
        {/* Notes/avis masqués tant que le module d'avis n'est pas livré (Section 3
            du PDF — arbitrage Victor). À rétablir quand la fonctionnalité sera vendue. */}
        <div className="mt-auto flex items-center justify-between gap-2 pt-2 text-sm">
          <span className="flex min-w-0 items-center gap-1 text-soul-bronze">
            {event.venue && (
              <>
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {isOnlineVenue(event.venue) ? onlineLabel(locale) : formatVenueLocationFull(event.venue.city, event.venue.canton, event.venue.country, locale)}
                </span>
              </>
            )}
          </span>
          <span className="shrink-0 whitespace-nowrap font-semibold text-soul-brown">
            <Price value={event.price} mode={event.price_mode} baseCurrency={event.currency} freeLabel={t("free")} />
          </span>
        </div>
      </div>
    </article>
  );
}
