// Límite de intentos fallidos de login. La cuenta vive en la memoria del proceso: en Vercel cada
// instancia lleva la suya, así que frena los intentos en serie pero no es una garantía absoluta.

const WINDOW_MS = 15 * 60 * 1000;
const MAX_KEYS = 5000;

export const MAX_FAILURES_PER_ACCOUNT = 5;
export const MAX_FAILURES_PER_IP = 20;

export class LoginLimiter {
  constructor(now = Date.now) {
    this.now = now;
    this.failures = new Map(); // clave → { count, since }
  }

  // La cuenta se combina con la IP: así, alguien de afuera no puede dejar sin acceso al dueño
  keys(ip, email) {
    return [
      [`${ip}|${email}`, MAX_FAILURES_PER_ACCOUNT],
      [ip, MAX_FAILURES_PER_IP],
    ];
  }

  current(key) {
    const entry = this.failures.get(key);
    if (!entry) return null;
    if (this.now() - entry.since >= WINDOW_MS) {
      this.failures.delete(key);
      return null;
    }
    return entry;
  }

  /** Minutos que faltan para poder volver a intentar; 0 si se puede intentar ahora. */
  minutesBlocked(ip, email) {
    let wait = 0;
    for (const [key, max] of this.keys(ip, email)) {
      const entry = this.current(key);
      if (entry && entry.count >= max) {
        wait = Math.max(wait, Math.ceil((entry.since + WINDOW_MS - this.now()) / 60000));
      }
    }
    return wait;
  }

  recordFailure(ip, email) {
    for (const [key] of this.keys(ip, email)) {
      const entry = this.current(key);
      if (entry) entry.count += 1;
      else this.failures.set(key, { count: 1, since: this.now() });
    }
    // Un Map conserva el orden de inserción: se descartan las claves más viejas
    while (this.failures.size > MAX_KEYS) this.failures.delete(this.failures.keys().next().value);
  }

  recordSuccess(ip, email) {
    this.failures.delete(`${ip}|${email}`);
  }
}

/** IP del visitante. En Vercel la informa la plataforma en x-real-ip (el cliente no la puede inventar). */
export function clientIp(req) {
  const forwarded = process.env.VERCEL ? req.headers['x-real-ip'] : undefined;
  return String(forwarded || req.socket?.remoteAddress || 'desconocida');
}
