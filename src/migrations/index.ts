import * as migration_20261126_220429_initial from './20261126_220429_initial'
import * as migration_20261201_131728_c03_publication_registry_localization from './20261201_131728_c03_publication_registry_localization'

export const migrations = [
  {
    up: migration_20261126_220429_initial.up,
    down: migration_20261126_220429_initial.down,
    name: '20261126_220429_initial',
  },
  {
    up: migration_20261201_131728_c03_publication_registry_localization.up,
    down: migration_20261201_131728_c03_publication_registry_localization.down,
    name: '20261201_131728_c03_publication_registry_localization',
  },
]
