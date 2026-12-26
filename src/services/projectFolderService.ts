import type {
  DeadlineUrgency,
  DesignationEntry,
  NotificationRecord,
  OfficerDirectoryEntry,
  ProjectDocument,
  ProjectDocumentSection,
  ProjectFolder,
  RoutingActionType,
  RoutingRecord,
  SignedAgreementExtraction,
  SubjectClerkAssignmentRecord,
  UnifiedPmsState,
} from '../types/unifiedPms';

export function getSriLankaDateIso(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Colombo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year || date.getUTCFullYear()}-${map.month || '01'}-${map.day || '01'}`;
}

const SINHALA_MONTH_ABBR = [
  'ජන.',
  'පෙබ.',
  'මාර්.',
  'අප්‍රේ.',
  'මැයි',
  'ජූනි',
  'ජූලි',
  'අගෝ.',
  'සැප්.',
  'ඔක්.',
  'නොවැ.',
  'දෙසැ.',
];

const ENGLISH_MONTH_ABBR = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatShortMonthDay(dateIso: string, lang: 'si' | 'en'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateIso || '').trim());
  if (!match) return dateIso;
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  const day = match[3];
  return lang === 'si'
    ? `${SINHALA_MONTH_ABBR[monthIdx]} ${day}`
    : `${ENGLISH_MONTH_ABBR[monthIdx]} ${day}`;
}

/**
 * Generates the next sequential temporary project folder number: TMP-YYYY-001.
 */
export function generateNextTemporaryFolderNumber(
  existingFolders: Pick<ProjectFolder, 'temporaryFolderNumber' | 'financialYear'>[],
  year: string
): string {
  const cleanYear = /^\d{4}$/.test(year) ? year : getSriLankaDateIso().slice(0, 4);
  let maxSeq = 0;
  const regex = new RegExp(`^TMP-${cleanYear}-(\\d+)$`, 'i');
  for (const folder of existingFolders) {
    const match = regex.exec((folder.temporaryFolderNumber || '').trim());
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  }
  return `TMP-${cleanYear}-${String(maxSeq + 1).padStart(3, '0')}`;
}

/**
 * Creates a new project folder with temporary folder number and auto-notifies
 * both the assigned Technical Officer and Assistant Technical Officer.
 */
export function createProjectFolder(
  state: UnifiedPmsState,
  input: {
    workName: string;
    assignedTechnicalOfficerId: string;
    assignedAssistantTechnicalOfficerId: string;
    subjectOfficerId: string;
    expenditureHeadId?: string;
    contractId?: string;
    financialYear?: string;
  },
  nowIso: string = new Date().toISOString()
): { state: UnifiedPmsState; folder: ProjectFolder } {
  const workName = input.workName.trim();
  if (!workName) {
    throw new Error('Work name is required / ව්‍යාපෘතියේ නම අනිවාර්ය වේ.');
  }
  if (!input.assignedTechnicalOfficerId) {
    throw new Error('Technical Officer is required / තාක්ෂණික නිලධාරී තෝරන්න.');
  }
  if (!input.assignedAssistantTechnicalOfficerId) {
    throw new Error(
      'Assistant Technical Officer is required / සහකාර තාක්ෂණික නිලධාරී තෝරන්න.'
    );
  }

  const todaySl = getSriLankaDateIso(new Date(nowIso));
  const year = input.financialYear || todaySl.slice(0, 4);
  const temporaryFolderNumber = generateNextTemporaryFolderNumber(state.projectFolders, year);
  const folderId = `prj-${year}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const folder: ProjectFolder = {
    id: folderId,
    activeFolderNumber: temporaryFolderNumber,
    temporaryFolderNumber,
    financialYear: year,
    workName,
    assignedTechnicalOfficerId: input.assignedTechnicalOfficerId,
    assignedAssistantTechnicalOfficerId: input.assignedAssistantTechnicalOfficerId,
    subjectOfficerId: input.subjectOfficerId,
    expenditureHeadId: input.expenditureHeadId || undefined,
    contractId: input.contractId || undefined,
    status: 'active',
    physicalProgressPercent: 0,
    referenceHistory: [
      {
        number: temporaryFolderNumber,
        type: 'temporary',
        assignedAt: nowIso,
        reason: 'Initial temporary folder number assigned on creation',
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const subjectOfficer = state.officers.find((o) => o.id === input.subjectOfficerId);
  const initialAssignment: SubjectClerkAssignmentRecord = {
    id: `sca-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    projectFolderId: folderId,
    folderNumberAtChange: temporaryFolderNumber,
    newSubjectOfficerId: input.subjectOfficerId,
    newSubjectOfficerName: subjectOfficer?.displayName || input.subjectOfficerId,
    effectiveDate: todaySl,
    reason: 'Initial project folder responsibility assignment',
    changedBy: subjectOfficer?.displayName || input.subjectOfficerId,
    changeType: 'initial_assignment',
    createdAt: nowIso,
  };
  folder.subjectOfficerHistory = [initialAssignment];

  const toOfficer = state.officers.find((o) => o.id === input.assignedTechnicalOfficerId);
  const atoOfficer = state.officers.find(
    (o) => o.id === input.assignedAssistantTechnicalOfficerId
  );

  const notifications: NotificationRecord[] = [
    {
      id: `ntf-${Date.now()}-to`,
      category: 'assignment',
      urgency: 'info',
      titleSi: `නව ව්‍යාපෘති පැවරුම: ${temporaryFolderNumber}`,
      titleEn: `New Project Assignment: ${temporaryFolderNumber}`,
      bodySi: `${workName} ව්‍යාපෘතිය සඳහා ඔබ (${toOfficer?.displayName || 'තාක්ෂණික නිලධාරී'}) පත් කරන ලදී.`,
      bodyEn: `Assigned Technical Officer (${toOfficer?.displayName || 'TO'}) for ${workName}.`,
      recipientOfficerId: input.assignedTechnicalOfficerId,
      projectFolderId: folderId,
      dateIso: todaySl,
      isRead: false,
      createdAt: nowIso,
    },
    {
      id: `ntf-${Date.now()}-ato`,
      category: 'assignment',
      urgency: 'info',
      titleSi: `නව ව්‍යාපෘති පැවරුම: ${temporaryFolderNumber}`,
      titleEn: `New Project Assignment: ${temporaryFolderNumber}`,
      bodySi: `${workName} ව්‍යාපෘතිය සඳහා ඔබ (${atoOfficer?.displayName || 'සහකාර තාක්ෂණික නිලධාරී'}) පත් කරන ලදී.`,
      bodyEn: `Assigned Assistant Technical Officer (${atoOfficer?.displayName || 'ATO'}) for ${workName}.`,
      recipientOfficerId: input.assignedAssistantTechnicalOfficerId,
      projectFolderId: folderId,
      dateIso: todaySl,
      isRead: false,
      createdAt: nowIso,
    },
  ];

  return {
    folder,
    state: {
      ...state,
      projectFolders: [folder, ...state.projectFolders],
      notifications: [...notifications, ...state.notifications],
      subjectClerkAssignmentHistory: [
        initialAssignment,
        ...(state.subjectClerkAssignmentHistory || []),
      ],
    },
  };
}

/**
 * Returns all Subject Clerk (subject_officer) entries with NO cap on count,
 * plus any officers who currently hold or historically held a project folder
 * so historical reporting always resolves real names cleanly.
 */
export function getSubjectClerkOptions(
  state: Pick<UnifiedPmsState, 'officers' | 'projectFolders' | 'subjectClerkAssignmentHistory'>,
  includeInactive = true
): OfficerDirectoryEntry[] {
  const referencedIds = new Set<string>();
  for (const folder of state.projectFolders) {
    if (folder.subjectOfficerId) referencedIds.add(folder.subjectOfficerId);
    for (const h of folder.subjectOfficerHistory || []) {
      if (h.previousSubjectOfficerId) referencedIds.add(h.previousSubjectOfficerId);
      if (h.newSubjectOfficerId) referencedIds.add(h.newSubjectOfficerId);
    }
  }
  for (const h of state.subjectClerkAssignmentHistory || []) {
    if (h.previousSubjectOfficerId) referencedIds.add(h.previousSubjectOfficerId);
    if (h.newSubjectOfficerId) referencedIds.add(h.newSubjectOfficerId);
  }

  return state.officers.filter((o) => {
    if (!includeInactive && !o.isActive) return false;
    return o.roleCode === 'subject_officer' || referencedIds.has(o.id);
  });
}

/**
 * Transfers a project folder's Subject Clerk responsibility while preserving
 * the entire historical responsibility trail. Never mutates agreements,
 * vouchers, or payment records.
 */
export function transferProjectSubjectClerk(
  state: UnifiedPmsState,
  input: {
    projectFolderId: string;
    newSubjectOfficerId: string;
    effectiveDate: string;
    reason: string;
    changedBy: string;
  },
  nowIso: string = new Date().toISOString()
): { state: UnifiedPmsState; record: SubjectClerkAssignmentRecord } {
  const folder = state.projectFolders.find((f) => f.id === input.projectFolderId);
  if (!folder) {
    throw new Error('Project folder not found / ව්‍යාපෘති ගොනුව හමු නොවීය.');
  }

  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    throw new Error(
      'Reason for transfer is required / වගකීම මාරු කිරීමට හේතුව අනිවාර්යයෙන් සඳහන් කරන්න.'
    );
  }

  const effectiveDate = (input.effectiveDate || '').trim() || getSriLankaDateIso(new Date(nowIso));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
    throw new Error(
      'Effective date must be in YYYY-MM-DD format / වලංගු දිනයක් (YYYY-MM-DD) තෝරන්න.'
    );
  }

  const newOfficer = state.officers.find((o) => o.id === input.newSubjectOfficerId);
  if (!newOfficer) {
    throw new Error(
      'Selected Subject Clerk does not exist / තෝරාගත් විෂය ලිපිකරුවා හමු නොවීය.'
    );
  }
  if (!newOfficer.isActive) {
    throw new Error(
      'Cannot assign a deactivated Subject Clerk / අක්‍රීය කළ විෂය ලිපිකරුවෙකුට වගකීම පැවරිය නොහැක.'
    );
  }
  if (folder.subjectOfficerId === newOfficer.id) {
    throw new Error(
      'Project is already assigned to this Subject Clerk / මෙම ව්‍යාපෘතිය දැනටමත් මෙම විෂය ලිපිකරුවා යටතේ පවතී.'
    );
  }

  const prevOfficer = state.officers.find((o) => o.id === folder.subjectOfficerId);
  const record: SubjectClerkAssignmentRecord = {
    id: `sca-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    projectFolderId: folder.id,
    folderNumberAtChange: folder.activeFolderNumber,
    previousSubjectOfficerId: folder.subjectOfficerId,
    previousSubjectOfficerName: prevOfficer?.displayName || folder.subjectOfficerId,
    newSubjectOfficerId: newOfficer.id,
    newSubjectOfficerName: newOfficer.displayName,
    effectiveDate,
    reason: cleanReason,
    changedBy: input.changedBy.trim() || 'Admin',
    changeType: 'transfer',
    createdAt: nowIso,
  };

  const todaySl = getSriLankaDateIso(new Date(nowIso));
  const notifications: NotificationRecord[] = [
    {
      id: `ntf-${Date.now()}-sca-new`,
      category: 'assignment',
      urgency: 'info',
      titleSi: `ව්‍යාපෘති වගකීම පැවරීම: ${folder.activeFolderNumber}`,
      titleEn: `Responsibility Transferred: ${folder.activeFolderNumber}`,
      bodySi: `${folder.workName} ව්‍යාපෘතියේ විෂය ලිපිකරු වගකීම ${newOfficer.displayName} වෙත පවරන ලදී. හේතුව: ${cleanReason}`,
      bodyEn: `${folder.workName} transferred to ${newOfficer.displayName}. Reason: ${cleanReason}`,
      recipientOfficerId: newOfficer.id,
      projectFolderId: folder.id,
      dateIso: todaySl,
      isRead: false,
      createdAt: nowIso,
    },
  ];
  if (prevOfficer) {
    notifications.push({
      id: `ntf-${Date.now()}-sca-prev`,
      category: 'assignment',
      urgency: 'info',
      titleSi: `ව්‍යාපෘති වගකීම මාරු කෙරිණි: ${folder.activeFolderNumber}`,
      titleEn: `Responsibility Reassigned: ${folder.activeFolderNumber}`,
      bodySi: `${folder.workName} ව්‍යාපෘතියේ වගකීම ${newOfficer.displayName} වෙත මාරු කරන ලදී (${effectiveDate}).`,
      bodyEn: `${folder.workName} reassigned to ${newOfficer.displayName} effective ${effectiveDate}.`,
      recipientOfficerId: prevOfficer.id,
      projectFolderId: folder.id,
      dateIso: todaySl,
      isRead: false,
      createdAt: nowIso,
    });
  }

  return {
    record,
    state: {
      ...state,
      projectFolders: state.projectFolders.map((f) =>
        f.id === folder.id
          ? {
              ...f,
              subjectOfficerId: newOfficer.id,
              subjectOfficerHistory: [record, ...(f.subjectOfficerHistory || [])],
              updatedAt: nowIso,
            }
          : f
      ),
      subjectClerkAssignmentHistory: [
        record,
        ...(state.subjectClerkAssignmentHistory || []),
      ],
      notifications: [...notifications, ...state.notifications],
    },
  };
}

/**
 * Promotes a temporary project folder number (TMP-YYYY-NNN) to the confirmed
 * permanent Agreement file number (AMC/DD/2/1/6/1/N/YYYY), preserving BOTH
 * numbers in referenceHistory and keeping all documents, routing records, and links intact.
 */
export function promoteFolderToPermanentAgreementNumber(
  state: UnifiedPmsState,
  input: {
    projectFolderId: string;
    agreementId: string;
    agreementFileNumber: string;
    agreementDate?: string;
    agreementAmountCents?: number;
    completionDueDate?: string;
    maintenancePeriodMonths?: number;
  },
  nowIso: string = new Date().toISOString()
): UnifiedPmsState {
  const permanentNumber = input.agreementFileNumber.trim();
  if (!permanentNumber) {
    throw new Error('Agreement file number is required to promote project folder.');
  }

  const nextFolders = state.projectFolders.map((folder) => {
    if (folder.id !== input.projectFolderId) return folder;
    const alreadyRecorded = folder.referenceHistory.some(
      (ref) => ref.number === permanentNumber && ref.type === 'permanent_agreement'
    );
    return {
      ...folder,
      activeFolderNumber: permanentNumber,
      permanentAgreementNumber: permanentNumber,
      agreementId: input.agreementId,
      agreementDate: input.agreementDate ?? folder.agreementDate,
      agreementAmountCents: input.agreementAmountCents ?? folder.agreementAmountCents,
      completionDueDate: input.completionDueDate ?? folder.completionDueDate,
      maintenancePeriodMonths: input.maintenancePeriodMonths ?? folder.maintenancePeriodMonths,
      referenceHistory: alreadyRecorded
        ? folder.referenceHistory
        : [
            ...folder.referenceHistory,
            {
              number: permanentNumber,
              type: 'permanent_agreement' as const,
              assignedAt: nowIso,
              reason: `Promoted from ${folder.temporaryFolderNumber} upon agreement confirmation`,
              agreementId: input.agreementId,
            },
          ],
      updatedAt: nowIso,
    };
  });

  // Update routing records display reference while leaving saved document historical folderNumberAtSave intact
  const nextRouting = state.routingRecords.map((r) =>
    r.projectFolderId === input.projectFolderId ? { ...r, folderNumber: permanentNumber } : r
  );

  return {
    ...state,
    projectFolders: nextFolders,
    routingRecords: nextRouting,
  };
}

/**
 * Computes the next sequential saved document number inside a project folder.
 * Drafts NEVER consume numbers. Existing numbers are NEVER changed or reused.
 */
export function getNextFolderDocumentNumber(
  documents: Pick<ProjectDocument, 'projectFolderId' | 'documentNumber'>[],
  projectFolderId: string
): number {
  let maxNum = 0;
  for (const doc of documents) {
    if (doc.projectFolderId !== projectFolderId) continue;
    if (typeof doc.documentNumber === 'number' && doc.documentNumber > maxNum) {
      maxNum = doc.documentNumber;
    }
  }
  return maxNum + 1;
}

export function formatDocumentCode(num: number): string {
  return `DOC-${String(num).padStart(3, '0')}`;
}

/**
 * Saves a draft or new document into a project folder.
 * - `asDraft: true` keeps documentNumber undefined (not in official saved project file).
 * - `asDraft: false` assigns the next permanent sequential documentNumber in actual save order
 *   (or retains the existing documentNumber when resubmitting a document returned for correction!).
 */
export function saveProjectDocument(
  state: UnifiedPmsState,
  input: {
    existingId?: string;
    projectFolderId: string;
    section: Exclude<ProjectDocumentSection, 'project_file'>;
    title: string;
    summary: string;
    createdBy: string;
    asDraft: boolean;
    linkedAgreementId?: string;
    linkedVoucherId?: string;
    attachmentName?: string;
    attachmentMimeType?: string;
    attachmentSize?: number;
    attachmentDataUrl?: string;
    estimatedPageCount?: number;
    metadata?: ProjectDocument['metadata'];
  },
  nowIso: string = new Date().toISOString()
): { state: UnifiedPmsState; document: ProjectDocument } {
  const folder = state.projectFolders.find((f) => f.id === input.projectFolderId);
  if (!folder) {
    throw new Error('Project folder not found.');
  }
  const title = input.title.trim();
  if (!title) {
    throw new Error('Document title is required / ලේඛන මාතෘකාව අනිවාර්ය වේ.');
  }

  const existing = input.existingId
    ? state.documents.find((d) => d.id === input.existingId)
    : undefined;

  if (existing && existing.status === 'cancelled') {
    throw new Error('Cancelled official documents cannot be edited.');
  }

  let docNumber = existing?.documentNumber;
  let docCode = existing?.documentCode;
  let savedAt = existing?.savedAt;
  let nextStatus: ProjectDocument['status'] = input.asDraft ? 'draft' : 'saved';

  if (!input.asDraft) {
    if (typeof docNumber !== 'number') {
      // Assign next sequential number ONLY at actual save time
      docNumber = getNextFolderDocumentNumber(state.documents, input.projectFolderId);
      docCode = formatDocumentCode(docNumber);
      savedAt = nowIso;
    }
    // Returning a corrected document keeps its SAME documentNumber and documentCode
    nextStatus = 'saved';
  }

  const savedDoc: ProjectDocument = {
    id: existing?.id || `pdoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    projectFolderId: input.projectFolderId,
    folderNumberAtSave: existing?.folderNumberAtSave || folder.activeFolderNumber,
    section: input.section,
    documentNumber: docNumber,
    documentCode: docCode,
    title,
    summary: input.summary.trim(),
    status: nextStatus,
    savedAt,
    createdBy: existing?.createdBy || input.createdBy,
    updatedAt: nowIso,
    linkedAgreementId: input.linkedAgreementId ?? existing?.linkedAgreementId,
    linkedVoucherId: input.linkedVoucherId ?? existing?.linkedVoucherId,
    attachmentName: input.attachmentName ?? existing?.attachmentName,
    attachmentMimeType: input.attachmentMimeType ?? existing?.attachmentMimeType,
    attachmentSize: input.attachmentSize ?? existing?.attachmentSize,
    attachmentDataUrl: input.attachmentDataUrl ?? existing?.attachmentDataUrl,
    estimatedPageCount: Math.max(1, Math.round(input.estimatedPageCount ?? existing?.estimatedPageCount ?? 1)),
    metadata: {
      ...(existing?.metadata || {}),
      ...(input.metadata || {}),
    },
  };

  const nextDocs = existing
    ? state.documents.map((d) => (d.id === existing.id ? savedDoc : d))
    : [...state.documents, savedDoc];

  // If Technical Officer saves a direct progress report percentage, sync folder's physical progress directly
  // (never auto-computed from work components!)
  const nextFolders = state.projectFolders.map((f) => {
    if (f.id !== input.projectFolderId) return f;
    const progressPct =
      input.section === 'progress' &&
      !input.asDraft &&
      typeof input.metadata?.progressPercent === 'number'
        ? Math.min(100, Math.max(0, input.metadata.progressPercent))
        : f.physicalProgressPercent;
    return {
      ...f,
      physicalProgressPercent: progressPct,
      status:
        progressPct >= 100 && f.status === 'active'
          ? ('completed' as const)
          : f.status,
      updatedAt: nowIso,
    };
  });

  return {
    document: savedDoc,
    state: {
      ...state,
      documents: nextDocs,
      projectFolders: nextFolders,
    },
  };
}

/**
 * Cancels a saved official document WITHOUT physically deleting it.
 * Marks status as 'cancelled' (displayed as "අවලංගුයි") and preserves its document number.
 */
export function cancelSavedDocument(
  state: UnifiedPmsState,
  documentId: string,
  reason: string,
  nowIso: string = new Date().toISOString()
): UnifiedPmsState {
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Cancellation reason is required / අවලංගු කිරීමට හේතුව සඳහන් කරන්න.');
  }
  return {
    ...state,
    documents: state.documents.map((d) =>
      d.id === documentId
        ? {
            ...d,
            status: 'cancelled',
            updatedAt: nowIso,
            metadata: { ...(d.metadata || {}), cancelReason: cleanReason },
          }
        : d
    ),
  };
}

/**
 * Returns saved (non-draft) documents in actual save order with continuous combined page ranges.
 */
export interface CombinedProjectFileEntry {
  document: ProjectDocument;
  startPage: number;
  endPage: number;
}

export function buildCombinedProjectFileIndex(
  documents: ProjectDocument[],
  projectFolderId: string
): { entries: CombinedProjectFileEntry[]; totalPages: number } {
  const savedDocs = documents
    .filter((d) => d.projectFolderId === projectFolderId && typeof d.documentNumber === 'number')
    .sort((a, b) => (a.documentNumber ?? 0) - (b.documentNumber ?? 0));

  let cursor = 1;
  const entries: CombinedProjectFileEntry[] = savedDocs.map((doc) => {
    const pages = Math.max(1, Math.round(doc.estimatedPageCount || 1));
    const startPage = cursor;
    const endPage = cursor + pages - 1;
    cursor = endPage + 1;
    return { document: doc, startPage, endPage };
  });

  return { entries, totalPages: Math.max(0, cursor - 1) };
}

/**
 * Resolves recipients for a chosen designation.
 * - Technical Officer / Assistant Technical Officer resolve strictly to the officer assigned to the project folder.
 * - Other designations resolve to active officers holding that designation.
 * - Never guesses when multiple officers hold the same designation — caller must pick explicitly.
 */
export function resolveRecipientsForDesignation(
  state: UnifiedPmsState,
  folder: ProjectFolder,
  designationId: string
): { candidates: OfficerDirectoryEntry[]; autoSelected?: OfficerDirectoryEntry; requiresChoice: boolean } {
  const designation = state.designations.find((d) => d.id === designationId);
  if (!designation) {
    return { candidates: [], requiresChoice: false };
  }

  if (designation.roleCode === 'technical_officer') {
    const assigned = state.officers.find(
      (o) => o.id === folder.assignedTechnicalOfficerId && o.isActive
    );
    return {
      candidates: assigned ? [assigned] : [],
      autoSelected: assigned,
      requiresChoice: false,
    };
  }

  if (designation.roleCode === 'assistant_technical_officer') {
    const assigned = state.officers.find(
      (o) => o.id === folder.assignedAssistantTechnicalOfficerId && o.isActive
    );
    return {
      candidates: assigned ? [assigned] : [],
      autoSelected: assigned,
      requiresChoice: false,
    };
  }

  const matches = state.officers.filter(
    (o) => o.isActive && o.designationId === designationId
  );
  if (matches.length === 1) {
    return { candidates: matches, autoSelected: matches[0], requiresChoice: false };
  }
  return { candidates: matches, requiresChoice: matches.length > 1 };
}

/**
 * Routes a saved document from the Subject Officer to a chosen recipient designation/officer.
 * Enforces no-direct-officer-to-officer rule: every routing action returns to the Subject Officer.
 */
export function createDocumentRouting(
  state: UnifiedPmsState,
  input: {
    projectFolderId: string;
    documentId: string;
    senderOfficerId: string;
    senderLabel: string;
    recipientDesignationId: string;
    recipientOfficerId: string;
    reasonForRouting: string;
    actionType: RoutingActionType;
    comments: string;
  },
  nowIso: string = new Date().toISOString()
): { state: UnifiedPmsState; record: RoutingRecord } {
  const folder = state.projectFolders.find((f) => f.id === input.projectFolderId);
  const document = state.documents.find((d) => d.id === input.documentId);
  if (!folder || !document) {
    throw new Error('Project folder or document not found.');
  }
  if (typeof document.documentNumber !== 'number' || document.status === 'draft') {
    throw new Error('Save the document first to assign a document number before routing.');
  }
  if (document.status === 'cancelled') {
    throw new Error('Cancelled documents cannot be routed.');
  }

  const designation = state.designations.find((d) => d.id === input.recipientDesignationId);
  const recipient = state.officers.find((o) => o.id === input.recipientOfficerId);
  if (!designation || !recipient) {
    throw new Error('Select a valid recipient designation and officer.');
  }
  if (!input.reasonForRouting.trim()) {
    throw new Error('Reason for routing is required / යොමු කිරීමේ හේතුව ඇතුළත් කරන්න.');
  }

  const record: RoutingRecord = {
    id: `rte-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    projectFolderId: folder.id,
    folderNumber: folder.activeFolderNumber,
    documentId: document.id,
    documentReference: document.documentCode || formatDocumentCode(document.documentNumber),
    senderOfficerId: input.senderOfficerId,
    senderLabel: input.senderLabel,
    recipientOfficerId: recipient.id,
    recipientDesignationId: designation.id,
    recipientLabel: `${designation.titleSi} (${recipient.displayName})`,
    reasonForRouting: input.reasonForRouting.trim(),
    actionType: input.actionType,
    status: 'pending',
    comments: input.comments.trim(),
    createdAt: nowIso,
    isRead: false,
    returnedToSubjectOfficer: false,
  };

  const todaySl = getSriLankaDateIso(new Date(nowIso));
  const notif: NotificationRecord = {
    id: `ntf-${Date.now()}-rte`,
    category: 'document_routed',
    urgency: 'info',
    titleSi: `ලේඛනයක් යොමු කර ඇත: ${record.documentReference}`,
    titleEn: `Document Routed: ${record.documentReference}`,
    bodySi: `${folder.activeFolderNumber} — ${document.title} (${designation.titleSi} වෙත)`,
    bodyEn: `${folder.activeFolderNumber} — ${document.title} routed to ${designation.titleEn}`,
    recipientOfficerId: recipient.id,
    projectFolderId: folder.id,
    documentId: document.id,
    dateIso: todaySl,
    isRead: false,
    createdAt: nowIso,
  };

  return {
    record,
    state: {
      ...state,
      documents: state.documents.map((d) =>
        d.id === document.id ? { ...d, status: 'routed', updatedAt: nowIso } : d
      ),
      routingRecords: [record, ...state.routingRecords],
      notifications: [notif, ...state.notifications],
    },
  };
}

/**
 * Completes a routing action and ALWAYS returns the document to the Subject Officer.
 * Enforces mandatory reason for rejection and designation approval authority.
 */
export function completeRoutingAction(
  state: UnifiedPmsState,
  input: {
    routingId: string;
    actionType: RoutingActionType;
    comments: string;
    actingOfficerId: string;
  },
  nowIso: string = new Date().toISOString()
): UnifiedPmsState {
  const routing = state.routingRecords.find((r) => r.id === input.routingId);
  if (!routing) throw new Error('Routing record not found.');
  if (routing.status === 'completed') {
    throw new Error('This routing step has already been completed.');
  }

  const actingOfficer = state.officers.find((o) => o.id === input.actingOfficerId);
  const actingDesignation = actingOfficer
    ? state.designations.find((d) => d.id === actingOfficer.designationId)
    : undefined;

  if (input.actionType === 'approve_and_return' && actingDesignation && !actingDesignation.canApprove) {
    throw new Error(
      'This designation is authorized to recommend only, not to approve / මෙම තනතුරට අනුමත කිරීමේ බලය නොමැත (නිර්දේශ කළ හැකිය).'
    );
  }

  if (input.actionType === 'reject_and_return' && !input.comments.trim()) {
    throw new Error(
      'A rejection reason is required / ප්‍රතික්ෂේප කිරීමට හේතුව අනිවාර්යයෙන් සඳහන් කරන්න.'
    );
  }

  if (input.actionType === 'return_for_correction' && !input.comments.trim()) {
    throw new Error(
      'Describe the error or missing information for correction / නිවැරදි කළ යුතු දෝෂය සඳහන් කරන්න.'
    );
  }

  const outcomeToDocStatus: Record<RoutingActionType, ProjectDocument['status']> = {
    recommend_and_return: 'recommended',
    approve_and_return: 'approved',
    reject_and_return: 'rejected',
    return_for_correction: 'returned_for_correction',
    provide_info_and_return: 'saved',
    forward_and_return: 'saved',
  };

  const outcomeLabel: Record<RoutingActionType, string> = {
    recommend_and_return: 'නිර්දේශ කර විෂය භාර නිලධාරී වෙත ආපසු යවන ලදී',
    approve_and_return: 'අනුමත කර විෂය භාර නිලධාරී වෙත ආපසු යවන ලදී',
    reject_and_return: 'ප්‍රතික්ෂේප කර විෂය භාර නිලධාරී වෙත ආපසු යවන ලදී',
    return_for_correction: 'නිවැරදි කිරීම සඳහා විෂය භාර නිලධාරී වෙත ආපසු යවන ලදී',
    provide_info_and_return: 'තොරතුරු සපයා විෂය භාර නිලධාරී වෙත ආපසු යවන ලදී',
    forward_and_return: 'ඉදිරි කටයුතු නිර්දේශ කර විෂය භාර නිලධාරී වෙත ආපසු යවන ලදී',
  };

  const folder = state.projectFolders.find((f) => f.id === routing.projectFolderId);
  const todaySl = getSriLankaDateIso(new Date(nowIso));
  const notif: NotificationRecord = {
    id: `ntf-${Date.now()}-ret`,
    category:
      input.actionType === 'approve_and_return'
        ? 'approval'
        : input.actionType === 'recommend_and_return'
          ? 'recommendation'
          : input.actionType === 'return_for_correction'
            ? 'correction'
            : 'returned',
    urgency: input.actionType === 'reject_and_return' || input.actionType === 'return_for_correction' ? 'reminder_7d' : 'info',
    titleSi: `${routing.documentReference}: ${outcomeLabel[input.actionType]}`,
    titleEn: `${routing.documentReference} returned to Subject Officer`,
    bodySi: `${routing.folderNumber} — ${input.comments.trim() || outcomeLabel[input.actionType]}`,
    bodyEn: `${routing.folderNumber} — ${input.comments.trim() || input.actionType}`,
    recipientOfficerId: folder?.subjectOfficerId,
    projectFolderId: routing.projectFolderId,
    documentId: routing.documentId,
    dateIso: todaySl,
    isRead: false,
    createdAt: nowIso,
  };

  return {
    ...state,
    documents: state.documents.map((d) =>
      d.id === routing.documentId
        ? { ...d, status: outcomeToDocStatus[input.actionType], updatedAt: nowIso }
        : d
    ),
    routingRecords: state.routingRecords.map((r) =>
      r.id === input.routingId
        ? {
            ...r,
            actionType: input.actionType,
            status: 'completed',
            outcome: outcomeLabel[input.actionType],
            comments: input.comments.trim(),
            completedAt: nowIso,
            isRead: true,
            returnedToSubjectOfficer: true,
          }
        : r
    ),
    notifications: [notif, ...state.notifications],
  };
}

/**
 * Saves human-verified extraction values from an uploaded signed agreement PDF.
 * Never silently accepts values — requires explicit human verification flag.
 */
export function saveVerifiedAgreementExtraction(
  state: UnifiedPmsState,
  extraction: Omit<SignedAgreementExtraction, 'updatedAt'>,
  nowIso: string = new Date().toISOString()
): UnifiedPmsState {
  if (!extraction.verifiedByHuman) {
    throw new Error(
      'Human verification is required before using extracted agreement details / උපුටාගත් ගිවිසුම් තොරතුරු භාවිතයට පෙර මිනිස් පරීක්ෂාව අනිවාර්ය වේ.'
    );
  }
  const saved: SignedAgreementExtraction = {
    ...extraction,
    verifiedAt: extraction.verifiedAt || nowIso,
    updatedAt: nowIso,
  };

  return {
    ...state,
    agreementExtractions: {
      ...state.agreementExtractions,
      [extraction.agreementId]: saved,
    },
    projectFolders: state.projectFolders.map((f) =>
      f.id === extraction.projectFolderId
        ? {
            ...f,
            agreementAmountCents: extraction.agreementAmountCents || f.agreementAmountCents,
            agreementDate: extraction.agreementDate || f.agreementDate,
            completionDueDate: extraction.completionDueDate || f.completionDueDate,
            maintenancePeriodMonths:
              extraction.maintenancePeriodMonths || f.maintenancePeriodMonths,
            updatedAt: nowIso,
          }
        : f
    ),
  };
}

/**
 * Enforces the project folder closure gate:
 * Folder may ONLY be closed after the required release voucher PDF is uploaded
 * and an authorized officer confirms closure.
 */
export function closeProjectFolder(
  state: UnifiedPmsState,
  input: {
    projectFolderId: string;
    releaseVoucherDocId: string;
    confirmedByOfficerName: string;
    authorizedConfirm: boolean;
  },
  nowIso: string = new Date().toISOString()
): UnifiedPmsState {
  if (!input.authorizedConfirm) {
    throw new Error('Authorized officer confirmation is required to close the project folder.');
  }
  const folder = state.projectFolders.find((f) => f.id === input.projectFolderId);
  if (!folder) throw new Error('Project folder not found.');

  const releaseDoc = state.documents.find(
    (d) =>
      d.id === input.releaseVoucherDocId &&
      d.projectFolderId === input.projectFolderId &&
      d.status !== 'cancelled' &&
      d.status !== 'draft'
  );
  if (!releaseDoc || !releaseDoc.attachmentName) {
    throw new Error(
      'Release voucher PDF must be uploaded and saved before closing the project folder / ව්‍යාපෘති ගොනුව වැසීමට මුදාහැරීමේ වවුචර් PDF එක උඩුගත කර සුරැකිය යුතුය.'
    );
  }

  return {
    ...state,
    projectFolders: state.projectFolders.map((f) =>
      f.id === input.projectFolderId
        ? {
            ...f,
            status: 'closed',
            closureReleaseVoucherDocId: releaseDoc.id,
            closedAt: nowIso,
            closedBy: input.confirmedByOfficerName,
            updatedAt: nowIso,
          }
        : f
    ),
  };
}

/**
 * Protects the last active Administrator account from being deactivated or demoted.
 */
export function canModifyOrDeactivateOfficer(
  officers: OfficerDirectoryEntry[],
  targetOfficerId: string,
  nextRoleCode: OfficerDirectoryEntry['roleCode'],
  nextIsActive: boolean
): { allowed: boolean; errorSi?: string; errorEn?: string } {
  const target = officers.find((o) => o.id === targetOfficerId);
  if (!target) {
    return { allowed: true };
  }
  const isCurrentlyActiveAdmin = target.roleCode === 'admin' && target.isActive;
  const wouldStopBeingActiveAdmin = nextRoleCode !== 'admin' || !nextIsActive;

  if (isCurrentlyActiveAdmin && wouldStopBeingActiveAdmin) {
    const activeAdminCount = officers.filter((o) => o.roleCode === 'admin' && o.isActive).length;
    if (activeAdminCount <= 1) {
      return {
        allowed: false,
        errorSi:
          'අවසාන සක්‍රීය පරිපාලක (Admin) ගිණුම අක්‍රීය කිරීමට හෝ භූමිකාව වෙනස් කිරීමට නොහැක.',
        errorEn:
          'The last active Administrator account cannot be deactivated or demoted.',
      };
    }
  }
  return { allowed: true };
}

/**
 * Evaluates Sri Lankan date difference and derives 14-day / 7-day / due / overdue deadline reminders.
 */
export function computeDeadlineUrgency(
  targetDateIso: string,
  todaySlIso: string = getSriLankaDateIso()
): { urgency: DeadlineUrgency; daysRemaining: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test((targetDateIso || '').trim())) return null;
  const targetMs = Date.parse(`${targetDateIso}T00:00:00Z`);
  const todayMs = Date.parse(`${todaySlIso}T00:00:00Z`);
  if (!Number.isFinite(targetMs) || !Number.isFinite(todayMs)) return null;
  const daysRemaining = Math.round((targetMs - todayMs) / (24 * 60 * 60 * 1000));
  if (daysRemaining < 0) return { urgency: 'overdue', daysRemaining };
  if (daysRemaining === 0) return { urgency: 'due_today', daysRemaining };
  if (daysRemaining <= 7) return { urgency: 'reminder_7d', daysRemaining };
  if (daysRemaining <= 14) return { urgency: 'reminder_14d', daysRemaining };
  return null;
}

export function deriveDeadlineNotifications(
  folders: ProjectFolder[],
  todaySlIso: string = getSriLankaDateIso()
): NotificationRecord[] {
  const derived: NotificationRecord[] = [];
  for (const folder of folders) {
    if (folder.status === 'closed') continue;

    if (folder.completionDueDate) {
      const check = computeDeadlineUrgency(folder.completionDueDate, todaySlIso);
      if (check) {
        const labelSi =
          check.urgency === 'overdue'
            ? `කල් ඉකුත් වී ඇත (දින ${Math.abs(check.daysRemaining)})`
            : check.urgency === 'due_today'
              ? 'අද අවසන් දිනයයි'
              : `දින ${check.daysRemaining} කින් කල් ඉකුත් වේ`;
        derived.push({
          id: `dl-comp-${folder.id}`,
          category: 'deadline',
          urgency: check.urgency,
          titleSi: `ගිවිසුම් කාල සීමාව: ${folder.activeFolderNumber} (${labelSi})`,
          titleEn: `Agreement Expiry: ${folder.activeFolderNumber} (${check.daysRemaining}d)`,
          bodySi: `${folder.workName} — නියමිත දිනය: ${folder.completionDueDate}`,
          bodyEn: `${folder.workName} — Due: ${folder.completionDueDate}`,
          projectFolderId: folder.id,
          dateIso: folder.completionDueDate,
          isRead: false,
          isDerived: true,
          createdAt: `${todaySlIso}T00:00:00.000Z`,
        });
      }
    }

    if (folder.maintenanceEndDate) {
      const check = computeDeadlineUrgency(folder.maintenanceEndDate, todaySlIso);
      if (check) {
        derived.push({
          id: `dl-maint-${folder.id}`,
          category: 'deadline',
          urgency: check.urgency,
          titleSi: `නඩත්තු කාලය අවසන් වීම: ${folder.activeFolderNumber}`,
          titleEn: `Maintenance Expiry: ${folder.activeFolderNumber}`,
          bodySi: `${folder.workName} — නඩත්තු අවසන් දිනය: ${folder.maintenanceEndDate}`,
          bodyEn: `${folder.workName} — Maintenance ends: ${folder.maintenanceEndDate}`,
          projectFolderId: folder.id,
          dateIso: folder.maintenanceEndDate,
          isRead: false,
          isDerived: true,
          createdAt: `${todaySlIso}T00:00:00.000Z`,
        });
      }
    }
  }
  return derived;
}
