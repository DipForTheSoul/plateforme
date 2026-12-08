import { readPages } from "@/lib/read-pages";
import { createClient } from "@/lib/supabase/server";
import { Link } from "@/i18n/navigation";
import { moderateEvent } from "@/app/actions/admin";
import { StatusBadge } from "@/components/StatusBadge";
import { descriptionText } from "@/lib/description-text";
import { eventInclusiveDays, formatEventSchedule } from "@/lib/event-display";
import { getLocale, getTranslations } from "next-intl/server";
import type { EventWithRelations, Locale } from "@/types/database";
import { EVENT_WITH_RELATIONS, mapEventRow, type EventRowRaw } from "@/types/database";
import {hasPublicationVenue, publicationVenueMessage} from '@/lib/venue-publication';

export const dynamic = "force-dynamic";

export default async function SubmissionsPage({searchParams}: {searchParams?: Promise<{venue?: string}>} = {}) {
  const locale = await getLocale() as Locale;
  const supabase = await createClient();
  const t = await getTranslations("admin.submissions");
  const tCategory = await getTranslations("categories");
  const venueBlocked = (await searchParams)?.venue === 'required';

  const query = supabase
    .from("events")
    .select(EVENT_WITH_RELATIONS)
    .is("parent_event_id", null)
    .order("status", { ascending: true })
    .order("created_at", { ascending: false })
    .order("id");
  const data = await readPages((from,to)=>query.range(from,to));

  const events = ((data as unknown as EventRowRaw[]) ?? []).map(mapEventRow);
  const pending = events.filter((e) => e.status === "pending");
  const others = events.filter((e) => e.status !== "pending");

  return (
    <div className="flex flex-col gap-8">
      {venueBlocked && <p role="alert" className="rounded-2xl border border-soul-terracotta/30 bg-white p-4 text-soul-brown">{publicationVenueMessage(locale)}</p>}
      <div className="flex min-w-0 flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="shrink-0 text-xl text-soul-brown">{t("title")}</h1>
        <Link href="/admin/soumissions/nouveau" className="btn-primary min-h-11 max-w-full whitespace-nowrap !px-4 !text-sm sm:!px-6 sm:!text-base">
          {t("createEvent")}
        </Link>
      </div>

      <section>
        <h2 className="mb-4 text-xl text-soul-brown">
          {t("pending", { count: pending.length })}
        </h2>
        {pending.length === 0 && (
          <p className="text-sm text-soul-bronze">{t("nothingPending")}</p>
        )}
        <div className="flex flex-col gap-4">
          {pending.map((event) => (
            <SubmissionCard key={event.id} event={event} t={t} tCategory={tCategory} locale={locale} showActions />
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-4 text-xl text-soul-brown">{t("history")}</h2>
        <div className="flex flex-col gap-4">
          {others.map((event) => (
            <SubmissionCard key={event.id} event={event} t={t} tCategory={tCategory} locale={locale} />
          ))}
        </div>
      </section>
    </div>
  );
}

function SubmissionCard({
  event,
  t,
  tCategory,
  locale,
  showActions = false,
}: {
  event: EventWithRelations;
  locale: Locale;
  t: Awaited<ReturnType<typeof getTranslations<"admin.submissions">>>;
  tCategory: Awaited<ReturnType<typeof getTranslations<"categories">>>;
  showActions?: boolean;
}) {
  return (
    <div className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-serif text-lg text-soul-brown">{event.title}</p>
          <p className="text-sm text-soul-bronze">
            {event.practitioner?.name ?? "?"} · {event.categories.map(category => tCategory.has(category.slug as never) ? tCategory(category.slug as never) : category.name).join(" · ") || "—"}
            {event.venue && <> · {event.venue.name}</>}
            {event.recurrence && <> · {t("recurrent", { count: event.recurrence_count ?? 0 })}</>}
          </p>
          <p className="mt-2 text-sm font-medium text-soul-brown">
            {formatEventSchedule(event.start_date, event.end_date, locale)}
            {event.start_date && event.end_date && <> — {t("durationDays", { count: eventInclusiveDays(event.start_date, event.end_date) })}</>}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <StatusBadge status={event.status} />
          <Link
            href={`/admin/soumissions/${event.id}`}
            className="inline-flex items-center gap-1 rounded-full border border-soul-violet/30 bg-soul-violet/5 px-3 py-1 text-xs font-medium text-soul-violet"
          >
            ✎ {t("edit")}
          </Link>
        </div>
      </div>

      {event.description && (
        <p className="mt-3 line-clamp-3 text-sm text-soul-ink/80">{descriptionText(event.description)}</p>
      )}

      {event.venue && <p className="mt-3 text-sm text-soul-brown">
        <Link href={`/admin/lieux/${event.venue.id}`} className="underline">{event.venue.name}</Link>
        {' — '}{event.venue.address}{event.venue.city ? ` · ${event.venue.city}` : ''}
        {event.venue.review_status === 'pending' && <span className="ml-2 rounded-full bg-soul-sand px-2 py-1 text-xs">{t('venueReview')}</span>}
      </p>}

      {showActions ? (
        <form action={moderateEvent} className="mt-4 flex flex-col gap-3">
          <input type="hidden" name="event_id" value={event.id} />
          <input type="hidden" name="locale" value={locale} />
          {!hasPublicationVenue(event.venue) && <p className="text-sm text-soul-terracotta">{publicationVenueMessage(locale)}</p>}
          <input
            type="text"
            name="message"
            placeholder={t("messagePlaceholder")}
            className="field"
          />
          <div className="flex flex-wrap gap-3">
            <button type="submit" name="decision" value="approved"
              disabled={!hasPublicationVenue(event.venue)}
              className="btn-primary min-h-12 flex-1 sm:flex-none">
              ✓ {t("approve")}
            </button>
            <button type="submit" name="decision" value="rejected"
              className="min-h-12 flex-1 rounded-full border border-red-300 bg-white px-6 text-sm font-medium text-red-700 hover:bg-red-50 sm:flex-none">
              ✕ {t("reject")}
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex items-center gap-4">
          {event.status === "approved" && event.is_top && (
            <span className="text-xs font-medium text-soul-violet">★ {t("featuredBadge")}</span>
          )}
          <form action={moderateEvent}>
            <input type="hidden" name="event_id" value={event.id} />
            <input type="hidden" name="locale" value={locale} />
            {event.status !== 'approved' && !hasPublicationVenue(event.venue) && <p className="text-sm text-soul-terracotta">{publicationVenueMessage(locale)}</p>}
            <button type="submit" name="decision"
              disabled={event.status !== 'approved' && !hasPublicationVenue(event.venue)}
              value={event.status === "approved" ? "rejected" : "approved"}
              className="text-sm text-soul-bronze underline">
              {event.status === "approved" ? t("unpublish") : t("republish")}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
