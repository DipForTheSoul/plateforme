import {it,expect,vi} from 'vitest';
const state=vi.hoisted(()=>({rows:[{id:'private-destination',name:'Rotes Meer',is_public:false,review_status:'pending'}]}));
const authenticated=vi.hoisted(()=>vi.fn());
vi.mock('@/lib/supabase/server',()=>({createClient:authenticated}));
import {getEventFormVenues} from '@/lib/event-form-venues';
it('charge les lieux avec les droits connectés et conserve les destinations privées en attente',async()=>{
 const q={select:vi.fn(()=>q),order:vi.fn(()=>q),range:vi.fn(async()=>({data:state.rows,error:null}))};
 authenticated.mockResolvedValue({from:vi.fn(()=>q)});
 expect(await getEventFormVenues()).toEqual(state.rows);
 expect(authenticated).toHaveBeenCalledOnce();
 expect(q.select).toHaveBeenCalledWith('*');
});
