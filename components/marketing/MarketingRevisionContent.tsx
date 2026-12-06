'use client';
import type { MarketingContent } from '@/lib/marketingApi';
import styles from './MarketingWorkspace.module.css';
import EmailText from './EmailText';
export default function MarketingRevisionContent({content,emailOnly=false,privateContact=false,internalOnly=false,es=false}:{content:MarketingContent;emailOnly?:boolean;privateContact?:boolean;internalOnly?:boolean;es?:boolean}) {
  const email=content.email;
  if(emailOnly)return <section id="marketing-email"><h3>{es?'Correo · borrador':'Email · draft'}</h3>{email?.subject&&<strong>{email.subject}</strong>}
    {email?.body&&<div className={styles.email} data-marketing-email><EmailText text={email.body}/></div>}
    {email?.html&&<details><summary>{es?'Código HTML':'HTML source'}</summary><pre className={styles.email}>{email.html}</pre></details>}
    {content.internal_only&&content.email_text&&<details><summary>{es?'Correo original':'Original email text'}</summary><pre className={styles.email}><EmailText text={content.email_text}/></pre></details>}
    {!email?.body&&!email?.html&&<p>{es?'No consta el contenido del correo en esta revisión.':'No email content recorded on this revision.'}</p>}</section>;
  if(internalOnly || content.internal_only)return <>
    <section><h3>{es?'Destinatario':'Recipient'}</h3><p>{content.contact&&'email_status' in content.contact&&content.contact.email_status==='verified'
      ? (es?'Estado del correo en Apollo: verificado. No autorizado para contacto comercial.':'Apollo email status: verified. Not cleared for outreach.')
      : (es?'No autorizado para contacto comercial.':'Not cleared for outreach.')}</p>
      <dl className={styles.facts}>{[
        [es?'Nombre observado':'Observed name',content.contact?.display_name],
        [es?'Cargo observado':'Observed role',content.contact?.decision_role],
        [es?'Fecha de observación':'Observed at',content.contact?.observed_at],
        [es?'Fecha de verificación registrada':'Recorded verification date',content.contact?.verified_at]
      ].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value||(es?'No consta':'Not recorded')}</dd></div>)}</dl></section>
    {'stage_receipts' in content&&<section><h3>{es?'Fuente del agente':'Agent source'}</h3>
      <p>{content.evidence.fact}</p><p>{content.evidence.url}</p><small>{content.evidence.retrieved_at}</small>
      <details><summary>{es?'Plantilla y comprobantes SHA-256':'Template and receipt hashes'}</summary>
        <dl className={styles.facts}>{Object.entries({[es?'Plantilla':'Template']:content.template_sha256,Playbook:content.playbook_sha256,...content.stage_receipts}).map(([label,value])=><div key={label}><dt>{label}</dt><dd><code>{value}</code></dd></div>)}</dl></details></section>}
  </>;
  return <>
    <section><h3>Company & contact evidence</h3><dl className={styles.facts}>
      <div><dt>Company</dt><dd>{content.company.name} · {content.company.domain}</dd></div>
      <div><dt>Lead / sector</dt><dd>{content.lead_id} · {content.sector}</dd></div>
      <div><dt>Contact</dt><dd>{[content.contact?.display_name,content.contact?.decision_role].filter(Boolean).join(' · ')||'Unavailable'}</dd></div>
      {privateContact&&<div><dt>Contact reference</dt><dd>{content.contact?.recipient_ref||'Unavailable'}</dd></div>}
      <div><dt>Verification recorded</dt><dd>{content.contact?.verified_at||'Not verified on this revision'}</dd></div>
      <div><dt>Contact gates</dt><dd>{[['Affiliation',content.contact?.affiliation_verified],['Decision role',content.contact?.decision_role_verified],['Suppression',content.contact?.suppression_clear],['Duplicates',content.contact?.dedupe_clear]].map(([name,pass])=><span className={styles.gate} key={String(name)}>{name}: {pass===true ? 'recorded clear':'not verified clear'}</span>)}</dd></div>
      <div><dt>Commercial stage</dt><dd>{content.commercial_stage}</dd></div>
      <div><dt>Proposal type</dt><dd>{content.proposal_type}</dd></div>
    </dl><p>Contact and execution assertions are attributed to the authenticated pipeline. {content.synthetic_fixture ? 'This record uses synthetic test data.' : 'Review the supporting evidence before any commercial use.'}</p></section>
    {content.original_initial && <section><h3>Original INITIAL reference</h3><p>{content.original_initial.proposal_id} · revision {content.original_initial.revision}</p><code>{content.original_initial.content_sha256}</code><h4>Follow-up basis</h4><p>{content.follow_up_evidence?.kind} · {content.follow_up_evidence?.source_ref} · {content.follow_up_evidence?.observed_at}</p></section>}
    <section><h3>Research & evidence</h3>{content.evidence.map(e=><div key={e.source_id} className={styles.evidence}><strong>{e.source_id}</strong><p>{e.fact}</p><p>{e.url}</p><small>Retrieved {e.retrieved_at}</small></div>)}</section>
    <section><h3>Templates & review binding</h3><dl className={styles.facts}>{Object.entries({'Template manifest':content.templates.manifest_sha256,Playbook:content.templates.playbook_sha256,'Review packet':content.packet_sha256,'Review manifest':content.review_manifest_sha256,'Contact evidence':content.contact?.verification_evidence_sha256}).map(([key,value])=><div key={key}><dt>{key} SHA-256</dt><dd><code>{value||'Unavailable'}</code></dd></div>)}</dl><details><summary>Template asset versions</summary><ul>{content.templates.assets.map(a=><li key={a.id}>{a.id}<br/><code>{a.sha256}</code></li>)}</ul></details></section>
    <section><h3>Execution history</h3><ol>{content.stage_history.map(s=><li key={s.stage}><strong>{s.stage} · {s.actor}</strong><details><summary>Immutable receipt references</summary><p>Receipt: {s.receipt_sha256}</p><p>Input: {s.input_sha256}</p><p>Output: {s.output_sha256}</p></details></li>)}</ol></section>
  </>;
}
