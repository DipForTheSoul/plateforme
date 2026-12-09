import { getEventFormVenues } from '@/lib/event-form-venues';
import { notFound } from "next/navigation";
import { EventForm } from "@/components/forms/EventForm";
import { adminUpdateEvent } from "@/app/actions/events";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getCategories } from "@/lib/queries";
import { getTranslations } from "next-intl/server";
import type { Event } from "@/types/database";
import { Link } from "@/i18n/navigation";

export const dynamic = "force-dynamic";

export default async function AdminEditEventPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const profile = await requireRole(["admin"]);
  const { id } = await params;
  const t = await getTranslations("admin.submissions");

  const supabase = await createClient();
  const { data } = await supabase
    .from("events")
    .select("*, event_categories(category_id)")
    .eq("id", id)
    .maybeSingle();
  const event = data as (Event & { event_categories?: { category_id: string }[] }) | null;
  if (!event) notFound();

  const selectedCategoryIds = (event.event_categories ?? []).map((r) => r.category_id);
  if (!selectedCategoryIds.length && event.category_id) {
    selectedCategoryIds.push(event.category_id);
  }

  const [categories, venues] = await Promise.all([getCategories(), getEventFormVenues()]);
  const { data: occurrenceRows } = await supabase
    .from("events")
    .select("id, start_date")
    .eq("parent_event_id", event.id)
    .order("start_date");

  return (
    <div className="flex flex-col gap-6">
      <Link href="/admin/soumissions" className="self-start text-soul-violet underline">
        ← {t("backToSubmissions")}
      </Link>
      <h2 className="text-xl text-soul-brown">{t("editEvent", { title: event.title })}</h2>
      <EventForm
        draftOwner={profile.id}
        categories={categories}
        venues={venues}
        defaultLanguages={event.languages}
        event={event}
        selectedCategoryIds={selectedCategoryIds}
        action={adminUpdateEvent.bind(null, event.id)}
        occurrences={occurrenceRows ?? []}
      />
      <Link href="/admin/soumissions" className="self-start text-soul-violet underline">
        ← {t("backToSubmissions")}
      </Link>
    </div>
  );
}
