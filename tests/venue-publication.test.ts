import {it,expect} from 'vitest';
import {isVenuePublished} from '@/lib/venue-publication';
it('ne confond pas validation de l’adresse et publication de la fiche',()=>{
  expect(isVenuePublished({review_status:'approved',is_public:false})).toBe(false);
  expect(isVenuePublished({review_status:'pending',is_public:true})).toBe(false);
  expect(isVenuePublished({review_status:'approved',is_public:true})).toBe(true);
  expect(isVenuePublished({review_status:'approved'})).toBe(true);
});

it('accepte une destination identifiée avec pays sans assouplir les lieux précis',async()=>{
 const {hasPublicationVenue}=await import('@/lib/venue-publication');
 expect(hasPublicationVenue({name:'Vietnam',address:'',country:'VN',contact:{location_precision:'destination'}})).toBe(true);
 expect(hasPublicationVenue({name:'Vietnam',address:'',country:'',contact:{location_precision:'destination'}})).toBe(false);
 expect(hasPublicationVenue({name:'Salle',address:'',country:'CH'})).toBe(false);
});
