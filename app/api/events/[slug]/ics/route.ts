import { NextResponse } from "next/server";
import {descriptionText} from '@/lib/description-text';
import { getEventBySlug } from "@/lib/queries";
import { buildICS } from "@/lib/calendar";
import { SITE_URL } from '@/lib/metadata';

/** Fichier .ics d'un événement — « Ajouter à mon agenda » (universel). */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const event = await getEventBySlug(slug);
  if (!event || !event.start_date || event.status !== "approved") {
    return NextResponse.json({ error: "Événement introuvable" }, { status: 404 });
  }

  const location = event.venue
    ? `${event.venue.name}, ${event.venue.address}`
    : undefined;

  const ics = buildICS({
    uid: `${event.id}@forthesoul.ch`,
    title: event.title,
    start: event.start_date,
    end: event.end_date,
    durationMinutes: event.duration_minutes,
    details: descriptionText(event.description),
    location,
    url: `${SITE_URL}/experiences/${event.slug}`,
  });

  return new NextResponse(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${event.slug}.ics"`,
    },
  });
}
