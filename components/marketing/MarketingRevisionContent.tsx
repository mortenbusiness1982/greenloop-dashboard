'use client';
import type { MarketingContent } from '@/lib/marketingApi';
import styles from './MarketingWorkspace.module.css';
export default function MarketingRevisionContent({content,emailOnly=false,privateContact=false}:{content:MarketingContent;emailOnly?:boolean;privateContact?:boolean}) {
  if(emailOnly)return <section lang="es" id="marketing-email"><h3>Email · draft</h3><strong>{content.email.subject}</strong>
    <p className={styles.email} data-marketing-email>{content.email.body}</p>
    <details><summary>HTML source</summary><pre className={styles.email}>{content.email.html}</pre></details></section>;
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
