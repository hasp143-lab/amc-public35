import type { AgreementAmendment, AgreementRecord, AgreementStatus } from '../types/agreement';

/**
 * Derives the effective lifecycle status of an agreement WITHOUT mutating the
 * immutable signed original document in Firestore.
 *
 * Background: firestore.rules enforces that signed agreements remain immutable
 * (only draft -> signed updates are permitted), while amendments are append-only
 * records in agreementAmendments. This helper surfaces 'amended' accurately in
 * UI/reports whenever append-only amendments exist for a signed agreement.
 */
export function getEffectiveAgreementStatus(
  agreement: Pick<AgreementRecord, 'id' | 'status' | 'amendments'>,
  allAmendments: Array<Pick<AgreementAmendment, 'agreementId'>> = []
): AgreementStatus {
  if (agreement.status === 'terminated') return 'terminated';
  if (agreement.status === 'amended') return 'amended';

  if (agreement.status === 'signed') {
    const hasEmbedded = Array.isArray(agreement.amendments) && agreement.amendments.length > 0;
    const hasLinked = allAmendments.some((amd) => amd.agreementId === agreement.id);
    if (hasEmbedded || hasLinked) {
      return 'amended';
    }
  }

  return agreement.status;
}

export function getAgreementStatusLabel(status: AgreementStatus, lang: 'si' | 'en'): string {
  switch (status) {
    case 'draft':
      return lang === 'si' ? 'කෙටුම්පත (Draft)' : 'Draft';
    case 'signed':
      return lang === 'si' ? 'අත්සන් කරන ලදී' : 'Signed';
    case 'amended':
      return lang === 'si' ? 'සංශෝධිතයි' : 'Amended';
    case 'terminated':
      return lang === 'si' ? 'අවසන් කරන ලදී' : 'Terminated';
  }
}
