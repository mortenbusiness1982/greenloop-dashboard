'use client';
// When a proposal was generated, to the minute: «6 dic · 17:31» (today: «Hoy · 17:31»), as a quiet chip.
import {Clock} from 'lucide-react';
export function whenLabel(iso:string|null|undefined,es:boolean){
  if(!iso)return '';const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';
  const loc=es?'es-ES':'en-GB',t=d.toLocaleTimeString(loc,{hour:'2-digit',minute:'2-digit'});
  const today=new Date().toDateString()===d.toDateString();
  const day=today?(es?'Hoy':'Today'):d.toLocaleDateString(loc,{day:'numeric',month:'short',...(d.getFullYear()!==new Date().getFullYear()?{year:'numeric'}:{})}).replace('.','');
  return `${day} · ${t}`;
}
export default function WhenChip({iso,es}:{iso:string|null|undefined;es:boolean}){
  const label=whenLabel(iso,es);if(!label)return null;
  return <time dateTime={iso||undefined} title={new Date(iso as string).toLocaleString(es?'es-ES':'en-GB')} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--gl-hairline)] bg-white px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--gl-ink-muted)]">
    <Clock size={11} aria-hidden="true"/>{label}</time>;
}
