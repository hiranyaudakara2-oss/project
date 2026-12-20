import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import fallbackFirebaseConfig from '../../firebase-applet-config.json';

function cleanConfigValue(value: string | undefined): string {
  return (value ?? '').trim();
}

export const firebaseConfig = {
  apiKey: cleanConfigValue(import.meta.env.VITE_FIREBASE_API_KEY || fallbackFirebaseConfig.apiKey),
  authDomain: cleanConfigValue(
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || fallbackFirebaseConfig.authDomain
  ),
  projectId: cleanConfigValue(
    import.meta.env.VITE_FIREBASE_PROJECT_ID || fallbackFirebaseConfig.projectId
  ),
  storageBucket: cleanConfigValue(
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || fallbackFirebaseConfig.storageBucket
  ),
  messagingSenderId: cleanConfigValue(
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
      fallbackFirebaseConfig.messagingSenderId
  ),
  appId: cleanConfigValue(import.meta.env.VITE_FIREBASE_APP_ID || fallbackFirebaseConfig.appId),
  firestoreDatabaseId: cleanConfigValue(
    import.meta.env.VITE_FIREBASE_DATABASE_ID || fallbackFirebaseConfig.firestoreDatabaseId
  ),
};

const hasValidConfig = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

const app = initializeApp(firebaseConfig);

function initFirestoreClient(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId || undefined;
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      databaseId
    );
  } catch {
    return databaseId ? getFirestore(app, databaseId) : getFirestore(app);
  }
}

export const db = initFirestoreClient();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Auth persistence setup warning:', err);
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function isOfflineError(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return message.includes('the client is offline') || message.includes('unavailable');
}

async function testConnection() {
  if (!hasValidConfig) {
    console.error('Please check your Firebase configuration.');
    return;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    console.warn('Device appears offline; Firestore will sync automatically once reconnected.');
    return;
  }

  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (!isOfflineError(error)) {
      return;
    }

    // Allow long-polling auto-detection to settle before reporting connectivity issues.
    await new Promise((resolve) => setTimeout(resolve, 2500));
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
    } catch (retryError) {
      if (isOfflineError(retryError)) {
        console.warn(
          'Unable to reach Cloud Firestore right now. Continuing in offline mode until the network or firewall allows access to firestore.googleapis.com.'
        );
      }
    }
  }
}

void testConnection();

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return { 'Content-Type': 'application/json' };
  const token = await user.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}
