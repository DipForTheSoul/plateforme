import type { Metadata } from "next";
import { pageAlternates } from '@/lib/metadata';
import {publicPath} from '@/i18n/public-pathnames';
import {countryDisplayName} from '@/lib/countries';
import { isVenuePublished, isDestinationVenue, isOnlineVenue, onlineLabel } from '@/lib/venue-publication';
import { venuePublicSlug } from '@/lib/venue-public-slug';
import {descriptionText} from '@/lib/description-text';
import {webUrlSchema} from '@/lib/web-url';
import { toEventLocalInput } from '@/lib/event-time';
import { eventInclusiveDays, formatEventSchedule } from '@/lib/event-display';
import {eventPublicSlug} from '@/lib/event-public-slug';
import { notFound, permanentRedirect } from "next/navigation";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { AddToCalendar } from "@/components/AddToCalendar";
import { EventDescription } from '@/components/EventDescription';
import { FavoriteButton } from "@/components/FavoriteButton";
import { ImageGallery } from "@/components/ImageGallery";
import { StarRating } from "@/components/StarRating";
import { JsonLd } from "@/components/JsonLd";
import { createClient } from "@/lib/supabase/server";
import { recordEventView } from "@/lib/event-view-counter";
import { categoryVisual } from "@/lib/gradients";
import { getEventBySlug, getAdjacentEvents } from "@/lib/queries";
import { eventJsonLd } from "@/lib/seo";
import {
  formatDateRange,
  formatDuration,
  formatTime,
  videoEmbedUrl,
  LANGUAGE_LABELS,
} from "@/lib/utils";
import { Price } from "@/components/Price";
import type { Event, Locale, Review } from "@/types/database";
import { ArrowLeft, ArrowRight, Backpack, Calendar, Clock, Globe, Info, MapPin, PackageCheck, User } from "lucide-react";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const event = await getEventBySlug(slug);
  if (!event || event.status !== "approved") return { title: "ForTheSoul" };
  return {
    title: event.title,
    alternates: pageAlternates(`/experiences/${event.slug}`, locale),
    description: descriptionText(event.description).slice(0, 160),
    openGraph: {
      title: event.title,
      description: descriptionText(event.description).slice(0, 160),
      images: event.images[0] ? [event.images[0]] : undefined,
      type: "article",
    },
  };
}

export default async function EventPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("event");
  const tCommon = await getTranslations("common");
  const tCat = await getTranslations("categories");
  const currentLocale = (await getLocale()) as Locale;

  const event = await getEventBySlug(slug);
  if (!event || event.status !== "approved") notFound();
  if(slug!==event.slug)permanentRedirect(publicPath(`/experiences/${event.slug}`,locale));

  const supabase = await createClient();
  // Compteur de vues (analytics sans cookies) — best-effort.
  await recordEventView(event.id);

  // Autres dates (occurrences liées, passées exclues).
  const parentId = event.parent_event_id ?? event.id;
  const { data: siblingsData } = await supabase
    .from("events")
    .select("id, slug, public_slug, title, start_date")
    .or(`parent_event_id.eq.${parentId},id.eq.${parentId}`)
    .neq("id", event.id)
    .eq("status", "approved")
    .gte("start_date", new Date().toISOString())
    .order("start_date")
    .limit(26);
  const siblings = (siblingsData as Pick<Event, "id" | "slug" | "title" | "start_date">[]) ?? [];

  const venueLocation = event.venue
    ? `${event.venue.name}, ${event.venue.address}`
    : null;
  // Avis de l'expérience.
  const { data: reviewsData } = await supabase
    .from("reviews")
    .select("*")
    .eq("event_id", event.id)
    .order("created_at", { ascending: false })
    .limit(20);
  const reviews = (reviewsData as Review[]) ?? [];

  // Module d'avis = Section 3 (pas vendu en V2) : on masque l'affichage des avis
  // tant qu'il n'est pas livré. Repasser à true pour le rétablir (arbitrage Victor).
  const SHOW_REVIEWS = false;

  const visual = categoryVisual(event.category?.slug);
  const videoEmbed = videoEmbedUrl(event.video_url);
  const externalLink = webUrlSchema.safeParse(event.external_url);
  const { prev, next } = await getAdjacentEvents(event.start_date, event.id);

  // Affichage date/heure adapté (remarque Didier) :
  // - sur une journée : « de 16h30 → 18h00 · durée 1 h 30 »
  // - sur plusieurs jours : les deux dates/heures et le nombre de jours inclusifs.
  const start = event.start_date ? new Date(event.start_date) : null;
  const end = event.end_date ? new Date(event.end_date) : null;
  const isMultiDay = Boolean(end) && toEventLocalInput(event.start_date).slice(0,10) !== toEventLocalInput(event.end_date).slice(0,10);
  const startTime = formatTime(event.start_date, currentLocale);
  const endTime = event.end_date ? formatTime(event.end_date, currentLocale) : event.duration_minutes && start
    ? formatTime(
        new Date(start.getTime() + event.duration_minutes * 60000).toISOString(),
        currentLocale
      )
    : null;
  const durationLabel = formatDuration(event.duration_minutes);
  const dayCount =
    end && isMultiDay && event.start_date
      ? eventInclusiveDays(event.start_date, event.end_date!)
      : null;

  return (
    <article className="mx-auto min-w-0 max-w-4xl px-4 py-10 [overflow-wrap:anywhere]">
      <JsonLd data={eventJsonLd(event,locale)} />

      {event.images.length > 0 ? (
        <div className="relative">
          <ImageGallery images={event.images} alt={event.title} />
          <div className="absolute right-4 top-4 z-10">
            <FavoriteButton kind="event" id={event.id} />
          </div>
        </div>
      ) : (
        <div className="relative h-64 w-full overflow-hidden rounded-3xl sm:h-80">
          <div className="flex h-full w-full items-center justify-center text-7xl"
            style={{ background: visual.gradient }} aria-hidden="true">
            <span className="opacity-80">{visual.emoji}</span>
          </div>
          <div className="absolute right-4 top-4">
            <FavoriteButton kind="event" id={event.id} />
          </div>
        </div>
      )}

      {videoEmbed && (
        <div className="mt-6 overflow-hidden rounded-3xl bg-black shadow-sm">
          <div className="relative aspect-video">
            <iframe
              src={videoEmbed}
              title={event.title}
              loading="lazy"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="absolute inset-0 h-full w-full"
            />
          </div>
        </div>
      )}

      <div className="mt-8">
        {event.categories.length > 0 && (
          <span className="flex flex-wrap gap-1.5">
            {event.categories.map((c) => (
              <span key={c.id} className="badge">{tCat.has(c.slug as never) ? tCat(c.slug as never) : c.name}</span>
            ))}
          </span>
        )}
        <h1 className="mt-2 text-3xl text-soul-brown sm:text-4xl">{event.title}</h1>
        {event.practitioner && (
          <p className="mt-2 text-soul-bronze">
            {t("practitioner")}{" "}
            <Link href={{pathname:"/praticiens/[slug]",params:{slug:event.practitioner.slug}}}
              className="font-medium text-soul-brown underline">
              {event.practitioner.name}
            </Link>{" "}
            · <span className="text-xs">✓ {tCommon("validatedByDidier")}</span>
          </p>
        )}
        <p className="mt-4 font-serif text-2xl text-soul-brown">
          <Price value={event.price} mode={event.price_mode} baseCurrency={event.currency} freeLabel={tCommon("free")} />
        </p>
        {/* Note/avis masqués — module d'avis = Section 3 (arbitrage Victor). */}
      </div>

      {/* Actions : réserver + ajouter à l'agenda */}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {event.practitioner ? (
          <Link href={{pathname:"/praticiens/[slug]",params:{slug:event.practitioner.slug}}} className="btn-accent">
            {t("reserve")}
          </Link>
        ) : null}
        {event.start_date && <AddToCalendar
          slug={event.slug}
          title={event.title}
          start={event.start_date}
          end={event.end_date}
          durationMinutes={event.duration_minutes}
          details={descriptionText(event.description)}
          location={venueLocation}
        />}
        {externalLink.success && externalLink.data && (
          <a href={externalLink.data} target="_blank" rel="noopener noreferrer" className="btn-secondary">
            {t("externalLink")}
          </a>
        )}
      </div>

      <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-soul-bronze">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {t("reserveNote")}
      </p>

      <div className="mt-6 grid gap-4 rounded-2xl bg-white p-6 sm:grid-cols-2">
        <p className="flex items-center gap-3 text-sm text-soul-ink">
          <Calendar className="h-4 w-4 shrink-0 text-soul-violet" />
          {formatEventSchedule(event.start_date, event.end_date, currentLocale)}
        </p>
        {(event.start_date || durationLabel) && <p className="flex items-center gap-3 text-sm text-soul-ink">
          <Clock className="h-4 w-4 shrink-0 text-soul-violet" />
          {!event.start_date ? t("durationInline", {value: durationLabel!}) : isMultiDay ? (
            dayCount ? t("durationDays", { count: dayCount }) : t("multiDay")
          ) : (
            <>
              {endTime ? t("timeFromTo", { from: startTime, to: endTime }) : startTime}
              {durationLabel && <> · {t("durationInline", { value: durationLabel })}</>}
            </>
          )}
        </p>}
        {event.venue && (
          <p className="flex items-center gap-3 text-sm text-soul-ink">
            <MapPin className="h-4 w-4 shrink-0 text-soul-bronze" />
            {!isOnlineVenue(event.venue) && isVenuePublished(event.venue) ? <Link href={{pathname:"/lieux/[id]",params:{id:venuePublicSlug(event.venue)}}} className="underline">
              {event.venue.name}
            </Link> : <span>{isOnlineVenue(event.venue) ? onlineLabel(locale) : event.venue.name}</span>}
            <span className="text-soul-bronze">
              {!isOnlineVenue(event.venue) && <>— {event.venue.canton ?? countryDisplayName(event.venue.country, locale)}</>}
            </span>
          </p>
        )}
        <p className="flex items-center gap-3 text-sm text-soul-ink">
          <Globe className="h-4 w-4 shrink-0 text-soul-bronze" />
          {event.languages.map((l) => LANGUAGE_LABELS[l] ?? l).join(", ")}
        </p>
      </div>

      {event.description && (
        <EventDescription text={event.description} />
      )}

      {(event.included || event.to_bring) && (
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {event.included && (
            <div className="rounded-2xl border border-soul-bronze/15 bg-white p-6">
              <h2 className="mb-3 flex items-center gap-2 text-lg text-soul-brown">
                <PackageCheck className="h-5 w-5 text-soul-terracotta" /> {t("included")}
              </h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-soul-ink/85">
                {event.included}
              </p>
            </div>
          )}
          {event.to_bring && (
            <div className="rounded-2xl border border-soul-bronze/15 bg-white p-6">
              <h2 className="mb-3 flex items-center gap-2 text-lg text-soul-brown">
                <Backpack className="h-5 w-5 text-soul-terracotta" /> {t("toBring")}
              </h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-soul-ink/85">
                {event.to_bring}
              </p>
            </div>
          )}
        </div>
      )}

      {siblings.length > 0 && (
        <div className="mt-10">
          <h2 className="mb-2 text-xl text-soul-brown">{t("otherDates")}</h2>
          <p className="mb-4 text-sm text-soul-bronze">{t("recurrenceNote")}</p>
          <div className="flex flex-wrap gap-2">
            {siblings.map((s) => (
              <Link key={s.id} href={{pathname:"/experiences/[slug]",params:{slug:eventPublicSlug(s)}}} className="btn-secondary !py-2">
                {formatDateRange(s.start_date, null, currentLocale)}
              </Link>
            ))}
          </div>
        </div>
      )}

      {event.venue && !isOnlineVenue(event.venue) && (
        <div className="mt-10 rounded-2xl bg-soul-sand/40 p-6">
          <h2 className="mb-2 flex items-center gap-2 text-xl text-soul-brown">
            <User className="h-5 w-5 text-soul-bronze" /> {isDestinationVenue(event.venue) ? t('aboutDestination') : t("aboutVenue")} — {event.venue.name}
          </h2>
          {event.venue.description && (
            <p className="text-sm text-soul-ink/80">{event.venue.description}</p>
          )}
          <p className="mt-2 text-xs text-soul-bronze">{isDestinationVenue(event.venue) ? t('destinationUnspecified') : event.venue.address}</p>
          {!isDestinationVenue(event.venue) && <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
              `${event.venue.address}, ${event.venue.city ?? ""} ${event.venue.country}`
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary mt-4 !py-2"
          >
            <MapPin className="h-4 w-4" /> {t("viewOnMap")}
          </a>}
        </div>
      )}

      {SHOW_REVIEWS && reviews.length > 0 && (
        <section className="mt-12">
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <h2 className="text-2xl text-soul-brown">Avis</h2>
            <StarRating avg={event.rating_avg} count={event.rating_count} size="lg" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {reviews.map((r) => (
              <figure key={r.id} className="m-0 rounded-2xl border border-soul-bronze/15 bg-white p-5">
                <div className="flex items-center justify-between gap-3">
                  <figcaption className="font-medium text-soul-brown">
                    {r.author_name}
                  </figcaption>
                  <StarRating avg={r.rating} count={1} showMeta={false} />
                </div>
                {r.comment && (
                  <blockquote className="mt-2 text-sm leading-relaxed text-soul-ink/80">
                    {r.comment}
                  </blockquote>
                )}
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* Navigation expérience précédente / suivante (§8) */}
      {(prev || next) && (
        <nav className="mt-12 flex items-stretch justify-between gap-3 border-t border-soul-bronze/15 pt-6">
          {prev ? (
            <Link href={{pathname:"/experiences/[slug]",params:{slug:prev.slug}}}
              className="group flex max-w-[48%] items-center gap-2 text-left text-sm text-soul-brown transition hover:text-soul-violet">
              <ArrowLeft className="h-4 w-4 shrink-0" />
              <span className="flex min-w-0 flex-col">
                <span className="text-xs uppercase tracking-wide text-soul-bronze">{t("previous")}</span>
                <span className="line-clamp-1 font-medium">{prev.title}</span>
              </span>
            </Link>
          ) : <span />}
          {next ? (
            <Link href={{pathname:"/experiences/[slug]",params:{slug:next.slug}}}
              className="group flex max-w-[48%] items-center gap-2 text-right text-sm text-soul-brown transition hover:text-soul-violet">
              <span className="flex min-w-0 flex-col">
                <span className="text-xs uppercase tracking-wide text-soul-bronze">{t("next")}</span>
                <span className="line-clamp-1 font-medium">{next.title}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </Link>
          ) : <span />}
        </nav>
      )}
    </article>
  );
}
