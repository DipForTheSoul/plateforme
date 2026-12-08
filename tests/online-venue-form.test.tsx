import {render,screen,fireEvent} from '@testing-library/react';
import {NextIntlClientProvider} from 'next-intl';
import {it,expect,vi} from 'vitest';
import {VenueForm} from '@/app/[locale]/admin/lieux/nouveau/VenueForm';
import fr from '@/messages/fr.json';
import type {Venue} from '@/types/database';
vi.mock('@/i18n/navigation',()=>({useRouter:()=>({push:vi.fn()})}));
vi.mock('@/app/actions/venues',()=>({createVenue:vi.fn()}));
it('préserve le caractère en ligne lors de la réédition admin, sans adresse ni annuaire physique',()=>{
  const venue={id:'online-qa',name:'Online',address:'Online',country:'CH',contact:{},is_public:true} as Venue;
  const {container}=render(<NextIntlClientProvider locale="fr" messages={fr}><VenueForm venue={venue} draftOwner="online-edit-qa"/></NextIntlClientProvider>);
  expect(screen.getByRole('checkbox',{name:'En ligne'})).toBeChecked();
  expect(container.querySelector('input[name="address"]')).toHaveAttribute('type','hidden');
  expect(container.querySelector('select[name="is_public"]')).toBeDisabled();
  const fd=new FormData(container.querySelector('form')!);expect(fd.get('location_precision')).toBe('online');expect(fd.get('address')).toBe('');
});
it('permet de choisir en ligne dans la création admin sans inventer une adresse',()=>{
 const {container}=render(<NextIntlClientProvider locale="fr" messages={fr}><VenueForm draftOwner="online-create-qa"/></NextIntlClientProvider>);
 fireEvent.click(screen.getByRole('checkbox',{name:'En ligne'}));
 const fd=new FormData(container.querySelector('form')!);expect(fd.get('location_precision')).toBe('online');expect(fd.get('address')).toBe('');
});
