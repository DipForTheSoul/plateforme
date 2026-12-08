"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { webUrlSchema } from '@/lib/web-url';
import { createClient } from "@/lib/supabase/server";
import { geocodeAddress } from "@/lib/geocode";
import {readVenuePoint} from '@/lib/address-search';
import { getCurrentProfile } from "@/lib/auth";
import { normalizeHttpUrl, slugify } from "@/lib/utils";
import type { ActionState } from "@/app/actions/events";

const venueSchema = z.object({
  name: z.string().min(2).max(140),
  address: z.string().max(300),
  location_precision: z.enum(['address','destination','online']).default('address'),
  country: z.string().length(2).default("CH"),
  city: z.string().max(120).optional().nullable(),
  canton: z.string().max(2).optional().nullable(),
  description: z.string().max(2000).optional().nullable(),
  capacity: z.coerce.number().int().positive().optional().nullable(),
  rooms: z.coerce.number().int().positive().optional().nullable(),
  website: webUrlSchema,
}).superRefine((value, ctx) => {
  if (value.location_precision === 'address' && value.address.trim().length < 5) {
    ctx.addIssue({code:'custom',path:['address'],message:'Adresse complète requise.'});
  }
  if (value.location_precision === 'destination' && !/^[A-Z]{2}$/.test(value.country)) {
    ctx.addIssue({code:'custom',path:['country'],message:'Pays requis.'});
  }
});

/**
 * Création d'un lieu — GÉOCODÉ IMMÉDIATEMENT via Nominatim (règle d'or n°3 :
 * sans lat/lng, la recherche par rayon ne fonctionne pas).
 */
export async function createVenue(
  _prev: ActionState & { venueId?: string },
  formData: FormData
): Promise<ActionState & { venueId?: string }> {
  const locale=String(formData.get("locale")??"en");
  const msg=locale==="fr"?{auth:"Connexion requise.",fields:"Nom et adresse complète requis.",point:"Adresse sélectionnée invalide. Sélectionnez-la à nouveau ou utilisez la saisie manuelle.",missing:"Adresse introuvable. Choisissez la saisie manuelle : Didier vérifiera l’adresse avec votre événement. Votre saisie est conservée.",save:"Enregistrement du lieu impossible.",ok:"Lieu enregistré."}:locale==="de"?{auth:"Anmeldung erforderlich.",fields:"Name und vollständige Adresse sind erforderlich.",point:"Die ausgewählte Adresse ist ungültig. Wählen Sie sie erneut oder verwenden Sie die manuelle Eingabe.",missing:"Adresse nicht gefunden. Wählen Sie die manuelle Eingabe; Didier prüft sie mit Ihrem Erlebnis. Ihre Eingaben bleiben erhalten.",save:"Der Ort konnte nicht gespeichert werden.",ok:"Ort gespeichert."}:{auth:"Sign-in required.",fields:"Name and full address are required.",point:"The selected address is invalid. Select it again or use manual entry.",missing:"Address not found. Choose manual entry; Didier will review it with your experience. Your input has been preserved.",save:"The venue could not be saved.",ok:"Venue saved."};
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: msg.auth };

  const parsed = venueSchema.safeParse({
    name: String(formData.get("name") ?? "").trim(),
    address: String(formData.get("address") ?? "").trim(),
    location_precision: String(formData.get('location_precision') ?? 'address'),
    country: String(formData.get("country") ?? "CH").toUpperCase(),
    city: String(formData.get("city") ?? "").trim() || null,
    canton: String(formData.get("canton") ?? "").toUpperCase() || null,
    description: String(formData.get("description") ?? "").trim() || null,
    capacity: String(formData.get("capacity") ?? "") || null,
    rooms: String(formData.get("rooms") ?? "") || null,
    website: normalizeHttpUrl(String(formData.get("website") ?? "")) || null,
  });
  if (!parsed.success) return { error: msg.fields };
  const input = parsed.data;

  const isAdmin = (await getCurrentProfile())?.role === 'admin';
  const isPublic = isAdmin && formData.get('is_public') === 'true' && input.location_precision === 'address';

  let geo;
  try {geo = readVenuePoint(formData);}
  catch {return {error: msg.point};}
  const destination = input.location_precision !== 'address';
  const manual = destination || formData.get('address_mode') === 'manual';
  // Manual entry never requires locating a pin or waiting for a geocoder.
  if (manual) geo = null;
  else if (!geo) geo = await geocodeAddress([input.address, input.city].filter(Boolean).join(', '), input.country);
  if (!geo && !manual) {
    return {
      error: msg.missing,
    };
  }

  const baseSlug = slugify(input.name).slice(0, 60).replace(/-+$/, '') || 'lieu';
  let savedId: string | undefined;
  // The unique index arbitrates simultaneous creations, including names of
  // private venues that the current user's RLS policy cannot enumerate.
  for (let attempt = 1; attempt <= 100; attempt++) {
    const { data, error } = await supabase
      .from("venues")
      .insert({
        slug: attempt === 1 ? baseSlug : `${baseSlug}-${attempt}`,
        name: input.name,
        address: destination ? '' : input.address,
        lat: geo?.lat ?? null,
        lng: geo?.lng ?? null,
        review_status: isAdmin ? 'approved' : 'pending',
        is_public: isPublic,
        city: input.city,
        canton: input.canton,
        country: input.country,
        description: input.description,
        capacity: input.capacity,
        rooms: input.rooms,
        contact: {...(input.website ? {website:input.website} : {}), ...(destination ? {location_precision:input.location_precision} : {})},
        created_by: user.id,
      })
      .select("id")
      .single();

    if (error?.code === '23505' && error.message?.includes('venues_public_slug_unique')) continue;
    if (error || !data) return { error: msg.save };
    savedId = data.id;
    break;
  }
  if (!savedId) return { error: msg.save };
  updateTag('public-venues');

  revalidatePath("/admin/lieux");
  revalidatePath("/[locale]/lieux", "page");
  return { success: msg.ok, venueId: savedId };
}

/**
 * Édition d'un lieu par l'admin — géocode uniquement une adresse changée.
 */
export async function adminUpdateVenue(
  venueId: string,
  _prev: ActionState & { venueId?: string },
  formData: FormData
): Promise<ActionState & { venueId?: string }> {
  const supabase = await createClient();
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") return { error: "Réservé à l'administrateur." };

  const publication = formData.get('is_public');
  if (publication !== null && publication !== 'true' && publication !== 'false') {
    return {error: 'Choisissez le statut de publication du lieu.'};
  }

  const parsed = venueSchema.safeParse({
    name: String(formData.get("name") ?? "").trim(),
    address: String(formData.get("address") ?? "").trim(),
    location_precision: String(formData.get('location_precision') ?? 'address'),
    country: String(formData.get("country") ?? "CH").toUpperCase(),
    city: String(formData.get("city") ?? "").trim() || null,
    canton: String(formData.get("canton") ?? "").toUpperCase() || null,
    description: String(formData.get("description") ?? "").trim() || null,
    capacity: String(formData.get("capacity") ?? "") || null,
    rooms: String(formData.get("rooms") ?? "") || null,
    website: normalizeHttpUrl(String(formData.get("website") ?? "")) || null,
  });
  if (!parsed.success) return { error: "Nom et adresse complète requis." };
  const input = parsed.data;

  const {data:existing,error:readError} = await supabase.from('venues').select('address,country,lat,lng,contact').eq('id',venueId).maybeSingle();
  if (readError || !existing) return {error: 'Lieu introuvable ou momentanément inaccessible.'};
  const unchanged = existing.address === input.address && existing.country === input.country && existing.lat != null && existing.lng != null;
  const destination = input.location_precision !== 'address';
  const geo = destination ? null : unchanged ? {lat:existing.lat,lng:existing.lng} : await geocodeAddress([input.address,input.city].filter(Boolean).join(', '),input.country);
  // Didier may correct a manually entered place even when no coordinates exist.
  // Never preserve stale coordinates after changing the address.

  const { error } = await supabase
    .from("venues")
    .update({
      name: input.name,
      address: destination ? '' : input.address,
      lat: geo?.lat ?? null,
      lng: geo?.lng ?? null,
      city: input.city,
      canton: input.canton,
      country: input.country,
      description: input.description,
      capacity: input.capacity,
      rooms: input.rooms,
      contact: { ...existing.contact, website: input.website ?? undefined, location_precision: input.location_precision },
      // A stale pre-deployment form must not silently unpublish a venue.
      ...(publication === null ? {} : { is_public: publication === 'true' }),
      ...(publication === 'true' ? { review_status: 'approved' } : {}),
      ...(destination ? {is_public:false} : {}),
    })
    .eq("id", venueId);

  if (error) return { error: "Mise à jour du lieu impossible." };
  updateTag('public-venues');
  updateTag('public-events');

  revalidatePath("/admin/lieux");
  revalidatePath(`/lieux/${venueId}`);
  revalidatePath("/[locale]/lieux", "page");
  revalidatePath("/[locale]/lieux/[id]", "page");
  revalidatePath("/[locale]/experiences/[slug]", "page");
  return { success: "Lieu mis à jour.", venueId };
}

/** Suppression d'un lieu par l'admin. */
export async function deleteVenue(formData: FormData): Promise<void> {
  const profile = await getCurrentProfile();
  if (!profile || profile.role !== "admin") throw new Error('Accès administrateur requis.');

  const venueId = String(formData.get("venue_id") ?? "");
  if (!venueId) return;

  const supabase = await createClient();
  const {error}=await supabase.from("venues").delete().eq("id", venueId);
  if(error)throw new Error('Le lieu n’a pas pu être supprimé. Il peut être lié à une expérience.');
  updateTag('public-venues');
  updateTag('public-events');

  revalidatePath("/admin/lieux");
}
