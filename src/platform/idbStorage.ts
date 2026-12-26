import type { Storage } from '../app/ports';

/** Values in the browser's own database, which in the app is private to JRNL. */
export async function openStorage(name = 'jrnl'): Promise<Storage> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('values');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return {
    get: <T>(key: string) =>
      new Promise<T | undefined>((resolve, reject) => {
        const request = db.transaction('values').objectStore('values').get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }),
    set: (key, value) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction('values', 'readwrite', { durability: 'strict' });
        tx.objectStore('values').put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('Saving did not work'));
      }),
  };
}
