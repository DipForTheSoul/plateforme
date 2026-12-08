import {it,expect} from 'vitest';
import {eventJsonLd} from '@/lib/seo';
import {formatEventSchedule} from '@/lib/event-display';
import {groupEventSeries} from '@/lib/event-series';
import {hasPublicationVenue,isOnlineVenue,isVenuePublished} from '@/lib/venue-publication';
import type {EventWithRelations,Venue} from '@/types/database';
const online={name:'Online',address:'Online',country:'CH',contact:{},is_public:true} as Venue;
const event={id:'one',title:'Coaching',slug:'coaching',start_date:null,end_date:null,status:'approved',languages:['fr'],images:[],venue:online} as unknown as EventWithRelations;
it('reconnaît le lieu Online historique sans le présenter comme un lieu physique',()=>{
  expect(isOnlineVenue(online)).toBe(true);expect(hasPublicationVenue(online)).toBe(true);expect(isVenuePublished(online)).toBe(false);
  expect(hasPublicationVenue({name:'Coaching',address:'',contact:{location_precision:'online'}})).toBe(true);
  expect(hasPublicationVenue({name:'Salle',address:''})).toBe(false);
});
it.each([['fr','Sur rendez-vous'],['de','Nach Vereinbarung'],['en','By appointment']] as const)('affiche une offre sans date en %s', (locale,label)=>{
  expect(formatEventSchedule(null,null,locale)).toBe(label);
});
it('ne transmet ni fausse date ni adresse Online comme événement physique à Google',()=>{
  const ld=eventJsonLd(event);expect(ld['@type']).toBe('WebPage');expect(ld.startDate).toBeUndefined();expect(ld.location).toBeUndefined();
});
it('garde les offres sur rendez-vous dans le catalogue après les dates fixes',()=>{
  const scheduled={...event,id:'two',start_date:'2027-01-01T10:00:00Z'};
  const result=groupEventSeries([event,scheduled],undefined,Date.parse('2026-12-08T00:00:00Z'));
  expect(result.map(e=>e.id)).toEqual(['two','one']);expect(result[1].start_date).toBeNull();
});
