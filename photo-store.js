(function () {
  'use strict';

  const databaseName = 'winter-memory-tree';
  const storeName = 'memories';

  function create(options) {
    const settings = Object.assign({ maxPhotos: 10, maxDimension: 720, quality: 0.78 }, options || {});
    const session = new Map();
    let databasePromise = null;
    let persistent = false;
    try { persistent = Boolean(window.indexedDB); } catch { /* Session-only storage remains available. */ }

    function openDatabase() {
      if (!persistent) return Promise.reject(new Error('IndexedDB unavailable'));
      if (!databasePromise) {
        databasePromise = new Promise((resolve, reject) => {
          let failed = false;
          const request = indexedDB.open(databaseName, 1);
          request.onupgradeneeded = () => {
            const database = request.result;
            if (!database.objectStoreNames.contains(storeName)) database.createObjectStore(storeName, { keyPath: 'id' });
          };
          request.onsuccess = () => {
            if (failed) { request.result.close(); return; }
            request.result.onversionchange = () => { request.result.close(); databasePromise = null; };
            resolve(request.result);
          };
          request.onerror = () => { failed = true; reject(request.error || new Error('Could not open photo storage')); };
          request.onblocked = () => { failed = true; reject(new Error('Photo storage is blocked by another tab')); };
        }).catch((error) => {
          persistent = false;
          databasePromise = null;
          throw error;
        });
      }
      return databasePromise;
    }

    function requestValue(request) {
      return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error('Photo storage request failed'));
      });
    }

    async function runTransaction(mode, action) {
      const database = await openDatabase();
      return new Promise((resolve, reject) => {
        const transaction = database.transaction(storeName, mode);
        const store = transaction.objectStore(storeName);
        let value;
        try { value = action(store); }
        catch (error) { reject(error); return; }
        transaction.oncomplete = () => resolve(value);
        transaction.onerror = () => reject(transaction.error || new Error('Photo storage transaction failed'));
        transaction.onabort = () => reject(transaction.error || new Error('Photo storage transaction was cancelled'));
      });
    }

    async function list() {
      if (!persistent) return Array.from(session.values()).sort((a, b) => a.createdAt - b.createdAt);
      try {
        const database = await openDatabase();
        const transaction = database.transaction(storeName, 'readonly');
        const records = await requestValue(transaction.objectStore(storeName).getAll());
        records.forEach((record) => session.set(record.id, record));
        return records.sort((a, b) => a.createdAt - b.createdAt);
      } catch {
        persistent = false;
        return Array.from(session.values()).sort((a, b) => a.createdAt - b.createdAt);
      }
    }

    function decodeImage(file) {
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => resolve({ image, close: () => URL.revokeObjectURL(url) });
        image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not decode photo')); };
        image.src = url;
      });
    }

    function imageBlob(file) {
      const bitmapPromise = typeof createImageBitmap === 'function' ?
        createImageBitmap(file, { imageOrientation: 'from-image' }).then((image) => ({ image, close: () => image.close() })).catch(() => decodeImage(file)) :
        decodeImage(file);
      return bitmapPromise.then(({ image, close }) => {
        const scale = Math.min(1, settings.maxDimension / Math.max(image.width, image.height));
        const width = Math.max(1, Math.round(image.width * scale));
        const height = Math.max(1, Math.round(image.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) { close(); throw new Error('Image canvas is unavailable'); }
        context.fillStyle = '#f5efdf';
        context.fillRect(0, 0, width, height);
        try { context.drawImage(image, 0, 0, width, height); }
        finally { close(); }
        return new Promise((resolve, reject) => {
          canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not compress photo')), 'image/jpeg', settings.quality);
        });
      });
    }

    async function add(files) {
      const candidates = Array.from(files || []).filter((file) => file && /^image\//i.test(file.type));
      const current = await list();
      const slots = Math.max(0, settings.maxPhotos - current.length);
      const accepted = candidates.slice(0, slots);
      let rejected = (files ? Array.from(files).length : 0) - accepted.length;
      const saved = [];

      for (const file of accepted) {
        try {
          const blob = await imageBlob(file);
          const id = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
          const record = {
            id,
            blob,
            caption: Array.from((file.name || '一段回忆').replace(/\.[^.]+$/, '').trim()).slice(0, 28).join('') || '一段回忆',
            createdAt: Date.now(),
          };
          try {
            if (persistent) await runTransaction('readwrite', (store) => store.put(record));
          } catch {
            persistent = false;
          }
          session.set(record.id, record);
          saved.push(record);
        } catch {
          rejected += 1;
        }
      }
      return { saved, rejected, persistent };
    }

    async function remove(id) {
      if (persistent || databasePromise) await runTransaction('readwrite', (store) => store.delete(id));
      session.delete(id);
    }

    async function clear() {
      if (persistent || databasePromise) await runTransaction('readwrite', (store) => store.clear());
      session.clear();
    }

    function close() {
      if (databasePromise) databasePromise.then((database) => database.close()).catch(() => {});
      databasePromise = null;
    }

    return { list, add, remove, clear, close, get persistent() { return persistent; } };
  }

  window.ChristmasPhotoStore = { create };
})();
