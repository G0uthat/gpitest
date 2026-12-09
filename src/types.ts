export const MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

export type ModuleName =
  | 'Inicio'
  | 'Sueldos'
  | 'Personal'
  | 'Asistencia'
  | 'Calendario de oficina'
  | 'Lectura de documentos'
  | 'Descuentos y horas extras'
  | 'Historial'
  | 'Reportes'
  | 'Papelera'
  | 'Configuración';

export interface Period {
  id: number;
  anio: number;
  mes: string;
  cerrado: number; // 0 | 1
  eliminado: number; // 0 | 1
}

export interface Person {
  id: string;
  dni: string;
  apellidos: string;
  nombres: string;
}

export interface PlanillaConfig {
  activo: boolean;
  empresa: string;
  cargo: string;
  proyecto: string;
  sueldo: string;
  desdePeriodo?: string; // YYYY-MM
}

export interface RhConfig {
  activo: boolean;
  empresa: string;
  cargo: string;
  proyecto: string;
  sueldo: string;
  modo: 'mes' | 'rango' | 'permanente';
  desde?: string; // YYYY-MM-DD
  hasta?: string; // YYYY-MM-DD
  periodoUnico?: number;
}

export interface PersonProfile {
  persona: string;
  nacimiento: string;
  observaciones: string;
  foto?: string;
  planillaFija?: PlanillaConfig;
  rhConfig?: RhConfig;
}

export type WorkerDocumentCategory = 'DNI' | 'CV' | 'Contrato' | 'Certificado' | 'Otro';

export interface WorkerDocumentMeta {
  id: string;
  persona: string;
  categoria: WorkerDocumentCategory;
  nombre: string;
  mimeType: string;
  sizeBytes: number;
  fechaSubida: string;
  sha256: string;
  almacen: 'pc_hidden' | 'indexeddb';
}

export type WorkerLogCategory =
  | 'personal'
  | 'sueldo'
  | 'asistencia'
  | 'documento'
  | 'seguridad'
  | 'sistema';

export interface WorkerSecurityLogEntry {
  id: string;
  fecha: string;
  accion: string;
  trabajador: string;
  personaId?: string;
  categoria?: WorkerLogCategory;
  motivo?: string;
  empresa?: string;
  detalle: string;
  hashPrev: string;
  hash: string;
}

export interface BankDetails {
  'Fecha de ingreso'?: string;
  BCP?: string;
  Interbank?: string;
  BBVA?: string;
  CCI?: string;
  Moneda?: string;
}

export interface PaymentReceipt {
  nombre: string;
  dataUrl: string;
  fecha: string;
}

export interface PayRawData {
  fila?: number;
  original?: (string | number | null)[];
  formulas?: Record<string, string>;
  banco?: BankDetails;
  comprobante?: PaymentReceipt;
}

export interface LiquidationRuleInput {
  dias: string;
  jornada: string;
  tarifa: string;
  factor: string;
  trabajados: string;
  asistencia: 'si' | 'no';
  origen?: string;
  total_acordado?: string;
}

export interface LiquidationResult {
  base: string;
  tarifa: string;
  tarifa_extra: string;
  descuento: string;
  extra: string;
  otros: string;
  adicionales: string;
  pago: string;
}

export interface LiquidationDetail {
  regla: LiquidationRuleInput;
  relacion: {
    origen: string;
    total: string;
    pago_origen: string;
    base_resultante: string;
  } | null;
  resultado: LiquidationResult;
  faltas_h: string;
  extras_h: string;
  pendientes: number;
  asistencia: string[];
  ajustes: { id: string; tipo: string; concepto: string; importe: string }[];
  detalle_faltas?: {
    fecha: string;
    tipo: 'Inasistencia' | 'Horas faltantes';
    minutos_faltantes: number;
    importe: string;
    nota: string;
  }[];
  aviso: string;
}

export interface PayLink {
  id: string;
  periodo: number;
  persona: string;
  empresa: string;
  regimen: string;
  cargo: string;
  proyecto: string;
  sueldo: string;
  descuento: string;
  extra: string;
  monto: string;
  estado: string; // 'Pendiente' | 'PAGADO'
  datos: string; // JSON string of PayRawData
  regla: string; // JSON string of LiquidationDetail
  eliminado: number;
  vinculo: string;
  condicion: string; // JSON string of saved rule condition
  estado_laboral: string;
  importe_validado: number; // 0 | 1
}

export type AttendanceStatus =
  | 'Marcado'
  | 'Inasistencia'
  | 'Descanso'
  | 'Permiso'
  | 'Campo'
  | 'Viaje'
  | 'Pendiente';

export interface AttendanceRecord {
  id: string;
  pago: string;
  fecha: string; // YYYY-MM-DD
  entrada: string;
  salida: string;
  refrigerio: number;
  minutos: number | null;
  estado: AttendanceStatus;
  nota: string;
  eliminado: number;
  marcas: string; // JSON string of string[]
  esperados: number | null;
  aprobado: number; // 0 | 1
  nocturno: number; // 0 | 1
  documento: string | null;
  descansoSustitutorio?: boolean;
}

export interface JustificationRecord {
  id: string;
  pago: string;
  fecha: string;
  tipo: string;
  motivo: string;
  estado: 'Pendiente' | 'Aprobada' | 'Rechazada';
  eliminado: number;
}

export type AdjustmentKind =
  | 'Adelanto'
  | 'Descuento fijo'
  | 'Ingreso fijo'
  | 'Horas faltantes'
  | 'Horas extra'
  | 'Días faltantes';

export interface AdjustmentRecord {
  id: string;
  pago: string;
  fecha: string;
  tipo: AdjustmentKind;
  concepto: string;
  cantidad: string;
  tarifa: string;
  factor: string;
  nota: string;
  eliminado: number;
}

export interface OcrRow {
  day: string | number;
  marks: string;
  warning: string;
  confidence?: number;
}

export interface DocumentRecord {
  id: string;
  pago: string | null;
  periodo: number | null;
  nombre: string;
  contenidoDataUrl: string; // data URL (image/* or application/pdf)
  sha: string;
  ocr: string; // JSON { rows: OcrRow[], text: string }
  confirmado: number; // 0 | 1
  eliminado: number;
}

export interface OfficeEvent {
  id: string;
  periodo: number;
  fecha: string;
  titulo: string;
  nota: string;
  eliminado: number;
}

export interface CombinedRelation {
  destino: string;
  origen: string;
  total: string;
}

export interface CalculationHistory {
  id: string;
  pago: string;
  fecha: string;
  detalle: string;
}

export interface AuditEntry {
  id: number;
  fecha: string;
  accion: string;
  detalle: string;
}

export interface HolidayEntry {
  fecha: string; // YYYY-MM-DD
  nombre: string;
  tipo: string;
  fuente: string;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  corporateTheme?: 'gpi' | 'ercon' | 'gps' | 'unified';
  idleMinutes?: number;
  reduceMotion?: boolean;
  ocrEngine?: 'local'|'gemini'|'openai';
  externalOcrPrompt?: string;
  hoverHelp: boolean;
  passwordHash: string;
  passwordPromptCompleted?: boolean;
  holidays?: HolidayEntry[];
  holidaysSyncedAt?: string;
  holidaysSource?: string;
}

export interface AppDatabase {
  years: number[];
  periods: Period[];
  people: Person[];
  profiles: PersonProfile[];
  pays: PayLink[];
  attendance: AttendanceRecord[];
  justifications: JustificationRecord[];
  adjustments: AdjustmentRecord[];
  documents: DocumentRecord[];
  workerDocs?: WorkerDocumentMeta[];
  workerSecurityLogs?: WorkerSecurityLogEntry[];
  events: OfficeEvent[];
  relations: CombinedRelation[];
  calculations: CalculationHistory[];
  audit: AuditEntry[];
  settings: AppSettings;
}
