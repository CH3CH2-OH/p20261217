export function recordBurnEnabled(env = process.env) {
  return String(env.RECORD_BURN ?? '1') !== '0'
}
