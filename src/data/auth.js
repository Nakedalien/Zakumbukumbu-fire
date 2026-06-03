import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, isFirebaseConfigured, requireFirebase } from './firebase';

const authStorageKey = 'zakumbukumbu:creator-account:v2';

function emitAuthChange() {
  window.dispatchEvent(new Event('zakumbukumbu-auth-change'));
}

function readSession() {
  try {
    return JSON.parse(localStorage.getItem(authStorageKey) || 'null');
  } catch {
    localStorage.removeItem(authStorageKey);
    return null;
  }
}

function saveSession(session) {
  localStorage.setItem(authStorageKey, JSON.stringify(session));
  emitAuthChange();
}

function clearSession() {
  localStorage.removeItem(authStorageKey);
  emitAuthChange();
}

function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

function fallbackName(user) {
  return user.displayName || user.email?.split('@')[0] || 'Creator';
}

function sessionFromProfile(user, profile) {
  return {
    token: user.uid,
    user: {
      id: user.uid,
      name: profile.name || fallbackName(user),
      email: profile.email || user.email || '',
      role: profile.role || 'creator',
    },
  };
}

async function saveUserProfile(user, profile) {
  await setDoc(doc(db, 'users', user.uid), {
    id: user.uid,
    name: profile.name,
    email: profile.email,
    role: profile.role || 'creator',
    updated_at: serverTimestamp(),
    created_at: profile.created_at || serverTimestamp(),
  }, { merge: true });
}

async function getUserProfile(user) {
  const userRef = doc(db, 'users', user.uid);
  const snapshot = await getDoc(userRef);

  if (snapshot.exists()) {
    const profile = snapshot.data();
    const normalizedProfile = {
      id: user.uid,
      name: profile.name || fallbackName(user),
      email: profile.email || user.email || '',
      role: profile.role || 'creator',
      created_at: profile.created_at,
    };

    await saveUserProfile(user, normalizedProfile);
    return normalizedProfile;
  }

  const profile = {
    id: user.uid,
    name: fallbackName(user),
    email: user.email || '',
    role: 'creator',
  };

  await saveUserProfile(user, profile);
  return profile;
}

if (isFirebaseConfigured) {
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      clearSession();
      return;
    }

    try {
      saveSession(sessionFromProfile(user, await getUserProfile(user)));
    } catch {
      saveSession(sessionFromProfile(user, {
        name: fallbackName(user),
        email: user.email || '',
        role: 'creator',
      }));
    }
  });
}

export function getAuthSession() {
  return readSession();
}

export function getCurrentCreator() {
  return readSession()?.user || null;
}

export function isMemorialCreator(memorial) {
  const creator = getCurrentCreator();
  return Boolean(creator?.role === 'admin' || (creator?.id && memorial?.creator_account_id === creator.id));
}

export async function registerCreatorAccount(input) {
  const { auth: firebaseAuth } = requireFirebase();
  const name = input.name.trim();
  const email = normalizeEmail(input.email);
  const credential = await createUserWithEmailAndPassword(firebaseAuth, email, input.password);

  await updateProfile(credential.user, { displayName: name });

  const profile = {
    id: credential.user.uid,
    name,
    email,
    role: 'creator',
  };

  await saveUserProfile(credential.user, profile);

  const session = sessionFromProfile(credential.user, profile);
  saveSession(session);
  return session;
}

export async function loginCreatorAccount(input) {
  const { auth: firebaseAuth } = requireFirebase();
  const credential = await signInWithEmailAndPassword(
    firebaseAuth,
    normalizeEmail(input.email),
    input.password,
  );
  const session = sessionFromProfile(credential.user, await getUserProfile(credential.user));

  saveSession(session);
  return session;
}

export async function logoutCreatorAccount() {
  try {
    if (isFirebaseConfigured) {
      await signOut(auth);
    }
  } finally {
    clearSession();
  }
}
