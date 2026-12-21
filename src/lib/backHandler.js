const backHandlers = [];

/**
 * Daftarkan handler tombol Back Android (LIFO — modal paling atas ditutup duluan).
 * Mengembalikan fungsi unregister untuk dipanggil saat unmount / tutup modal.
 */
export function registerBackHandler(handler) {
  if (typeof handler !== 'function') return () => {};
  backHandlers.push(handler);
  return () => {
    const idx = backHandlers.lastIndexOf(handler);
    if (idx !== -1) backHandlers.splice(idx, 1);
  };
}

/**
 * Jalankan handler Back paling atas jika ada.
 * Return true jika sudah ditangani (mis. menutup modal/tab).
 */
export function consumeBackHandler() {
  if (backHandlers.length === 0) return false;
  const topHandler = backHandlers[backHandlers.length - 1];
  try {
    const handled = topHandler();
    return handled !== false;
  } catch {
    return false;
  }
}
