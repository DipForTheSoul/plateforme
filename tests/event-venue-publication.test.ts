import {beforeEach, expect, it, vi} from 'vitest';
import {adminCreateEvent} from '@/app/actions/events';
import {moderateEvent} from '@/app/actions/admin';
const state=vi.hoisted(()=>({
  venue:{name:'Salle',address:'Rue 1'} as {name:string;address:string}|null,
  dates:[{venue:{name:'Salle',address:'Rue 1'}}] as {venue:{name:string;address:string}|null}[],
  readError:false,rpc:vi.fn(),update:vi.fn(),email:vi.fn(),tag:vi.fn(),
}));
vi.mock('@/lib/auth',()=>({getCurrentProfile:async()=>({role:'admin'}),getCurrentPractitioner:async()=>null}));
vi.mock('next/cache',()=>({revalidatePath:vi.fn(),updateTag:state.tag}));
vi.mock('next/navigation',()=>({redirect:(url:string)=>{throw new Error('REDIRECT '+url);}}));
vi.mock('@/lib/email',()=>({sendEmail:state.email}));
vi.mock('@/lib/practitioner-private',()=>({getPrivateContactEmail:async()=>undefined}));
vi.mock('@/lib/supabase/server',()=>({createClient:async()=>({
  rpc:state.rpc,from:(table:string)=>({
    select:()=>table==='venues'?{eq:()=>({maybeSingle:async()=>({data:state.venue,error:state.readError?{}:null})})}:{
      eq:()=>({single:async()=>({data:{id:'10000000-0000-4000-8000-000000000001',title:'Atelier',slug:'atelier',practitioner:null}})}),
      or:async()=>({data:state.dates,error:state.readError?{}:null}),
    },
    update:state.update,
  }),
})}));
beforeEach(()=>{
  state.venue={name:'Salle',address:'Rue 1'};state.dates=[{venue:state.venue}];state.readError=false;
  state.rpc.mockReset().mockResolvedValue({data:{id:'new',updated_at:'version',occurrences:[]},error:null});
  state.update.mockReset().mockReturnValue({or:()=>({select:async()=>({data:[{id:'one'}],error:null})})});
  state.email.mockClear();state.tag.mockClear();
});
function form(){const fd=new FormData();for(const [k,v]of Object.entries({locale:'fr',owner_practitioner_id:'20000000-0000-4000-8000-000000000001',title:'Atelier',description:'Description suffisamment longue pour cet atelier.',category_ids:'30000000-0000-4000-8000-000000000001',start_date:'2027-01-10T12:00',languages:'fr',price_mode:'free',venue_id:'40000000-0000-4000-8000-000000000001'}))fd.set(k,v);return fd;}
it('refuse la création sans lieu même sans validation du navigateur, sans écriture ni débit',async()=>{
  const fd=form();fd.delete('venue_id');const result=await adminCreateEvent({},fd);
  expect(result.fieldErrors?.venue_id).toMatch(/lieu/);expect(state.rpc).not.toHaveBeenCalled();expect(state.tag).not.toHaveBeenCalled();
});
it.each([null,{name:'Salle',address:'   '}])('refuse un identifiant sans lieu complet en base : %j',async venue=>{
  state.venue=venue;expect(await adminCreateEvent({},form())).toHaveProperty('fieldErrors.venue_id');expect(state.rpc).not.toHaveBeenCalled();
});
it('autorise la sauvegarde avec un lieu existant complet',async()=>{
  expect(await adminCreateEvent({},form())).toHaveProperty('success');expect(state.rpc).toHaveBeenCalledOnce();
});
it('ne publie aucune date si une occurrence de la série manque de lieu',async()=>{
  state.dates.push({venue:null});const fd=form();fd.set('event_id','10000000-0000-4000-8000-000000000001');fd.set('decision','approved');
  await expect(moderateEvent(fd)).rejects.toThrow('venue=required');expect(state.update).not.toHaveBeenCalled();expect(state.email).not.toHaveBeenCalled();
});
it('bloque aussi la publication si la vérification des lieux échoue',async()=>{
  state.readError=true;const fd=form();fd.set('event_id','10000000-0000-4000-8000-000000000001');fd.set('decision','approved');
  await expect(moderateEvent(fd)).rejects.toThrow('venue=required');expect(state.update).not.toHaveBeenCalled();
});
it.each(['approved','rejected'])('préserve la décision %s quand les lieux sont complets',async decision=>{
  const fd=form();fd.set('event_id','10000000-0000-4000-8000-000000000001');fd.set('decision',decision);
  await moderateEvent(fd);expect(state.update).toHaveBeenCalledWith(expect.objectContaining({status:decision}));
});
it('permet de dépublier une ancienne fiche sans lieu',async()=>{
  state.dates=[{venue:null}];const fd=form();fd.set('event_id','10000000-0000-4000-8000-000000000001');fd.set('decision','rejected');
  await moderateEvent(fd);expect(state.update).toHaveBeenCalled();
});
