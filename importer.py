import json,unicodedata
from services import active
from openpyxl import load_workbook
from storage import uid,audit,documento

def norm(v):return "".join(c for c in unicodedata.normalize("NFD",str(v).casefold().strip()) if not unicodedata.combining(c))
def txt(v): return '' if v is None else str(v)
def inspect(path):
 w=load_workbook(path); d=load_workbook(path,data_only=True); s=w['Noviembre'] if 'Noviembre' in w else next(x for x in w if x.cell(6,5).value=='DNI'); v=d[s.title]; rows=[]
 for r in range(7,s.max_row+1):
  if not v.cell(r,3).value or not v.cell(r,4).value: continue
  a=[v.cell(r,k).value for k in range(1,20)]; rows.append((r,a,{s.cell(r,k).column_letter:s.cell(r,k).value for k in range(1,20) if s.cell(r,k).data_type=='f'}))
 return w,s,rows

def importar(c,path,periodo):
 w,s,rows=inspect(path); ids=[]
 with c:
  active(c,periodo)
  if c.execute('SELECT 1 FROM pagos WHERE periodo=?',(periodo,)).fetchone():raise ValueError('Periodo con registros; importar en un periodo vacío')
  for r,a,form in rows:
   dni=txt(a[4]); old=c.execute('SELECT id FROM personal WHERE dni=? AND dni<>? AND apellidos=? AND nombres=?',(dni,'',txt(a[2]),txt(a[3]))).fetchone(); person=old[0] if old else uid()
   if not old:c.execute('INSERT INTO personal VALUES(?,?,?,?)',(person,dni,txt(a[2]),txt(a[3])))
   i=uid(); c.execute('INSERT INTO pagos(id,periodo,persona,empresa,regimen,cargo,proyecto,sueldo,descuento,extra,monto,estado,datos,regla) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',(i,periodo,person,*map(txt,[a[1],a[5],a[6],a[7],a[9],a[10],a[11],a[12],a[13]]),json.dumps({'fila':r,'original':a,'formulas':form},default=str,ensure_ascii=False),'')); c.execute('UPDATE pagos SET vinculo=?,estado_laboral=? WHERE id=?',(i,txt(a[18]),i)); ids.append((i,a))
  # conservar evidencia sin asignar automáticamente nombres ambiguos
  for sheet in w:
   if sheet.title in (s.title,'CUMPLEAÑOS','Hoja14'):continue
   token=norm(sheet.title); matches=[i for i,a in ids if token in norm(a[3]).split() or token==norm(a[3])]
   for n,img in enumerate(sheet._images): documento(c,matches[0] if len(matches)==1 else None,f'{sheet.title} - {n+1}.{img.format}',img._data(),periodo)
  audit(c,'Importación',f'{len(rows)} registros; periodo {periodo}')
 return len(rows)
