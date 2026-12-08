import {render,screen,fireEvent} from '@testing-library/react';
import {NextIntlClientProvider} from 'next-intl';
import {it,expect} from 'vitest';
import {CountrySelect} from '@/components/forms/CountrySelect';
import {countryDisplayName} from '@/lib/countries';
it.each([['fr','Égypte'],['de','Ägypten'],['en','Egypt']])('propose le nom du pays en %s et conserve le code ISO pour le stockage', (locale,label)=>{
 const {container}=render(<NextIntlClientProvider locale={locale} messages={{}}><form><label htmlFor="country">Country</label><CountrySelect id="country" defaultValue=""/></form></NextIntlClientProvider>);
 const select=screen.getByRole('combobox',{name:'Country'});expect(select).toBeRequired();expect(select).toHaveValue('');
 fireEvent.change(select,{target:{value:'EG'}});expect(screen.getByRole('option',{name:label})).toHaveProperty('selected',true);
 expect(new FormData(container.querySelector('form')!).get('country')).toBe('EG');expect(countryDisplayName('EG',locale)).toBe(label);
});
it('affiche les pays des voyages et conserve un code inconnu sans inventer de pays',()=>{
 expect(countryDisplayName('VN')).toMatch(/Vi[êe]t ?Nam/i);expect(countryDisplayName('US')).toBe('États-Unis');expect(countryDisplayName('XX')).toBe('XX');
});
