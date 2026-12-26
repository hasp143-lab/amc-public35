import { auth } from '../firebase';
import { AUTHORIZED_UID, OFFICER_UID } from '../config/authConfig';

export interface SetOfficerPasswordResult {
  success: boolean;
  message: string;
  officerUid?: string;
  error?: string;
}

/**
 * Invokes the secure Admin-only Officer password management endpoint.
 * Ensures the caller is signed in as the authorized Council Admin ('samantha'),
 * obtains a fresh Firebase ID Token, and sends it via Bearer authorization.
 */
export async function setOfficerPassword(newPassword: string): Promise<SetOfficerPasswordResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return {
      success: false,
      message: 'පරිපාලක පිවිසුමක් සොයාගත නොහැක. (No active Admin session found.)',
      error: 'Not authenticated',
    };
  }

  if (currentUser.uid !== AUTHORIZED_UID) {
    return {
      success: false,
      message: 'මෙම ක්‍රියාව සිදුකිරීමට අවසර ඇත්තේ පරිපාලක (Admin) හට පමණි. (Only the Council Admin may perform this action.)',
      error: 'Forbidden: non-admin caller',
    };
  }

  if (!newPassword || newPassword.length < 8) {
    return {
      success: false,
      message: 'මුරපදය අවම වශයෙන් අකුරු/ඉලක්කම් 8ක් විය යුතුය. (Password must be at least 8 characters.)',
      error: 'Password too short',
    };
  }

  try {
    const idToken = await currentUser.getIdToken(true);

    // Endpoint URL from environment or Cloud Functions default
    const functionUrl =
      import.meta.env.VITE_OFFICER_PASSWORD_FUNCTION_URL ||
      '/api/admin/set-officer-password';

    const response = await fetch(functionUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ password: newPassword }),
    });

    if (response.ok) {
      const data = await response.json();
      return {
        success: true,
        message: 'නිලධාරී මුරපදය සාර්ථකව යාවත්කාලීන කරන ලදී. (Officer password updated successfully.)',
        officerUid: data.officerUid || OFFICER_UID,
      };
    }

    const errData = await response.json().catch(() => ({}));
    return {
      success: false,
      message:
        errData.error ||
        `සේවාදායක ප්‍රතිචාරය: ${response.status} ${response.statusText}`,
      error: errData.error || `HTTP ${response.status}`,
    };
  } catch (networkErr: unknown) {
    // If running in development without the Cloud Function deployed yet
    return {
      success: false,
      message:
        'Cloud Function සේවාවට සම්බන්ධ වීමට නොහැකි විය. (Cloud Function endpoint not reachable yet; please deploy the functions index to Firebase when ready).',
      error: networkErr instanceof Error ? networkErr.message : String(networkErr),
    };
  }
}
