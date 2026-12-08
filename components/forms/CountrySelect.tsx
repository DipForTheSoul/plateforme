"use client";
import {useLocale} from 'next-intl';
import {countryOptions} from '@/lib/countries';
export function CountrySelect({id,value,defaultValue,onChange,disabled=false}: {id:string;value?:string;defaultValue?:string;onChange?:(value:string)=>void;disabled?:boolean}) {
  const locale=useLocale();
  const placeholder=locale==='de'?'Land auswählen…':locale==='en'?'Choose a country…':'Choisissez un pays…';
  return <select id={id} name="country" required={!disabled} disabled={disabled} className="field" value={value} defaultValue={defaultValue} onChange={event=>onChange?.(event.target.value)}>
    <option value="">{placeholder}</option>
    {countryOptions(locale).map(({code,name})=><option key={code} value={code}>{name}</option>)}
  </select>;
}
