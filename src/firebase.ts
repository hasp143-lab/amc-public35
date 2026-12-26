import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { doc, Firestore, getDoc, getFirestore } from 'firebase/firestore/lite';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db: Firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const firebaseProjectConfig = firebaseConfig;

export async function ensureFirestoreNetwork(): Promise<void> {
  // firebase/firestore/lite uses stateless HTTPS REST calls directly with no persistent WebChannel socket.
}

export async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDoc(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error) {
      console.warn('Cloud Firestore connection check failed:', error.message);
    }
  }
}

void testConnection();
