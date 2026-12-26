import { auth, firebaseProjectConfig } from '../firebase';

type FirestoreRestValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

interface FirestoreRestDoc {
  name: string;
  fields?: Record<string, FirestoreRestValue>;
}

const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseProjectConfig.projectId}/databases/${firebaseProjectConfig.firestoreDatabaseId}/documents`;

export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error) return false;
  const code = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code ?? '')
    : '';
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();
  return (
    code === 'unavailable' ||
    lower.includes('client is offline') ||
    lower.includes('could not reach cloud firestore backend') ||
    lower.includes('unavailable')
  );
}

export function decodeFirestoreValue(val: FirestoreRestValue): unknown {
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue;
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return (val.arrayValue?.values ?? []).map(decodeFirestoreValue);
  }
  if ('mapValue' in val) {
    return decodeFirestoreFields(val.mapValue?.fields);
  }
  return undefined;
}

export function decodeFirestoreFields(
  fields?: Record<string, FirestoreRestValue>
): Record<string, unknown> {
  if (!fields) return {};
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(fields)) {
    result[key] = decodeFirestoreValue(val);
  }
  return result;
}

export function encodeFirestoreValue(val: unknown): FirestoreRestValue {
  if (val === null) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.filter((item) => item !== undefined).map(encodeFirestoreValue),
      },
    };
  }
  if (typeof val === 'object') {
    return {
      mapValue: {
        fields: encodeFirestoreFields(val as Record<string, unknown>),
      },
    };
  }
  return { stringValue: String(val) };
}

export function encodeFirestoreFields(
  obj: Record<string, unknown>
): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    fields[key] = encodeFirestoreValue(val);
  }
  return fields;
}

async function getAuthBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('User must be authenticated to access Firestore.');
  }
  return user.getIdToken();
}

async function parseRestError(res: Response): Promise<Error> {
  try {
    const json = (await res.json()) as {
      error?: { status?: string; message?: string };
    } | Array<{ error?: { status?: string; message?: string } }>;
    const errObj = Array.isArray(json) ? json[0]?.error : json.error;
    const message = errObj?.message || `Firestore REST error (${res.status})`;
    const status = errObj?.status?.toLowerCase().replace(/_/g, '-') || 'unknown';
    const err = new Error(message) as Error & { code?: string };
    err.code = status;
    return err;
  } catch {
    return new Error(`Firestore REST error (${res.status})`);
  }
}

export async function restGetDocument(
  collectionName: string,
  docId: string
): Promise<Record<string, unknown> | null> {
  const token = await getAuthBearerToken();
  const url = `${FIRESTORE_REST_BASE}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    throw await parseRestError(res);
  }
  const docJson = (await res.json()) as FirestoreRestDoc;
  return decodeFirestoreFields(docJson.fields);
}

export async function restListOwnedDocuments(
  collectionName: string,
  uid: string,
  maxLimit: number
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const token = await getAuthBearerToken();
  const url = `${FIRESTORE_REST_BASE}:runQuery`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collectionName }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'ownerId' },
            op: 'EQUAL',
            value: { stringValue: uid },
          },
        },
        limit: maxLimit,
      },
    }),
  });
  if (!res.ok) {
    throw await parseRestError(res);
  }
  const rows = (await res.json()) as Array<{ document?: FirestoreRestDoc }>;
  const results: Array<{ id: string; data: Record<string, unknown> }> = [];
  for (const row of rows) {
    if (!row.document?.name) continue;
    const id = row.document.name.split('/').pop() || '';
    if (!id) continue;
    results.push({
      id,
      data: decodeFirestoreFields(row.document.fields),
    });
  }
  return results;
}

export async function restListOwnedDocumentsPaginated(
  collectionName: string,
  uid: string,
  pageSize = 500
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const token = await getAuthBearerToken();
  const url = `${FIRESTORE_REST_BASE}:runQuery`;
  const byId = new Map<string, Record<string, unknown>>();
  const safePageSize = Math.max(1, Math.min(1000, Math.trunc(pageSize)));
  const maxPages = 500;
  let lastDocResourceName: string | null = null;

  try {
    for (let page = 0; page < maxPages; page += 1) {
      const structuredQuery: Record<string, unknown> = {
        from: [{ collectionId: collectionName }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'ownerId' },
            op: 'EQUAL',
            value: { stringValue: uid },
          },
        },
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        limit: safePageSize,
      };
      if (lastDocResourceName) {
        structuredQuery.startAt = {
          values: [{ referenceValue: lastDocResourceName }],
          before: false,
        };
      }

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ structuredQuery }),
      });
      if (!res.ok) {
        throw await parseRestError(res);
      }

      const rows = (await res.json()) as Array<{ document?: FirestoreRestDoc }>;
      const docsInPage = rows.filter((row) => Boolean(row.document?.name));
      for (const row of docsInPage) {
        const docName = row.document!.name;
        const id = docName.split('/').pop() || '';
        if (!id) continue;
        byId.set(id, decodeFirestoreFields(row.document!.fields));
      }

      if (docsInPage.length < safePageSize) {
        return Array.from(byId.entries()).map(([id, data]) => ({ id, data }));
      }

      const nextCursor = docsInPage[docsInPage.length - 1]?.document?.name || null;
      if (!nextCursor || nextCursor === lastDocResourceName) {
        throw new Error(`Pagination cursor stalled while reading ${collectionName}.`);
      }
      lastDocResourceName = nextCursor;
    }

    throw new Error(`Exceeded maximum pagination pages (${maxPages}) while reading ${collectionName}.`);
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    const isIndexRequired = code === 'failed-precondition' || msg.includes('index');
    if (!isIndexRequired) {
      throw err;
    }
    const hardLimit = 10000;
    const unindexedDocs = await restListOwnedDocuments(collectionName, uid, hardLimit);
    if (unindexedDocs.length >= hardLimit) {
      throw new Error(
        `Collection ${collectionName} reached the ${hardLimit}-document unindexed query cap and cannot guarantee a complete backup.`
      );
    }
    return unindexedDocs;
  }
}

export type RestBatchWrite =
  | {
      kind: 'create';
      collectionName: string;
      docId: string;
      data: Record<string, unknown>;
    }
  | {
      kind: 'update';
      collectionName: string;
      docId: string;
      data: Record<string, unknown>;
      updateFieldPaths?: string[];
    }
  | {
      kind: 'delete';
      collectionName: string;
      docId: string;
    };

function buildRestWriteOp(write: RestBatchWrite): Record<string, unknown> {
  const docName = `projects/${firebaseProjectConfig.projectId}/databases/${firebaseProjectConfig.firestoreDatabaseId}/documents/${write.collectionName}/${write.docId}`;
  if (write.kind === 'delete') {
    return {
      delete: docName,
    };
  }
  if (write.kind === 'update') {
    return {
      currentDocument: { exists: true },
      update: {
        name: docName,
        fields: encodeFirestoreFields(write.data),
      },
      updateMask: {
        fieldPaths: [
          ...(write.updateFieldPaths ?? Object.keys(write.data)),
          'updatedAtServer',
        ],
      },
      updateTransforms: [
        { fieldPath: 'updatedAtServer', setToServerValue: 'REQUEST_TIME' },
      ],
    };
  }
  return {
    currentDocument: { exists: false },
    update: {
      name: docName,
      fields: encodeFirestoreFields(write.data),
    },
    updateTransforms: [
      { fieldPath: 'createdAtServer', setToServerValue: 'REQUEST_TIME' },
      { fieldPath: 'updatedAtServer', setToServerValue: 'REQUEST_TIME' },
    ],
  };
}

export async function restCommitWrites(writes: RestBatchWrite[]): Promise<void> {
  if (writes.length === 0) return;
  const token = await getAuthBearerToken();
  const url = `${FIRESTORE_REST_BASE}:commit`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      writes: writes.map(buildRestWriteOp),
    }),
  });
  if (!res.ok) {
    throw await parseRestError(res);
  }
}

export async function restUpsertDocument(
  collectionName: string,
  docId: string,
  data: Record<string, unknown>,
  options: {
    mode: 'create' | 'update';
    updateFieldPaths?: string[];
  }
): Promise<void> {
  await restCommitWrites([
    options.mode === 'update'
      ? {
          kind: 'update',
          collectionName,
          docId,
          data,
          updateFieldPaths: options.updateFieldPaths,
        }
      : {
          kind: 'create',
          collectionName,
          docId,
          data,
        },
  ]);
}

export async function restDeleteDocument(
  collectionName: string,
  docId: string
): Promise<void> {
  const token = await getAuthBearerToken();
  const url = `${FIRESTORE_REST_BASE}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fetch(url, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (res.status === 404) {
    return;
  }
  if (!res.ok) {
    throw await parseRestError(res);
  }
}
