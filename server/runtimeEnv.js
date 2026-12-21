let runtimeEnv = {};

export function setRuntimeEnv(env) {
  runtimeEnv = env && typeof env === 'object' ? env : {};
}

export function getEnv(key) {
  if (runtimeEnv && runtimeEnv[key] !== undefined && runtimeEnv[key] !== null) {
    return String(runtimeEnv[key]);
  }
  if (typeof process !== 'undefined' && process.env && process.env[key] !== undefined) {
    return String(process.env[key]);
  }
  return '';
}
