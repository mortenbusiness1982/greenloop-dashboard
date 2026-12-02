// Same CRM primitives as the Outreach queue; this module contains no data or actions.
export const primary = 'inline-flex min-h-11 items-center gap-2 rounded-lg bg-[var(--gl-green)] px-3 text-sm font-semibold text-white hover:bg-[var(--gl-green-deep)] disabled:opacity-50';
export const iconButton = 'flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--gl-hairline)] bg-[var(--gl-paper)] disabled:opacity-50';
export const control = 'w-full rounded-lg border border-[var(--gl-hairline)] bg-white px-3 py-2 text-sm text-[var(--gl-ink)]';
export const badge = 'w-fit shrink-0 rounded-full border border-[var(--gl-hairline)] bg-[var(--gl-card-cream)] px-2 py-1 text-[11px] font-semibold text-[var(--gl-ink-soft)]';
export const tab = (selected:boolean) => 'min-h-11 min-w-0 border-b-2 px-3 py-2 text-sm font-medium '+(selected?'border-[var(--gl-green)] text-[var(--gl-green-deep)]':'border-transparent text-[var(--gl-ink-muted)] hover:bg-[var(--gl-paper)]');
const messages:Record<string,string>={
  'Loading drafts...':'Cargando borradores…','Draft list unavailable.':'Lista de borradores no disponible.',
  'Checking stored draft...':'Verificando el borrador guardado…','Stored draft verified.':'Borrador guardado verificado.',
  'Stored draft could not be verified.':'No se pudo verificar el borrador guardado.',
  'Saving private draft...':'Guardando borrador privado…','Local preview. Nothing uploaded.':'Vista previa local. No se ha subido nada.',
  'Upload not verified. Check the stored draft before taking any other action.':'Carga sin verificar. Comprueba el borrador guardado antes de continuar.',
  'Select a JSON packet up to 3 MiB.':'Selecciona un archivo JSON de hasta 3 MiB.',
  'Invalid JSON packet.':'Archivo JSON no válido.','Unexpected packet fields.':'El archivo contiene campos inesperados.',
  'Invalid packet values.':'El archivo contiene valores no válidos.','Invalid email text.':'El texto del correo no es válido.',
  'Email SHA-256 mismatch.':'El SHA-256 del correo no coincide.','PDF SHA-256 mismatch.':'El SHA-256 del PDF no coincide.',
  'Invalid PDF encoding.':'La codificación del PDF no es válida.','Noncanonical PDF encoding.':'El PDF no tiene codificación canónica.',
  'Invalid or oversized PDF.':'El PDF no es válido o supera el tamaño máximo.',
};
export const draftMessage=(text:string,es:boolean)=>es?(messages[text]||'No se pudo verificar el archivo.'):text;
