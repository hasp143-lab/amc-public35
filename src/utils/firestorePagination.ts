/**
 * Safe pagination and silent-truncation detection helpers for Firestore queries.
 * Ensures large collections never silently drop records when approaching query caps.
 */

export interface TruncationAssessment {
  collectionName: string;
  returnedCount: number;
  limitCap: number;
  potentiallyTruncated: boolean;
  warningSi?: string;
  warningEn?: string;
}

export function assessQueryTruncation(
  collectionName: string,
  returnedCount: number,
  limitCap: number
): TruncationAssessment {
  const potentiallyTruncated = limitCap > 0 && returnedCount >= limitCap;
  return {
    collectionName,
    returnedCount,
    limitCap,
    potentiallyTruncated,
    ...(potentiallyTruncated
      ? {
          warningSi: `${collectionName} දත්ත ගොනුවේ වාර්තා ${limitCap} සීමාවට ළඟා වී ඇත. ඇතැම් වාර්තා නොපෙන්විය හැකිය.`,
          warningEn: `${collectionName} reached the query limit of ${limitCap} records. Some older records may not be displayed.`,
        }
      : {}),
  };
}
