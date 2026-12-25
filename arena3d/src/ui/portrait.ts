import { asset } from '../host'
import type { Fighter } from '../game/logic/roster'

export const portrait = (f: Fighter) => asset(`portraits/${f.id}.jpg`)
