let audioCtx = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;

  if (!audioCtx || audioCtx.state === 'closed') {
    audioCtx = new AudioContextClass();
  }
  return audioCtx;
}

export function unlockAudio() {
  try {
    const ctx = getAudioContext();
    if (!ctx || ctx.state === 'running') return;

    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      Promise.resolve(ctx.resume()).catch(() => {});
    }

    // Pancingan 1-sample hening agar Web Audio benar-benar kebuka di iOS Safari
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.onended = () => {
      source.disconnect();
    };
    source.start(0);
  } catch {
    // Abaikan jika browser membatasi audio
  }
}

async function getReadyContext() {
  const ctx = getAudioContext();
  if (!ctx) return null;

  if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
    await Promise.race([
      Promise.resolve(ctx.resume()).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 250)),
    ]);
  }

  return ctx.state === 'running' ? ctx : null;
}

function playTone(ctx, { type, frequency, startTime, duration, volume }) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const attack = Math.min(0.005, duration * 0.25);

  osc.type = type;
  osc.frequency.setValueAtTime(frequency, startTime);

  gain.gain.setValueAtTime(0.001, startTime);
  gain.gain.linearRampToValueAtTime(volume, startTime + attack);
  gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };

  osc.start(startTime);
  osc.stop(startTime + duration + 0.005);
}

// Bunyi "BIIP!" jernih saat scan / input manual berhasil
export async function playSuccessBeep() {
  try {
    const ctx = await getReadyContext();
    if (!ctx) return;

    playTone(ctx, {
      type: 'sine',
      frequency: 1800,
      startTime: ctx.currentTime,
      duration: 0.16,
      volume: 0.5,
    });
  } catch (err) {
    console.warn('Audio beep diblokir browser:', err);
  }
}

// Bunyi "TUUT-TUUT!" rendah saat error / dobel scan
export async function playErrorBeep() {
  try {
    const ctx = await getReadyContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    [0, 0.18].forEach((offset) => {
      playTone(ctx, {
        type: 'sawtooth',
        frequency: 320,
        startTime: now + offset,
        duration: 0.14,
        volume: 0.4,
      });
    });
  } catch (err) {
    console.warn('Audio beep diblokir browser:', err);
  }
}