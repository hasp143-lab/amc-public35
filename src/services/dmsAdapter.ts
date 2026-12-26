import {
  DesignationEntry,
  DmsAdapterMode,
  OfficerDirectoryEntry,
  UnifiedPmsState,
} from '../types/unifiedPms';
import { DEFAULT_TAX_RATE_HISTORY } from '../utils/taxRates';

const LOCAL_STORAGE_KEY = 'amc_unified_pms_v1_state';

export const DEFAULT_DESIGNATIONS: DesignationEntry[] = [
  {
    id: 'des-admin',
    titleSi: 'පද්ධති පරිපාලක',
    titleEn: 'System Administrator',
    roleCode: 'admin',
    canApprove: true,
    canRecommend: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'des-subject-officer',
    titleSi: 'විෂය භාර නිලධාරී',
    titleEn: 'Subject Officer',
    roleCode: 'subject_officer',
    canApprove: false,
    canRecommend: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'des-to',
    titleSi: 'තාක්ෂණික නිලධාරී',
    titleEn: 'Technical Officer',
    roleCode: 'technical_officer',
    canApprove: false,
    canRecommend: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'des-ato',
    titleSi: 'සහකාර තාක්ෂණික නිලධාරී',
    titleEn: 'Assistant Technical Officer',
    roleCode: 'assistant_technical_officer',
    canApprove: false,
    canRecommend: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'des-me',
    titleSi: 'නාගරික ඉංජිනේරු',
    titleEn: 'Municipal Engineer',
    roleCode: 'municipal_engineer',
    canApprove: false,
    canRecommend: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'des-accountant',
    titleSi: 'ගණකාධිකාරී',
    titleEn: 'Municipal Accountant',
    roleCode: 'accountant',
    canApprove: false,
    canRecommend: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'des-commissioner',
    titleSi: 'නාගරික කොමසාරිස්',
    titleEn: 'Municipal Commissioner',
    roleCode: 'commissioner',
    canApprove: true,
    canRecommend: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'des-mayor',
    titleSi: 'නගරාධිපති',
    titleEn: 'Mayor',
    roleCode: 'mayor',
    canApprove: true,
    canRecommend: true,
    isActive: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export const DEFAULT_OFFICERS: OfficerDirectoryEntry[] = [
  {
    id: 'off-admin-primary',
    displayName: 'samantha',
    email: 'samantha@amc-public35.local',
    designationId: 'des-admin',
    roleCode: 'admin',
    isActive: true,
    firebaseUid: 'VX25QiJsTyOdgqhjtdLeIlWQmDi2',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function createInitialUnifiedPmsState(): UnifiedPmsState {
  return {
    version: 1,
    designations: [...DEFAULT_DESIGNATIONS],
    officers: [...DEFAULT_OFFICERS],
    taxRateHistory: [...DEFAULT_TAX_RATE_HISTORY],
    voucherTaxSnapshots: {},
    projectFolders: [],
    documents: [],
    routingRecords: [],
    agreementExtractions: {},
    weeklySaturdayEntries: [],
    notifications: [],
    subjectClerkAssignmentHistory: [],
  };
}

export interface DmsConnectionStatus {
  mode: DmsAdapterMode;
  supabaseConfigured: boolean;
  connected: boolean;
  messageSi: string;
  messageEn: string;
}

/**
 * Clean pluggable persistence adapter separating the React UI from the storage backend.
 * Currently defaults to LocalUnifiedPmsAdapter so live Firebase rules and Supabase DMS
 * are NEVER altered without explicit administrator approval.
 */
export interface UnifiedPmsAdapter {
  readonly mode: DmsAdapterMode;
  getStatus(): DmsConnectionStatus;
  loadState(): Promise<UnifiedPmsState>;
  saveState(state: UnifiedPmsState): Promise<void>;
  exportStateJson(state: UnifiedPmsState): string;
  parseImportStateJson(raw: string): UnifiedPmsState;
}

function normalizeState(raw: Partial<UnifiedPmsState> | null | undefined): UnifiedPmsState {
  const base = createInitialUnifiedPmsState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    version: typeof raw.version === 'number' ? raw.version : 1,
    designations:
      Array.isArray(raw.designations) && raw.designations.length > 0
        ? raw.designations
        : base.designations,
    officers:
      Array.isArray(raw.officers) && raw.officers.length > 0 ? raw.officers : base.officers,
    taxRateHistory:
      Array.isArray(raw.taxRateHistory) && raw.taxRateHistory.length > 0
        ? raw.taxRateHistory
        : base.taxRateHistory,
    voucherTaxSnapshots:
      raw.voucherTaxSnapshots && typeof raw.voucherTaxSnapshots === 'object'
        ? raw.voucherTaxSnapshots
        : {},
    projectFolders: Array.isArray(raw.projectFolders) ? raw.projectFolders : [],
    documents: Array.isArray(raw.documents) ? raw.documents : [],
    routingRecords: Array.isArray(raw.routingRecords) ? raw.routingRecords : [],
    agreementExtractions:
      raw.agreementExtractions && typeof raw.agreementExtractions === 'object'
        ? raw.agreementExtractions
        : {},
    weeklySaturdayEntries: Array.isArray(raw.weeklySaturdayEntries)
      ? raw.weeklySaturdayEntries
      : [],
    notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
    subjectClerkAssignmentHistory: Array.isArray(raw.subjectClerkAssignmentHistory)
      ? raw.subjectClerkAssignmentHistory
      : [],
  };
}

export class LocalUnifiedPmsAdapter implements UnifiedPmsAdapter {
  readonly mode: DmsAdapterMode = 'local';

  getStatus(): DmsConnectionStatus {
    const hasEnvUrl = Boolean(import.meta.env?.VITE_SUPABASE_URL?.trim());
    const hasEnvKey = Boolean(import.meta.env?.VITE_SUPABASE_ANON_KEY?.trim());
    return {
      mode: 'local',
      supabaseConfigured: hasEnvUrl && hasEnvKey,
      connected: true,
      messageSi:
        'ව්‍යාපෘති ගොනු සහ ලේඛන දැනට දේශීය ඒකාබද්ධ ගබඩාවේ (Pre-Integration Local Adapter) සුරකිනු ලැබේ. පවතින Public 35 Firebase දත්ත වෙනස් නොකරයි.',
      messageEn:
        'Project folders and routing currently persist in the Pre-Integration Local Adapter without modifying live Firebase data or external Supabase tables.',
    };
  }

  async loadState(): Promise<UnifiedPmsState> {
    if (typeof localStorage === 'undefined') {
      return createInitialUnifiedPmsState();
    }
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return createInitialUnifiedPmsState();
      return normalizeState(JSON.parse(raw) as Partial<UnifiedPmsState>);
    } catch {
      return createInitialUnifiedPmsState();
    }
  }

  async saveState(state: UnifiedPmsState): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  }

  exportStateJson(state: UnifiedPmsState): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        schema: 'amc_unified_pms_v1',
        data: state,
      },
      null,
      2
    );
  }

  parseImportStateJson(raw: string): UnifiedPmsState {
    const parsed = JSON.parse(raw) as { data?: Partial<UnifiedPmsState> } & Partial<UnifiedPmsState>;
    const candidate = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    return normalizeState(candidate);
  }
}

/**
 * Contract stub for connecting to the central Lovable + Supabase DMS backend
 * once schema, RLS policies, and approved credentials are supplied.
 * Never embeds hardcoded Supabase URLs or service-role keys.
 */
export class SupabaseDmsAdapter implements UnifiedPmsAdapter {
  readonly mode: DmsAdapterMode = 'supabase';
  private readonly url: string;
  private readonly anonKey: string;

  constructor() {
    this.url = (import.meta.env?.VITE_SUPABASE_URL || '').trim();
    this.anonKey = (import.meta.env?.VITE_SUPABASE_ANON_KEY || '').trim();
  }

  getStatus(): DmsConnectionStatus {
    const configured = Boolean(this.url && this.anonKey);
    return {
      mode: 'supabase',
      supabaseConfigured: configured,
      connected: false,
      messageSi: configured
        ? 'Supabase වින්‍යාසය හඳුනාගෙන ඇත. නමුත් සජීවී Lovable DMS වගු සම්බන්ධ කිරීම පරිපාලක අනුමැතියෙන් පසු සිදු කළ යුතුය.'
        : 'Supabase DMS URL/Anon Key සකසා නොමැත (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).',
      messageEn: configured
        ? 'Supabase environment variables detected, pending verified DMS table mapping and approved migration.'
        : 'Supabase DMS credentials are not configured (set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY).',
    };
  }

  async loadState(): Promise<UnifiedPmsState> {
    throw new Error(
      'Supabase DMS direct backend integration is pending source schema verification and explicit migration approval. Switch VITE_DMS_ADAPTER_MODE=local to use the local pre-integration workspace.'
    );
  }

  async saveState(): Promise<void> {
    throw new Error(
      'Supabase DMS write path is intentionally disabled until the target schema, RLS policies, and backup are verified and approved.'
    );
  }

  exportStateJson(state: UnifiedPmsState): string {
    return new LocalUnifiedPmsAdapter().exportStateJson(state);
  }

  parseImportStateJson(raw: string): UnifiedPmsState {
    return new LocalUnifiedPmsAdapter().parseImportStateJson(raw);
  }
}

export function createDmsAdapter(): UnifiedPmsAdapter {
  const mode = (import.meta.env?.VITE_DMS_ADAPTER_MODE || 'local').trim().toLowerCase();
  if (mode === 'supabase') {
    return new SupabaseDmsAdapter();
  }
  return new LocalUnifiedPmsAdapter();
}

export const dmsAdapter: UnifiedPmsAdapter = createDmsAdapter();
