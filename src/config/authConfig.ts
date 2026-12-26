/**
 * Single authorized user configuration for Anuradhapura Municipal Council Public 35.
 * NOTE: Never store or hardcode any password here. Password verification is handled
 * exclusively by Google Firebase Authentication servers.
 */
export const AUTHORIZED_USERNAME = 'samantha';
export const AUTHORIZED_AUTH_EMAIL = 'samantha@amc-public35.local';

/**
 * Exact Firebase Authentication UID of the single authorized 'samantha' Admin user account.
 * Server-side firestore.rules enforces this exact UID on every read and write.
 */
export const AUTHORIZED_UID = 'VX25QiJsTyOdgqhjtdLeIlWQmDi2';

/**
 * Single shared Council Officer user configuration for Anuradhapura Municipal Council Public 35.
 * Strictly view-only on screen. No print, download, export, create, edit, or delete capabilities.
 */
export const OFFICER_USERNAME = 'officer';
export const OFFICER_AUTH_EMAIL = 'officer@amc-public35.local';

/**
 * Exact Firebase Authentication UID of the shared Council Officer account.
 * Securely provisioned in Firebase Authentication. Server-side firestore.rules enforces
 * this exact UID on every read, with all mutations strictly rejected.
 */
export const OFFICER_UID = 'JSNHBxBRlxXWdQcdwYfctRF2du63';

/**
 * Shared Public View-Only user configuration for Anuradhapura Municipal Council Public 35.
 * Strictly view-only on screen. No print, download, export, create, edit, or delete capabilities.
 */
export const PUBLIC_USERNAME = 'public';
export const PUBLIC_AUTH_EMAIL = 'public@amc-public35.local';

/**
 * Exact Firebase Authentication UID of the shared Public View-Only account.
 * Server-side firestore.rules enforces read-only access on every read, with all mutations strictly rejected.
 */
export const PUBLIC_UID = 'V7eVNfWVEoS9Dj2lkMs3JjgewWb2';

export type UserRole = 'admin' | 'officer';


