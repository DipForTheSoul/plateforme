import { describe, expect, it, vi } from 'vitest';
import { pageAlternates, SITE_URL } from '@/lib/metadata';
import { eventJsonLd } from '@/lib/seo';
import type { EventWithRelations } from '@/types/database';

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key, getLocale: async () => 'fr', setRequestLocale: () => {} }));
vi.mock('@/i18n/navigation', () => ({ Link: () => null }));
vi.mock('@/lib/queries', () => ({
  getEventBySlug: async () => ({ slug: 'danse-soufie', status: 'approved', title: 'Danse', description: 'Texte', images: [] }),
  getPractitionerBySlug: async () => ({ slug: 'cynthia', status: 'approved', name: 'Cynthia', photos: [] }),
  getVenueByPublicSlug: async () => ({ id: 'venue-test', name: 'Lieu', review_status: 'approved', is_public: true }),
}));

describe('public page identity', () => {
  it.each(['fr', 'de', 'en'])('keeps the complete page path in %s', locale => {
    const links = pageAlternates('/experiences/danse-soufie', locale);
    expect(links.canonical).toBe(`${SITE_URL}${locale === 'fr' ? '/experiences' : locale === 'de' ? '/de/erlebnisse' : '/en/experiences'}/danse-soufie`);
    expect(links.languages?.fr).toBe(`${SITE_URL}/experiences/danse-soufie`);
    expect(links.languages?.de).toBe(`${SITE_URL}/de/erlebnisse/danse-soufie`);
    expect(links.languages?.en).toBe(`${SITE_URL}/en/experiences/danse-soufie`);
  });
  it('retains the home language links', () => {
    expect(pageAlternates('/', 'fr').canonical).toBe(`${SITE_URL}/`);
    expect(pageAlternates('/', 'de').canonical).toBe(`${SITE_URL}/de`);
  });
  it('event metadata identifies the event rather than the home page', async () => {
    const { generateMetadata } = await import('@/app/[locale]/experiences/[slug]/page');
    const result = await generateMetadata({ params: Promise.resolve({ locale: 'de', slug: 'danse-soufie' }) });
    expect(result.alternates?.canonical).toBe(`${SITE_URL}/de/erlebnisse/danse-soufie`);
  });
  it('practitioner metadata identifies the practitioner', async () => {
    const { generateMetadata } = await import('@/app/[locale]/praticiens/[slug]/page');
    const result = await generateMetadata({ params: Promise.resolve({ locale: 'en', slug: 'cynthia' }) });
    expect(result.alternates?.canonical).toBe(`${SITE_URL}/en/practitioners/cynthia`);
  });
  it('venue metadata identifies the public venue', async () => {
    const { generateMetadata } = await import('@/app/[locale]/lieux/[id]/page');
    const result = await generateMetadata({ params: Promise.resolve({ locale: 'fr', id: 'venue-test' }) });
    expect(result.alternates?.canonical).toBe(`${SITE_URL}/lieux/lieu`);
  });
});

it('provides the real event locality without changing the date or price', () => {
  const event = { title: 'Danse', slug: 'danse', description: 'Texte', start_date: '2026-11-24T17:00:00Z', images: [], languages: ['fr'], price: 60, price_mode: 'fixed', currency: 'CHF', venue: { name: 'Dôme', address: 'Rue 31', city: 'Neuchâtel', canton: 'NE', country: 'CH', lat: null, lng: null } } as unknown as EventWithRelations;
  const data = eventJsonLd(event);
  expect(data.location?.address).toEqual({ '@type': 'PostalAddress', streetAddress: 'Rue 31', addressLocality: 'Neuchâtel', addressRegion: 'NE', addressCountry: 'CH' });
  expect(data.startDate).toBe(event.start_date);
  expect(data.offers?.price).toBe(60);
});

it('derives the end only from the actual duration and preserves an explicit end',()=>{
  const event={title:'Atelier',slug:'atelier',start_date:'2026-12-03T22:30:00Z',end_date:null,duration_minutes:120,images:[],languages:['fr'],price:20,currency:'CHF',venue:{name:'Salle',address:'Rue 1'}} as unknown as EventWithRelations;
  expect(eventJsonLd(event).endDate).toBe('2026-12-04T00:30:00.000Z');
  expect(eventJsonLd({...event,end_date:'2026-12-04T02:00:00Z'}).endDate).toBe('2026-12-04T02:00:00Z');
  expect(eventJsonLd({...event,duration_minutes:null}).endDate).toBeUndefined();
});

it('does not publish an invalid Event or invent a venue when the meeting place is missing',()=>{
  const event={title:'Voyage',slug:'voyage',start_date:'2026-12-03T18:00:00Z',images:[],languages:['fr'],price:50,currency:'CHF',venue:null} as unknown as EventWithRelations;
  for(const venue of [null,{name:'Lieu à préciser',address:''}]) {
    const data=eventJsonLd({...event,venue} as EventWithRelations);
    expect(data['@type']).toBe('WebPage');expect(data.url).toBe(`${SITE_URL}/experiences/voyage`);
    expect(data.location).toBeUndefined();expect(data.offers).toBeUndefined();expect(data.startDate).toBeUndefined();
  }
});
it('ne présente pas une simple destination comme une adresse précise Event',()=>{
  const event={title:'Voyage',slug:'voyage',start_date:'2027-01-01T10:00:00Z',images:[],languages:['fr'],price:20,currency:'CHF',venue:{name:'Vietnam',address:'Vietnam',country:'VN',contact:{location_precision:'destination'}}} as unknown as EventWithRelations;
  const data=eventJsonLd(event);expect(data['@type']).toBe('WebPage');expect(data.location).toBeUndefined();
});
