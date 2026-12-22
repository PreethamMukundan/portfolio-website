// ZeroLock mechanics, in the order they show on the project page: newest first, by when each was written
// (first added to the site, per git history). New posts go at the top.
// Each file exports one mechanic: { id, title, subtitle, description (card summary), featured, media: [], readTime, tags, blocks }.
import itemShop from './itemShop'
import itemData from './itemData'
import mvvmHud from './mvvmHud'
import characterSelector from './characterSelector'
import abilityUpgrades from './abilityUpgrades'
import movementCmc from './movementCmc'
import moverMovement from './moverMovement'
import gas from './gas'
import damageCalc from './damageCalc'
import telemetry from './telemetry'
import heroWorkbench from './heroWorkbench'
import predictedProjectiles from './predictedProjectiles'
import minimap from './minimap'
import itemProcs from './itemProcs'
import eosOnline from './eosOnline'
import targeting from './targeting'

const toArray = (media) => (Array.isArray(media) ? media : media ? [media] : [])

export default [
  targeting,          // 2026-11-23
  eosOnline,          // 2026-11-23
  itemProcs,          // 2026-11-23
  minimap,            // 2026-11-23
  predictedProjectiles, // 2026-11-23
  moverMovement,      // 2026-11-23
  heroWorkbench,      // 2026-11-23
  telemetry,          // 2026-11-23
  abilityUpgrades,    // 2026-01-16
  characterSelector,  // 2026-01-02
  mvvmHud,            // 2026-01-02
  itemData,           // 2025-12-29
  itemShop,           // 2025-12-29
  damageCalc,         // 2025-12-03
  gas,                // 2025-10-06
  movementCmc,        // 2025-10-06
].map((m) => ({ ...m, media: toArray(m.media) }))
