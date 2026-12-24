export function recordBurnEnabled(env = process.env) {
  return String(env.RECORD_BURN ?? '1') !== '0'
}

export function recordBurnAllowed({ env = process.env, schedule = {} } = {}) {
  return recordBurnEnabled(env) && schedule?.recordBurn === true
}
