import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { getCurrentCreator, isMemorialCreator } from './auth';
import { requireFirebase } from './firebase';

const collections = {
  memorials: 'memorials',
  eulogies: 'eulogy_entries',
  photos: 'memorial_photos',
};

export function canManageMemorial(memorial) {
  return isMemorialCreator(memorial);
}

function makeId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function toIsoDate(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  return '';
}

function fromSnapshot(snapshot) {
  const data = snapshot.data();

  return {
    id: snapshot.id,
    ...data,
    created_at: toIsoDate(data.created_at),
  };
}

function formatDate(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(value));
}

function formatWrittenDate(value) {
  if (!value) return '';
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(value));
}

function sortNewestFirst(a, b) {
  return new Date(b.created_at) - new Date(a.created_at);
}

function sortPhotos(a, b) {
  return Number(a.position || 0) - Number(b.position || 0) || new Date(a.created_at) - new Date(b.created_at);
}

function withDisplayFields(memorial) {
  const born = formatDate(memorial.born_on);
  const died = formatDate(memorial.died_on);
  const photos = Array.isArray(memorial.photos) ? [...memorial.photos].sort(sortPhotos) : [];
  const eulogies = Array.isArray(memorial.eulogies) ? memorial.eulogies : [];

  return {
    ...memorial,
    photos,
    eulogies: eulogies
      .filter((eulogy) => eulogy.published !== false)
      .map((eulogy) => ({
        ...eulogy,
        created_at: toIsoDate(eulogy.created_at),
        written_at: formatWrittenDate(eulogy.created_at),
      }))
      .sort(sortNewestFirst),
    image_url: memorial.image_url || photos[0]?.image_url || '',
    lifespan: born || died ? `${born || 'Unknown'} - ${died || 'Present'}` : 'Dates not provided',
    donation_mpesa: memorial.donation_mpesa || '',
    donation_bank: memorial.donation_bank || '',
    donation_paypal: memorial.donation_paypal || '',
  };
}

function attachRelations(memorials, eulogies, photos) {
  return memorials.map((memorial) => withDisplayFields({
    ...memorial,
    eulogies: eulogies.filter((eulogy) => eulogy.memorial_id === memorial.id),
    photos: photos.filter((photo) => photo.memorial_id === memorial.id),
  }));
}

function safeFileName(fileName) {
  const [name, extension = 'jpg'] = fileName.split(/\.(?=[^.]+$)/);
  const safeName = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '') || 'photo';
  const safeExtension = extension.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
  return `${safeName}.${safeExtension}`;
}

function getNewMemorialPhotoFiles(input) {
  return [input.cover_photo, ...(input.gallery_photos || [])].filter(Boolean);
}

function getAdditionalPhotoFiles(input) {
  return [...(input.gallery_photos || [])].filter(Boolean);
}

async function uploadPhotoFile(firebaseStorage, file, memorialId, slug, position) {
  const photoId = makeId();
  const storagePath = `memorial-photos/${memorialId}/${Date.now()}-${position}-${safeFileName(file.name)}`;
  const photoRef = ref(firebaseStorage, storagePath);

  await uploadBytes(photoRef, file, {
    contentType: file.type || 'application/octet-stream',
    customMetadata: {
      memorialId,
      slug,
    },
  });

  return {
    id: photoId,
    memorial_id: memorialId,
    image_url: await getDownloadURL(photoRef),
    storage_path: storagePath,
    caption: file.name,
    position,
    created_at: new Date().toISOString(),
  };
}

async function deleteStorageFile(firebaseStorage, storagePath) {
  if (!storagePath) return;

  try {
    await deleteObject(ref(firebaseStorage, storagePath));
  } catch (error) {
    if (error.code !== 'storage/object-not-found') {
      throw error;
    }
  }
}

function photoWriteData(photo) {
  return {
    id: photo.id,
    memorial_id: photo.memorial_id,
    image_url: photo.image_url,
    storage_path: photo.storage_path,
    caption: photo.caption,
    position: photo.position,
    created_at: serverTimestamp(),
  };
}

function eulogyWriteData(input, memorialId) {
  const id = makeId();

  return {
    id,
    memorial_id: memorialId,
    author_name: input.author_name.trim(),
    story: input.story.trim(),
    published: true,
    created_at: serverTimestamp(),
  };
}

async function getPhotosForMemorial(firebaseDb, memorialId) {
  const snapshot = await getDocs(query(
    collection(firebaseDb, collections.photos),
    where('memorial_id', '==', memorialId),
  ));

  return snapshot.docs.map(fromSnapshot).sort(sortPhotos);
}

async function getEulogiesForMemorial(firebaseDb, memorialId, publishedOnly = true) {
  const snapshot = await getDocs(query(
    collection(firebaseDb, collections.eulogies),
    where('memorial_id', '==', memorialId),
  ));
  const eulogies = snapshot.docs.map(fromSnapshot);

  return (publishedOnly ? eulogies.filter((eulogy) => eulogy.published !== false) : eulogies).sort(sortNewestFirst);
}

async function getMemorialWithRelations(firebaseDb, memorial) {
  const [eulogies, photos] = await Promise.all([
    getEulogiesForMemorial(firebaseDb, memorial.id),
    getPhotosForMemorial(firebaseDb, memorial.id),
  ]);

  return withDisplayFields({ ...memorial, eulogies, photos });
}

async function getMemorialById(firebaseDb, memorialId) {
  const snapshot = await getDoc(doc(firebaseDb, collections.memorials, memorialId));

  if (!snapshot.exists()) return null;

  const memorial = fromSnapshot(snapshot);
  return memorial.published === false ? null : getMemorialWithRelations(firebaseDb, memorial);
}

export function makeSlug(value) {
  const base = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');

  return `${base || 'memorial'}-${Date.now().toString(36)}`;
}

export async function getMemorials() {
  const { db: firebaseDb } = requireFirebase();
  const [memorialSnapshot, eulogySnapshot, photoSnapshot] = await Promise.all([
    getDocs(query(collection(firebaseDb, collections.memorials), where('published', '==', true))),
    getDocs(query(collection(firebaseDb, collections.eulogies), where('published', '==', true))),
    getDocs(collection(firebaseDb, collections.photos)),
  ]);
  const memorials = memorialSnapshot.docs.map(fromSnapshot).sort(sortNewestFirst);
  const eulogies = eulogySnapshot.docs.map(fromSnapshot).sort(sortNewestFirst);
  const photos = photoSnapshot.docs.map(fromSnapshot).sort(sortPhotos);

  return attachRelations(memorials, eulogies, photos);
}

export async function getMemorialBySlug(slug) {
  const { db: firebaseDb } = requireFirebase();
  const snapshot = await getDocs(query(
    collection(firebaseDb, collections.memorials),
    where('slug', '==', slug),
    limit(1),
  ));

  if (snapshot.empty) return null;

  const memorial = fromSnapshot(snapshot.docs[0]);
  if (memorial.published === false) return null;

  return getMemorialWithRelations(firebaseDb, memorial);
}

async function createMemorial(input) {
  const { db: firebaseDb, storage: firebaseStorage } = requireFirebase();
  const creator = getCurrentCreator();

  if (!creator) {
    throw new Error('Please log in or create a creator account before creating a memorial.');
  }

  const memorialRef = doc(collection(firebaseDb, collections.memorials));
  const memorialId = memorialRef.id;
  const slug = makeSlug(input.full_name);
  const memorialData = {
    id: memorialId,
    creator_account_id: creator.id,
    full_name: input.full_name.trim(),
    slug,
    born_on: input.born_on || null,
    died_on: input.died_on || null,
    image_url: '',
    summary: input.summary.trim(),
    donation_mpesa: input.donation_mpesa?.trim() || '',
    donation_bank: input.donation_bank?.trim() || '',
    donation_paypal: input.donation_paypal?.trim() || '',
    published: true,
    created_at: serverTimestamp(),
  };
  const uploadedPhotos = [];

  await setDoc(memorialRef, memorialData);

  try {
    for (const [index, file] of getNewMemorialPhotoFiles(input).entries()) {
      uploadedPhotos.push(await uploadPhotoFile(firebaseStorage, file, memorialId, slug, index));
    }

    const batch = writeBatch(firebaseDb);
    const eulogy = eulogyWriteData(input, memorialId);

    if (uploadedPhotos[0]) {
      batch.update(memorialRef, { image_url: uploadedPhotos[0].image_url });
    }

    uploadedPhotos.forEach((photo) => {
      batch.set(doc(firebaseDb, collections.photos, photo.id), photoWriteData(photo));
    });

    batch.set(doc(firebaseDb, collections.eulogies, eulogy.id), eulogy);
    await batch.commit();

    return getMemorialById(firebaseDb, memorialId);
  } catch (error) {
    await Promise.allSettled(uploadedPhotos.map((photo) => deleteStorageFile(firebaseStorage, photo.storage_path)));
    await deleteDoc(memorialRef).catch(() => {});
    throw error;
  }
}

async function addEulogyToMemorial(input) {
  const { db: firebaseDb, storage: firebaseStorage } = requireFirebase();
  const memorialSnapshot = await getDoc(doc(firebaseDb, collections.memorials, input.memorial_id));

  if (!memorialSnapshot.exists()) {
    throw new Error('Memorial not found.');
  }

  const memorial = fromSnapshot(memorialSnapshot);
  const existingPhotos = await getPhotosForMemorial(firebaseDb, memorial.id);
  const nextPosition = existingPhotos.reduce((max, photo) => Math.max(max, Number(photo.position || 0)), -1) + 1;
  const uploadedPhotos = [];

  try {
    for (const [index, file] of getAdditionalPhotoFiles(input).entries()) {
      uploadedPhotos.push(await uploadPhotoFile(firebaseStorage, file, memorial.id, memorial.slug, nextPosition + index));
    }

    const batch = writeBatch(firebaseDb);
    const eulogy = eulogyWriteData(input, memorial.id);

    uploadedPhotos.forEach((photo) => {
      batch.set(doc(firebaseDb, collections.photos, photo.id), photoWriteData(photo));
    });

    batch.set(doc(firebaseDb, collections.eulogies, eulogy.id), eulogy);
    await batch.commit();

    return getMemorialById(firebaseDb, memorial.id);
  } catch (error) {
    await Promise.allSettled(uploadedPhotos.map((photo) => deleteStorageFile(firebaseStorage, photo.storage_path)));
    throw error;
  }
}

export async function createEulogy(input) {
  const isExistingMemorial = input.memorial_id && input.memorial_id !== 'new';
  return isExistingMemorial ? addEulogyToMemorial(input) : createMemorial(input);
}

export async function deleteEulogyEntry(memorialId, eulogyId) {
  if (!memorialId || !eulogyId) {
    throw new Error('Eulogy not found.');
  }

  const { db: firebaseDb } = requireFirebase();
  await deleteDoc(doc(firebaseDb, collections.eulogies, eulogyId));
  return true;
}

export async function deleteMemorialPhoto(memorialId, photoId) {
  if (!memorialId || !photoId || photoId === 'cover-photo') {
    throw new Error('Photo not found.');
  }

  const { db: firebaseDb, storage: firebaseStorage } = requireFirebase();
  const memorialRef = doc(firebaseDb, collections.memorials, memorialId);
  const photoRef = doc(firebaseDb, collections.photos, photoId);
  const [memorialSnapshot, photoSnapshot, photos] = await Promise.all([
    getDoc(memorialRef),
    getDoc(photoRef),
    getPhotosForMemorial(firebaseDb, memorialId),
  ]);

  if (!memorialSnapshot.exists() || !photoSnapshot.exists()) {
    throw new Error('Photo not found.');
  }

  const memorial = fromSnapshot(memorialSnapshot);
  const photo = fromSnapshot(photoSnapshot);
  const nextPhotos = photos.filter((item) => item.id !== photo.id);
  const batch = writeBatch(firebaseDb);

  batch.delete(photoRef);

  if (memorial.image_url === photo.image_url) {
    batch.update(memorialRef, { image_url: nextPhotos[0]?.image_url || '' });
  }

  await batch.commit();
  await deleteStorageFile(firebaseStorage, photo.storage_path);

  return true;
}

export async function deleteMemorial(memorialId) {
  if (!memorialId) {
    throw new Error('Memorial not found.');
  }

  const { db: firebaseDb, storage: firebaseStorage } = requireFirebase();
  const [eulogies, photos] = await Promise.all([
    getEulogiesForMemorial(firebaseDb, memorialId, false),
    getPhotosForMemorial(firebaseDb, memorialId),
  ]);
  const batch = writeBatch(firebaseDb);

  eulogies.forEach((eulogy) => {
    batch.delete(doc(firebaseDb, collections.eulogies, eulogy.id));
  });

  photos.forEach((photo) => {
    batch.delete(doc(firebaseDb, collections.photos, photo.id));
  });

  batch.delete(doc(firebaseDb, collections.memorials, memorialId));
  await batch.commit();
  await Promise.allSettled(photos.map((photo) => deleteStorageFile(firebaseStorage, photo.storage_path)));

  return true;
}

export const getEulogies = getMemorials;
export const getEulogyBySlug = getMemorialBySlug;
