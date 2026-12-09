import type { AppDatabase } from './types';
import { emptyDatabase } from './databaseValidation';

/** Compatibility export: production never initializes sample personnel. */
export function createSeedDatabase(): AppDatabase {
  return emptyDatabase();
}
