// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { parseEventForm, occurrenceSchedule } from '@/lib/event-input';

let db: PGlite;
const user = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const admin = '10000000-0000-4000-8000-000000000003';
const practitioner = '20000000-0000-4000-8000-000000000001';
const category = '30000000-0000-4000-8000-000000000001';
const sql = (name: string) => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), 'utf8');
const actor = (id: string) => db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
function input(changes: Record<string,string> = {}) {
  const fd = new FormData();
  Object.entries({title:'Love Lounge',description:'Une description suffisamment longue pour cette expérience.',category_ids:category,start_date:'2026-10-09T11:00',languages:'fr',price_mode:'flexible',recurrence:'weekly',recurrence_count:'4', ...changes}).forEach(([k,v])=>fd.set(k,v));
  const parsed = parseEventForm(fd);
  if (!parsed.success) throw parsed.error;
  return {...parsed.data, occurrences:occurrenceSchedule(parsed.data)};
}
async function save(data = input(), id: string | null = null, submission: string | null = null, version: string | null = null) {
  const result = await db.query<{value:{id:string;replayed:boolean;updated_at:string}}>('select public.save_event_transaction($1::jsonb,$2::uuid,$3::uuid,$4::uuid,$5::timestamptz) as value', [JSON.stringify(data),id,practitioner,submission,version]);
  return result.rows[0].value;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
  // PGlite is PostgreSQL; only the PostGIS column/index and trigram index are omitted.
  // No geospatial behavior is claimed by these transaction/authorization tests.
  await db.exec(sql('0002_schema.sql').replace(/  location geography[\s\S]*?  \) stored,\n/, '').replace(/^create index venues_location_idx.*;$/m,'').replace(/^create index events_title_trgm_idx.*;$/m,''));
  await db.exec(sql('0003_rls.sql'));
  const creditFunctions = sql('0004_functions.sql');
  await db.exec(creditFunctions.slice(creditFunctions.indexOf('create or replace function public.add_credits')));
  for (const name of ['0006_fix_credit_consumption.sql','0007_admin_refinements.sql','0008_reviews.sql','0009_experience_details_and_feature.sql','0010_fix_feature_credit_flag.sql','0011_remove_self_service_feature.sql','0012_multi_universe.sql','0013_v2_fields.sql','0014_contact_messages.sql','0015_enforce_rls_all_tables.sql','0016_security_hardening.sql','20260907165243_audit_atomic_events.sql']) await db.exec(sql(name));
  await db.query('insert into auth.users(id,email) values ($1,\'one@example.test\'),($2,\'two@example.test\'),($3,\'admin@example.test\')',[user,other,admin]);
  await db.query("insert into public.profiles(id,email,role) values ($1,'one@example.test','practitioner'),($2,'two@example.test','participant'),($3,'admin@example.test','admin')",[user,other,admin]);
  await db.query("insert into public.practitioners(id,user_id,name,slug,credits,status) values($1,$2,'Test','test',20,'approved')",[practitioner,user]);
  await db.query("insert into public.categories(id,name,slug) values($1,'Yoga','yoga')",[category]);
  await actor(user);
  await db.exec(sql('20260907172118_audit_manual_credits.sql'));
  await db.exec(sql('20260907180725_audit_series_root_deletion.sql'));
  await db.exec(sql('20260907181707_audit_admin_bootstrap.sql'));
  await db.exec(sql('20260908170656_client_external_event_link.sql'));
  await db.exec(sql('20260909145000_venue_event_review.sql'));
  await db.exec(sql('20260909174000_event_price_mode.sql'));
  await db.exec(sql('20260922120000_description_formatting_allowance.sql'));
  await db.exec(sql('20260910090000_venue_directory_publication.sql'));
  // Supabase grants API roles table access, then RLS restricts individual rows.
  await db.exec('grant usage on schema public,auth to anon,authenticated; grant all on all tables in schema public to anon,authenticated;');
}, 30000);
afterAll(async()=>{ await db?.close(); });

describe('Transactions réelles PostgreSQL — publication et crédits', () => {
  it('conserve une description publiée et accepte son formatage au-delà de 8 000 caractères bruts', async () => {
    await actor(admin);
    const original = await save(input({description:'Texte publié et déjà validé pour cette expérience.'}));
    const before = await db.query<{description:string;status:string}>('select description,status from events where id=$1',[original.id]);
    expect(before.rows[0]).toEqual({description:'Texte publié et déjà validé pour cette expérience.',status:'approved'});
    await db.exec(sql('20260922120000_description_formatting_allowance.sql'));
    expect((await db.query('select description,status from events where id=$1',[original.id])).rows[0]).toEqual(before.rows[0]);
    const formatted = `**${'a'.repeat(7999)}**`;
    await save(input({description:formatted}),original.id);
    const after = await db.query<{description:string;status:string}>('select description,status from events where id=$1',[original.id]);
    expect(after.rows[0]).toEqual({description:formatted,status:'approved'});
    await expect(save({...input(),description:'a'.repeat(16001)},original.id)).rejects.toThrow('Formulaire invalide');
    expect((await db.query<{description:string}>('select description from events where id=$1',[original.id])).rows[0].description).toBe(formatted);
    await actor(user);
  });
  it('propage les trois modes tarifaires sans crédit supplémentaire et refuse une incohérence SQL', async () => {
    await actor(admin);
    const first=await save(input({price_mode:'fixed',price:'79'}));
    const rows=()=>db.query<{price_mode:string;price:string}>('select price_mode,price from events where id=$1 or parent_event_id=$1',[first.id]);
    expect((await rows()).rows).toHaveLength(4);
    expect((await rows()).rows.every(r=>r.price_mode==='fixed' && Number(r.price)===79)).toBe(true);
    for(const mode of ['free','flexible']){
      await save(input({price_mode:mode}),first.id);
      expect((await rows()).rows.every(r=>r.price_mode===mode && Number(r.price)===0)).toBe(true);
    }
    await expect(save({...input({price_mode:'fixed',price:'79'}),price:0},first.id)).rejects.toThrow('Tarif invalide');
    await actor(user);await db.exec('set role authenticated');
    try{
      await db.query("update events set price_mode='free' where id=$1",[first.id]);
      expect((await db.query('select status from events where id=$1',[first.id])).rows[0]).toEqual({status:'pending'});
    }finally{await db.exec('reset role');await actor(user);}
  });
  it('garde le lieu privé puis le valide dans la transaction de validation de l’événement', async () => {
    await actor(user); await db.exec('set role authenticated');
    let venueId: string;
    try {
      const result = await db.query<{id:string;review_status:string}>("insert into venues(name,address,created_by,review_status) values ('Lieu manuel QA','Adresse QA à vérifier',$1,'approved') returning id,review_status",[user]);
      venueId = result.rows[0].id; expect(result.rows[0].review_status).toBe('pending');
    } finally {await db.exec('reset role');}
    await actor(other);await db.exec('set role authenticated');
    try {expect((await db.query('select id from venues where id=$1',[venueId])).rows).toHaveLength(0);}
    finally {await db.exec('reset role');}
    await actor(user);
    // Create as admin only to avoid consuming the balances used by existing tests;
    // use a pending event to exercise the real later moderation UPDATE.
    await actor(admin); const event = await save(input({venue_id:venueId}));
    await db.query("update events set status='pending' where id=$1",[event.id]);
    await db.query("update venues set review_status='pending' where id=$1",[venueId]);
    await db.exec('set role anon');
    try {await actor('');expect((await db.query('select id from venues where id=$1',[venueId])).rows).toHaveLength(0);}
    finally {await db.exec('reset role');}
    await actor(admin); await db.exec('set role authenticated');
    try {await db.query("update events set status='approved' where id=$1",[event.id]);}
    finally {await db.exec('reset role');}
    await actor('');await db.exec('set role anon');
    try {expect((await db.query('select review_status,is_public,lat,lng from venues where id=$1',[venueId])).rows).toEqual([{review_status:'approved',is_public:false,lat:null,lng:null}]);}
    finally {await db.exec('reset role'); await actor(user);}
    await actor(admin);await db.exec('set role authenticated');
    try {await db.query('update venues set is_public=true where id=$1',[venueId]);}
    finally {await db.exec('reset role');}
    expect((await db.query('select is_public from venues where id=$1',[venueId])).rows[0]).toEqual({is_public:true});
    await actor(user);await db.exec('set role authenticated');
    try {await db.query('update venues set is_public=true where id=$1',[venueId]);}
    finally {await db.exec('reset role');}
    expect((await db.query('select is_public from venues where id=$1',[venueId])).rows[0]).toEqual({is_public:false});
  });
  it('rejette un lien dangereux dans la transaction et modère une modification directe du lien', async()=>{
    await actor(admin);
    const first=await save(input({external_url:'example.ch'}));
    const malformed={...input(),external_url:'javascript:alert(1)'};
    await expect(save(malformed,first.id)).rejects.toThrow('events_external_url_check');
    expect((await db.query('select external_url from events where id=$1',[first.id])).rows[0]).toEqual({external_url:'https://example.ch/'});
    await actor(user);await db.exec('set role authenticated');
    try {
      await db.query("update events set external_url='https://example.ch/new' where id=$1",[first.id]);
      expect((await db.query('select status from events where id=$1',[first.id])).rows[0]).toEqual({status:'pending'});
    } finally {await db.exec('reset role');}
  });
  it('sauvegarde, modifie et efface le lien externe sur toutes les dates', async()=>{
    await actor(admin);
    const first=await save(input({external_url:'www.example.ch/inscription'}));
    const links=()=>db.query<{external_url:string|null}>('select external_url from events where id=$1 or parent_event_id=$1',[first.id]);
    expect((await links()).rows).toEqual(Array(4).fill({external_url:'https://www.example.ch/inscription'}));
    await save(input({external_url:'example.ch/document'}),first.id);
    expect((await links()).rows.every(x=>x.external_url==='https://example.ch/document')).toBe(true);
    await save(input({external_url:''}),first.id);
    expect((await links()).rows.every(x=>x.external_url===null)).toBe(true);
    await actor(user);
  });
  it('crée quatre dates avec un seul crédit, tous les univers, et la même heure suisse après changement d’heure', async()=>{
    const saved = await save();
    const rows = await db.query<{time:string}>("select to_char(start_date at time zone 'Europe/Zurich','HH24:MI') as time from events where id=$1 or parent_event_id=$1",[saved.id]);
    expect(rows.rows).toHaveLength(4);
    expect(rows.rows.every(r=>r.time==='11:00')).toBe(true);
    expect((await db.query('select credits from practitioners where id=$1',[practitioner])).rows[0]).toEqual({credits:19});
    expect((await db.query('select * from event_categories where event_id in (select id from events where id=$1 or parent_event_id=$1)',[saved.id])).rows).toHaveLength(4);
  });
  it('annule le débit et toutes les lignes si la création échoue', async()=>{
    const before=(await db.query('select credits from practitioners where id=$1',[practitioner])).rows[0];
    const data=input(); data.category_ids=['90000000-0000-4000-8000-000000000001'];
    await expect(save(data)).rejects.toThrow();
    expect((await db.query('select credits from practitioners where id=$1',[practitioner])).rows[0]).toEqual(before);
  });
  it('ne débite pas deux fois après nouvelle tentative du même dépôt',async()=>{
    const request='40000000-0000-4000-8000-000000000001';
    const first=await save(input(),null,request);
    const second=await save(input(),null,request);
    expect(second.id).toBe(first.id); expect(second.replayed).toBe(true);
  });
  it('permet de changer la répétition après publication et conserve les URL des dates existantes',async()=>{
    await actor(admin);
    const first=await save(input());
    const children=await db.query<{id:string}>('select id from events where parent_event_id=$1 order by start_date',[first.id]);
    await save(input({recurrence:'biweekly',recurrence_count:'5'}),first.id);
    const edited=await db.query<{id:string}>('select id from events where parent_event_id=$1 order by start_date',[first.id]);
    expect(edited.rows).toHaveLength(4); expect(edited.rows.slice(0,3)).toEqual(children.rows);
    await actor(user);
  });
  it('conserve les dates libres et ne ressuscite pas une date supprimée',async()=>{
    await actor(admin);
    const first=await save(input());
    const children=await db.query<{id:string}>('select id from events where parent_event_id=$1 order by start_date',[first.id]);
    await db.query('select public.remove_event_occurrence($1,$2)',[children.rows[0].id,first.id]);
    expect((await db.query('select recurrence from events where id=$1',[first.id])).rows[0]).toEqual({recurrence:'custom'});
    const data=input(); data.recurrence='custom'; data.recurrence_count=null;
    data.occurrences=data.occurrences.slice(1);
    await save(data,first.id);
    expect((await db.query('select id from events where id=$1',[children.rows[0].id])).rows).toHaveLength(0);
    await actor(user);
  });
  it('renvoie en validation une expérience publiée modifiée par le praticien',async()=>{
    await actor(admin); const first=await save(input()); await actor(user);
    await save(input({title:'Titre modifié'}),first.id);
    expect((await db.query('select distinct status from events where id=$1 or parent_event_id=$1',[first.id])).rows).toEqual([{status:'pending'}]);
  });
  it('supprime uniquement la première date et conserve les identifiants des trois autres, sans débit',async()=>{
    await actor(user);const first=await save();
    const children=(await db.query<{id:string}>('select id from events where parent_event_id=$1 order by start_date',[first.id])).rows;
    const before=(await db.query('select credits from practitioners where id=$1',[practitioner])).rows;
    await db.exec('set role authenticated');
    try {const result=await db.query<{value:{parent_id:string}}>('select remove_event_occurrence($1,$1) as value',[first.id]);expect(result.rows[0].value.parent_id).toBe(children[0].id);}
    finally {await db.exec('reset role');}
    expect((await db.query('select id from events where id=$1',[first.id])).rows).toEqual([]);
    expect((await db.query('select id from events where id=$1 or parent_event_id=$1 order by start_date',[children[0].id])).rows).toEqual(children);
    expect((await db.query('select credits from practitioners where id=$1',[practitioner])).rows).toEqual(before);
  });
  it('refuse de réaffecter directement une date à une autre série',async()=>{
    await actor(user);const first=await save();const child=(await db.query<{id:string}>('select id from events where parent_event_id=$1 limit 1',[first.id])).rows[0].id;
    await db.exec('set role authenticated');
    try{await expect(db.query('update events set parent_event_id=null where id=$1',[child])).rejects.toThrow('série');}
    finally{await db.exec('reset role');}
  });
  it('ne dépublie pas une expérience lorsque seul le compteur de vues change',async()=>{
    await actor(admin); const first=await save(input()); await actor(user);
    await db.query('update events set view_count=view_count+1 where id=$1',[first.id]);
    expect((await db.query('select status from events where id=$1',[first.id])).rows[0]).toEqual({status:'approved'});
  });
  it('refuse l’écriture d’un autre utilisateur et l’accès anonyme',async()=>{
    const first=await save();
    await actor(other); await expect(save(input(),first.id)).rejects.toThrow('autorisée');
    await actor(''); await expect(save()).rejects.toThrow('Connexion'); await actor(user);
  });
  it('détecte une édition concurrente',async()=>{
    const first=await save();
    await expect(save(input(),first.id,null,'2000-01-01T00:00:00Z')).rejects.toThrow('modifiée');
  });
  it('bloque un dépôt à zéro crédit sans ligne partielle',async()=>{
    await actor(admin); await db.query('update practitioners set credits=0 where id=$1',[practitioner]); await actor(user);
    await expect(save()).rejects.toThrow('épuisé');
  });
  it('retire du solde réel sans le recalculer depuis un historique incomplet',async()=>{
    await actor(admin); await db.query('update practitioners set credits=20 where id=$1',[practitioner]);
    const request='60000000-0000-4000-8000-000000000001';
    await db.query('select public.adjust_credits_transaction($1,-3,$2)',[practitioner,request]);
    await db.query('select public.adjust_credits_transaction($1,-3,$2)',[practitioner,request]);
    expect((await db.query('select credits from practitioners where id=$1',[practitioner])).rows[0]).toEqual({credits:17});
  });
  it('ajoute un pack et un crédit comptable ensemble, sans doublon après relance',async()=>{
    await actor(admin); const request='60000000-0000-4000-8000-000000000002';
    await db.query('select public.adjust_credits_transaction($1,5,$2)',[practitioner,request]);
    await db.query('select public.adjust_credits_transaction($1,5,$2)',[practitioner,request]);
    expect((await db.query('select credits from practitioners where id=$1',[practitioner])).rows[0]).toEqual({credits:22});
    expect((await db.query('select credits_total from credit_packs where practitioner_id=$1',[practitioner])).rows).toEqual([{credits_total:5}]);
  });
  it('refuse un retrait supérieur au solde et une attribution par le praticien',async()=>{
    const request='60000000-0000-4000-8000-000000000003';
    await expect(db.query('select public.adjust_credits_transaction($1,-999,$2)',[practitioner,request])).rejects.toThrow('Solde insuffisant');
    await actor(user);await expect(db.query('select public.adjust_credits_transaction($1,999,$2)',[practitioner,request])).rejects.toThrow('administrateur');
  });
  it('RLS : un praticien peut déposer via la fonction, pas insérer gratuitement via REST',async()=>{
    await actor(user);await db.exec('set role authenticated');
    try{
      await expect(db.query("insert into events(title,slug,practitioner_id,category_id,start_date,status) values('Direct','direct',$1,$2,now(),'pending')",[practitioner,category])).rejects.toThrow('row-level security');
      expect((await save()).id).toBeTruthy();
    }finally{await db.exec('reset role');}
  });
  it('RLS : ni auto-promotion administrateur ni crédit arbitraire',async()=>{
    await actor(user);await db.exec('set role authenticated');
    try{
      await expect(db.query("update profiles set role='admin' where id=$1",[user])).rejects.toThrow('administrateur');
      await expect(db.query('update practitioners set credits=999 where id=$1',[practitioner])).rejects.toThrow('Crédits');
      await expect(db.query("select add_credits($1,999,'forged')",[practitioner])).rejects.toThrow('permission denied');
    }finally{await db.exec('reset role');}
  });
  it('RLS : un autre compte ne lit pas une soumission en attente',async()=>{
    await actor(user);const draft=await save();await actor(other);await db.exec('set role authenticated');
    try{expect((await db.query('select id from events where id=$1',[draft.id])).rows).toEqual([]);}
    finally{await db.exec('reset role');await actor(user);}
  });
});

describe('Packs — solde historique, consommation et expiration',()=>{
  beforeAll(async()=>{
    await actor(admin);
    await db.query('update practitioners set credits=7 where id=$1',[practitioner]);
    await db.query("insert into credit_packs(practitioner_id,credits_total,credits_remaining,expires_at,source) values($1,99,99,now()-interval '1 day','manual')",[practitioner]);
    await db.exec(sql('20260907181033_audit_pack_accounting.sql'));
  });
  it('préserve le solde historique sans inventer 99 crédits ni les expirer rétroactivement',async()=>{
    expect((await db.query('select get_credit_balance($1) as balance',[practitioner])).rows).toEqual([{balance:7}]);
    expect((await db.query('select credits_remaining,expires_at from credit_packs where practitioner_id=$1 and accounting_active',[practitioner])).rows).toEqual([{credits_remaining:7,expires_at:null}]);
  });
  it('crée un seul pack pour un paiement Stripe livré deux fois',async()=>{
    await db.query("select add_credits($1,5,'cs_test_pack_qa')",[practitioner]);
    await db.query("select add_credits($1,5,'cs_test_pack_qa')",[practitioner]);
    expect((await db.query('select get_credit_balance($1) as balance',[practitioner])).rows).toEqual([{balance:12}]);
    expect((await db.query("select credits_remaining from credit_packs where stripe_session_id='cs_test_pack_qa' and accounting_active")).rows).toEqual([{credits_remaining:5}]);
  });
  it('consomme le pack qui expire avant le solde historique sans échéance',async()=>{
    await actor(user);await save(input({recurrence:'',recurrence_count:''}));
    expect((await db.query("select credits_remaining from credit_packs where stripe_session_id='cs_test_pack_qa' and accounting_active")).rows).toEqual([{credits_remaining:4}]);
  });
  it('expire seulement les crédits inutilisés et ne les débite pas deux fois',async()=>{
    await actor(admin);await db.query("update credit_packs set expires_at=now()-interval '1 second' where stripe_session_id='cs_test_pack_qa'");
    expect((await db.query('select get_credit_balance($1) as balance',[practitioner])).rows).toEqual([{balance:7}]);
    await db.query('select get_credit_balance($1)',[practitioner]);
    expect((await db.query("select amount from credit_transactions where practitioner_id=$1 and type='expiration'",[practitioner])).rows).toEqual([{amount:-4}]);
  });
  it('applique un retrait manuel au restant des packs',async()=>{
    await db.query('select adjust_credits_transaction($1,-2,$2)',[practitioner,'70000000-0000-4000-8000-000000000001']);
    expect((await db.query('select get_credit_balance($1) as balance',[practitioner])).rows).toEqual([{balance:5}]);
    expect((await db.query('select sum(credits_remaining)::integer as remaining from credit_packs where practitioner_id=$1 and accounting_active',[practitioner])).rows).toEqual([{remaining:5}]);
  });
  it('interdit au praticien l’ancien débit hors transaction et les fonctions privées',async()=>{
    await actor(user);await db.exec('set role authenticated');
    try{
      await expect(db.query('select consume_credit()')).rejects.toThrow('permission denied');
      await expect(db.query('select private.sync_credit_balance($1)',[practitioner])).rejects.toThrow('permission denied');
    }finally{await db.exec('reset role');}
  });
});

describe('Offres sur rendez-vous — PostgreSQL réel',()=>{
  beforeAll(async()=>{await db.exec(sql('20261208064442_online_appointment_events.sql'));});
  it('enregistre sans date fictive, conserve cette absence à la modification et compte un seul dépôt',async()=>{
    await actor(user);
    const before=(await db.query<{credits:number}>('select credits from practitioners where id=$1',[practitioner])).rows[0].credits;
    const first=await save(input({on_request:'true',start_date:'',recurrence:''}));
    expect((await db.query('select start_date,end_date,recurrence from events where id=$1',[first.id])).rows[0]).toEqual({start_date:null,end_date:null,recurrence:null});
    await save(input({on_request:'true',title:'Coaching individuel sur rendez-vous'}),first.id);
    expect((await db.query('select start_date from events where id=$1',[first.id])).rows[0]).toEqual({start_date:null});
    expect((await db.query<{credits:number}>('select credits from practitioners where id=$1',[practitioner])).rows[0].credits).toBe(before-1);
  });
  it('refuse une date de fin ou une récurrence sans début, même par RPC directe',async()=>{
    await actor(admin);
    await expect(save({...input({recurrence:''}),start_date:null,end_date:'2027-01-01T10:00:00Z'})).rejects.toThrow('Formulaire invalide');
    await expect(save({...input(),start_date:null})).rejects.toThrow('Formulaire invalide');
  });
  it('ne supprime pas les occurrences existantes lors du passage accidentel sur rendez-vous',async()=>{
    await actor(admin);const series=await save(input());
    const rows=await db.query('select id,start_date from events where parent_event_id=$1 order by id',[series.id]);
    await expect(save(input({on_request:'true'}),series.id)).rejects.toThrow('Une série doit conserver ses dates');
    expect((await db.query('select id,start_date from events where parent_event_id=$1 order by id',[series.id])).rows).toEqual(rows.rows);
  });
});
