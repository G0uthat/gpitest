import type { AppDatabase } from './types';
const required = ['years','periods','people','profiles','pays','attendance','justifications','adjustments','documents','events','relations','calculations','audit'] as const;
export function validateDatabase(value: unknown): AppDatabase {
  if (!value || typeof value !== 'object') throw new Error('Base de datos inválida');
  const v = value as AppDatabase;
  for (const key of required) if (!Array.isArray(v[key])) throw new Error(`Falta la colección ${key}`);
  if (!v.settings || typeof v.settings !== 'object') throw new Error('Configuración ausente');
  return v;
}
export function emptyDatabase(): AppDatabase {
  return {years:[2026], periods:[],people:[],profiles:[],pays:[],attendance:[],justifications:[],adjustments:[],documents:[],workerDocs:[],workerSecurityLogs:[],events:[],relations:[],calculations:[],audit:[],settings:{theme:'dark',corporateTheme:'unified',hoverHelp:true,passwordHash:'',passwordPromptCompleted:false,idleMinutes:15,holidays:[]}};
}
