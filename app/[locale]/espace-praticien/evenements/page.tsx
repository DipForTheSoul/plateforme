import { getLocale, getTranslations } from "next-intl/server";
import { readPages } from '@/lib/read-pages';
import { Link } from "@/i18n/navigation";
import { StatusBadge } from "@/components/StatusBadge";
import { NewEventDraftCard } from "@/components/forms/NewEventDraftCard";
import { getCurrentPractitioner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { deleteEvent } from "@/app/actions/events";
import { formatDate, formatTime } from "@/lib/utils";
import type { Event, Locale } from "@/types/database";
import { FeaturedPurchasePanel } from "@/components/forms/FeaturedPurchasePanel";
import {getFeaturedSettings} from '@/lib/featured-settings';

export const dynamic = "force-dynamic";

/** Liste des expériences du praticien (occurrences regroupées sous le parent). */
export default async function MyEventsPage({
  searchParams,
}: {
  searchParams: Promise<{ depose?: string; modifie?: string; mise_en_avant?: string }>;
}) {
  const t = await getTranslations("practitioner");
  const locale = await getLocale() as Locale;
  const practitioner = await getCurrentPractitioner();
  const flags = await searchParams;
  if (!practitioner) {
    return <p className="text-sm text-soul-bronze">{t("noProfileShort")}</p>;
  }

  const supabase = await createClient();
  const data = await readPages((from,to)=>supabase
    .from("events")
    .select("*")
    .eq("practitioner_id", practitioner.id)
    .is("parent_event_id", null)
    .order("start_date", { ascending: false }).order('id').range(from,to));
  const events = (data as Event[]) ?? [];
  const {price:featuredPrice,days:featuredDays}=await getFeaturedSettings();

  return (
    <div className="flex flex-col gap-6">
      {flags.depose && (
        <div className="rounded-2xl border border-green-300 bg-green-50 p-4 text-sm text-green-800">
          {t("flagDeposited")}
        </div>
      )}
      {flags.modifie && (
        <div className="rounded-2xl border border-green-300 bg-green-50 p-4 text-sm text-green-800">
          {t("flagModified")}
        </div>
      )}
      {flags.mise_en_avant === "succes" && <div role="status" className="rounded-2xl border border-green-300 bg-green-50 p-4 text-sm text-green-800">{t("featuredPurchaseSuccess")}</div>}
      {flags.mise_en_avant === "annule" && <div className="rounded-2xl border border-soul-amber/50 bg-soul-ivory p-4 text-sm text-soul-brown">{t("featuredPurchaseCancelled")}</div>}

      <div className="flex min-w-0 flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="shrink-0 text-xl text-soul-brown">{t("navEvents")}</h2>
        {practitioner.credits > 0 && practitioner.status === "approved" && (
          <Link href="/espace-praticien/evenements/nouveau" className="btn-primary min-h-11 max-w-full whitespace-nowrap !px-4 !text-sm sm:!px-6 sm:!text-base">
            {t("submitExperience")}
          </Link>
        )}
      </div>

      <NewEventDraftCard owner={practitioner.id} />

      {events.length === 0 && (
        <p className="text-sm text-soul-bronze">
          {practitioner.status === "approved" ? t("noEventsFirst") : t("noEventsNeedApproval")}
        </p>
      )}

      <div className="flex flex-col gap-3">
        {events.map((event) => (
          <div key={event.id} className="card flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="min-w-0">
              <p className="font-medium text-soul-brown">{event.title}</p>
              <p className="text-xs text-soul-bronze">
                {formatDate(event.start_date,locale)}{event.start_date && <> · {formatTime(event.start_date)}</>}
                {event.recurrence && (
                  <span className="ml-2 rounded-full bg-soul-sand px-2 py-0.5">
                    {t("recurrent", { count: event.recurrence_count ?? "?" })}
                  </span>
                )}
              </p>
              {event.status === "rejected" && event.admin_message && (
                <p className="mt-1 text-xs italic text-red-700">
                  {t("messageFromDidier", { message: event.admin_message })}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3">
              {event.is_top && event.status === "approved" && (
                <span className="text-xs font-medium text-soul-terracotta">
                  {t("featured")}
                </span>
              )}
              <StatusBadge status={event.status} />
              <Link
                href={`/espace-praticien/evenements/${event.id}`}
                className="text-sm text-soul-brown underline"
              >
                {t("edit")}
              </Link>
              <form action={deleteEvent}>
                <input type="hidden" name="event_id" value={event.id} />
                <button type="submit" className="text-sm text-red-700 underline">
                  {t("delete")}
                </button>
              </form>
            </div>
            {event.status === "approved" && !event.is_top && Number.isFinite(featuredPrice) && featuredPrice >= 0.5 && Number.isInteger(featuredDays) && featuredDays > 0 && (
              <FeaturedPurchasePanel eventId={event.id} price={featuredPrice} days={featuredDays} pendingLabel={t("featuredPaymentOpening")}/>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
