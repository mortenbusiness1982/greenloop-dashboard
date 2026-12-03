export const queueLabels = {
  drafted: ['Drafts', 'Borradores'],
  ready_to_send: ['Ready to send', 'Listos para enviar'],
  saved_for_later: ['Saved for later', 'Guardados para después'],
  disregarded: ['Disregarded drafts', 'Descartados'],
  deleted: ['Deleted items', 'Papelera'],
} as const;
export type FilingQueue = keyof typeof queueLabels;
export const filingQueues = Object.keys(queueLabels) as FilingQueue[];
export function isFilingQueue(value:unknown):value is FilingQueue {
  return typeof value === 'string' && Object.hasOwn(queueLabels, value);
}
export function validCampaign(value:unknown):value is string {
  return typeof value === 'string' && value.length <= 100 && !/[\p{Cc}\p{Cf}]/u.test(value);
}
