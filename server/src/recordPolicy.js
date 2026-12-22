import { activeOverride, currentPlan } from './broadcastSchedule.js'

export function shouldSaveLive({ schedule, liveSource, now }) {
  if (liveSource === 'tools' || activeOverride(schedule, now)) return schedule?.saveVideo === true
  const plan = currentPlan(schedule, now)
  if (plan) return plan.recordReplay === true
  return schedule?.saveVideo === true
}
