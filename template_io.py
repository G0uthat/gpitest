"""Versioned spreadsheet exchange, separate from legacy workbook import."""
import datetime as dt,json,re
from openpyxl import load_workbook,Workbook
from openpyxl.styles import Font,PatternFill,Border,Side,Alignment
from openpyxl.utils import get_column_letter
from storage import uid,audit
from services import active,writable,save_att,MONTHS,adjustment
from motor import dec
import office
SCHEMA={
 'Periodo':['Año','Mes'],
 'Personal':['Código persona','Apellidos','Nombres','DNI','Fecha nacimiento','Observaciones'],
 'Vinculos':['Código vínculo','Código persona','Empresa','Régimen','Cargo','Proyecto','Sueldo','Estado laboral','Fecha ingreso','BCP','Interbank','BBVA','CCI','Moneda'],
 'Asistencia':['Código vínculo','Fecha','Marcaciones','Refrigerio min','Minutos esperados','Estado','Minutos manuales','Cruza medianoche','Aprobado','Nota'],
 'Justificaciones':['Código vínculo','Fecha','Tipo','Motivo','Estado'],
 'Calendario':['Fecha','Evento','Nota'],
 'Liquidacion':['Código vínculo','Sueldo','Descuentos','Horas extras S/','Monto a pagar','Estado pago']}
GUIDE=[['PLANTILLA GPI & ERCON | V3'],['Una plantilla por mes; selecciona el mismo periodo en el programa.'],['Personal: un código único por persona (P001). DNI y cuentas en formato texto.'],['Vinculos: un código distinto por contrato (V001). Usa el código de persona anterior.'],['Asistencia: una fila por vínculo y fecha. Marcaciones: 08:00 13:00 14:00 18:00.'],['Fechas: AAAA-MM-DD o fecha de Excel. Minutos: números enteros.'],['Estados asistencia: Marcado, Inasistencia, Descanso, Permiso, Campo, Viaje, Pendiente.'],['Cruza medianoche y Aprobado: si/no. Si se aprueba, indicar minutos esperados y efectivos válidos.'],['Justificaciones: Pendiente, Aprobada, Rechazada. No modifican el sueldo por sí solas.'],['Calendario: eventos de oficina; los cumpleaños se generan desde Personal.'],['Liquidacion: salida informativa; no se importa. No modificar encabezados.'],['Usa Exportar plantilla del programa para conservar los códigos al actualizar un mes.'],['Importación: filas nuevas o idénticas; cambios de asistencia/justificación existentes se editan en la app.'],['No incluyas fórmulas en campos de entrada. Las filas vacías se ignoran.']]

def text(v):
 if v is None:return ''
 if isinstance(v,dt.datetime):return v.date().isoformat()
 if isinstance(v,dt.date):return v.isoformat()
 return str(v).strip()
def dateval(v):return dt.date.fromisoformat(text(v)).isoformat()
def code(v):
 if not re.fullmatch(r'[A-Za-z0-9_-]{1,64}',v):raise ValueError('Código obligatorio (letras, números, guion)')
 return v
def boolean(v):
 if v.casefold() not in ('','si','sí','no'):raise ValueError('Usa si/no')
 return v.casefold() in ('si','sí')
def rows(w,name):
 if name not in w:raise ValueError('Falta hoja '+name)
 s=w[name]
 if [text(s.cell(1,i).value) for i in range(1,len(SCHEMA[name])+1)]!=SCHEMA[name]:raise ValueError('Encabezados incompatibles en '+name)
 for n,rr in enumerate(s.iter_rows(min_row=2,max_col=len(SCHEMA[name])),2):
  if not any(x.value is not None and text(x.value) for x in rr):continue
  if any(x.data_type=='f' for x in rr):raise ValueError(f'{name}, fila {n}: no se admiten fórmulas')
  yield n,[text(x.value) for x in rr]
def is_template(path):
 w=load_workbook(path,read_only=True)
 try:return 'Periodo' in w and 'Vinculos' in w
 finally:w.close()
def import_template(c,path,pid):
 p=active(c,pid);w=load_workbook(path,read_only=True);counts={k:0 for k in SCHEMA if k not in ('Periodo','Liquidacion')}
 try:
  period=list(rows(w,'Periodo'))
  if len(period)!=1 or period[0][1]!=[str(p['anio']),p['mes']]:raise ValueError('Año/mes de la plantilla no coincide con la carpeta seleccionada')
  # Single transaction, no partial imports. No nested committing services.
  with c:
   links={};seen=set()
   for name in counts:
    for n,v in rows(w,name):
     try:
      if name=='Personal':
       person,last,first,dni,bday,note=v;code(person)
       if not last or not first:raise ValueError('Nombre y apellidos obligatorios')
       if person in seen:raise ValueError('Código de persona repetido')
       seen.add(person)
       old=c.execute('SELECT * FROM personal WHERE id=?',(person,)).fetchone()
       if old and tuple(text(old[k]) for k in ('dni','apellidos','nombres'))!=(dni,last,first):raise ValueError('Identidad distinta para código existente; editar ficha')
       if not old:
        if dni and c.execute('SELECT 1 FROM personal WHERE dni=?',(dni,)).fetchone():raise ValueError('DNI ya registrado; usa el código de la ficha existente')
        c.execute('INSERT INTO personal VALUES(?,?,?,?)',(person,dni,last,first))
       if bday or note or not c.execute('SELECT 1 FROM fichas WHERE persona=?',(person,)).fetchone():office.birth(c,person,dateval(bday) if bday else '',note)
      elif name=='Vinculos':
       link,person,company,regime,role,project,salary,status,*bank=v;code(link);code(person)
       if not company or not regime or (salary and dec(salary)<0):raise ValueError('Empresa, régimen y sueldo válido requeridos')
       if link in links:raise ValueError('Código de vínculo repetido')
       if not c.execute('SELECT 1 FROM personal WHERE id=?',(person,)).fetchone():raise ValueError('Persona inexistente')
       existing=c.execute('SELECT * FROM pagos WHERE vinculo=?',(link,)).fetchall()
       if any(r['persona']!=person for r in existing):raise ValueError('Código de vínculo pertenece a otra persona')
       matches=[r for r in existing if r['periodo']==pid]
       if len(matches)>1 or (matches and matches[0]['eliminado']):raise ValueError('Vínculo ambiguo o en papelera')
       data={'banco':dict(zip(('Fecha de ingreso','BCP','Interbank','BBVA','CCI','Moneda'),bank))}
       if matches:
        r=matches[0];i=r['id'];olddata=json.loads(r['datos'] or '{}');original=olddata.get('original') or [None]*19;oldbank=olddata.get('banco',{});oldvals=[text(oldbank.get(k,original[ix] if ix is not None else '')) for k,ix in [('Fecha de ingreso',8),('BCP',14),('Interbank',15),('BBVA',16),('CCI',None),('Moneda',17)]]
        newvals=[company,regime,role,project,str(dec(salary).normalize()) if salary else '',status];before=[text(r[k]) for k in ('empresa','regimen','cargo','proyecto','sueldo','estado_laboral')];before[4]=str(dec(before[4]).normalize()) if before[4] else ''
        if newvals!=before or bank!=oldvals:
         writable(c,i);
         if bank[0] and bank[0]!=oldvals[0]:data['banco']['Fecha de ingreso']=dateval(bank[0])
         olddata.update(data);c.execute('UPDATE pagos SET empresa=?,regimen=?,cargo=?,proyecto=?,sueldo=?,estado_laboral=?,datos=?,importe_validado=0 WHERE id=?',(*newvals,json.dumps(olddata,ensure_ascii=False),i))
       else:
        if not salary:raise ValueError('Sueldo requerido para vínculo nuevo')
        if bank[0]:data['banco']['Fecha de ingreso']=dateval(bank[0])
        i=uid();c.execute('INSERT INTO pagos(id,periodo,persona,empresa,regimen,cargo,proyecto,sueldo,descuento,extra,monto,estado,datos,regla,vinculo,estado_laboral) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',(i,pid,person,company,regime,role,project,str(dec(salary)),'0','0','','Pendiente',json.dumps(data,ensure_ascii=False),'',link,status))
       links[link]=i
      elif name=='Asistencia':
       link,day,marks,brk,expected,status,manual,night,approve,note=v;pay=links.get(link)
       if not pay:raise ValueError('Código de vínculo no incluido en Vinculos')
       day=dateval(day);old=c.execute('SELECT * FROM asistencia WHERE pago=? AND fecha=?',(pay,day)).fetchone();a=boolean(approve);b=boolean(night)
       if old:
        if old['eliminado'] or (json.loads(old['marcas'] or '[]'),old['refrigerio'],old['esperados'],old['estado'],bool(old['nocturno']),bool(old['aprobado']),old['nota'])!=(marks.split(),int(brk or 0),int(expected) if expected else None,status,b,a,note) or (status!='Marcado' and old['minutos']!=(int(manual) if manual else (0 if status=='Inasistencia' else None))):raise ValueError('Asistencia existente diferente; editar desde la ficha')
       else:save_att(c,pay,day,marks.split(),brk or 0,expected,status,a,b,manual,note)
      elif name=='Justificaciones':
       link,day,kind,reason,status=v
       if link not in links:raise ValueError('Código de vínculo no incluido en Vinculos')
       office.justification(c,links[link],dateval(day),kind,reason,status)
      elif name=='Calendario':office.event(c,pid,dateval(v[0]),v[1],v[2])
      counts[name]+=1
     except Exception as e:raise ValueError(f'{name}, fila {n}: {e}') from e
   audit(c,'Importar plantilla V3',str(counts))
  return counts
 finally:w.close()

def export_template(c,pid,path):
 p=c.execute('SELECT * FROM periodos WHERE id=? AND eliminado=0',(pid,)).fetchone()
 if not p:raise ValueError('Selecciona un mes')
 w=Workbook();g=w.active;g.title='Guia'
 for r in GUIDE:g.append(r)
 sheets={k:w.create_sheet(k) for k in SCHEMA}
 for k,s in sheets.items():s.append(SCHEMA[k])
 sheets['Periodo'].append([p['anio'],p['mes']]);rs=c.execute('SELECT p.*,t.apellidos,t.nombres,t.dni,f.nacimiento,f.observaciones FROM pagos p JOIN personal t ON p.persona=t.id LEFT JOIN fichas f ON f.persona=t.id WHERE p.periodo=? AND p.eliminado=0 ORDER BY t.apellidos,t.nombres',(pid,)).fetchall();seen=set()
 for r in rs:
  i=r['id'];link=r['vinculo'];person=r['persona'];d=json.loads(r['datos'] or '{}');original=d.get('original') or [None]*19;bank=d.get('banco',{})
  if person not in seen:sheets['Personal'].append([person,r['apellidos'],r['nombres'],r['dni'],r['nacimiento'],r['observaciones']]);seen.add(person)
  bv=[text(bank.get(k,original[ix] if ix is not None else '')) for k,ix in [('Fecha de ingreso',8),('BCP',14),('Interbank',15),('BBVA',16),('CCI',None),('Moneda',17)]]
  sheets['Vinculos'].append([link,person,r['empresa'],r['regimen'],r['cargo'],r['proyecto'],float(dec(r['sueldo'])) if r['sueldo'] else None,r['estado_laboral'],*bv]);sheets['Liquidacion'].append([link,*[float(dec(r[k])) if r[k] else None for k in ('sueldo','descuento','extra','monto')],r['estado']])
  for a in c.execute('SELECT * FROM asistencia WHERE pago=? AND eliminado=0 ORDER BY fecha',(i,)):sheets['Asistencia'].append([link,a['fecha'],' '.join(json.loads(a['marcas'] or '[]')),a['refrigerio'],a['esperados'],a['estado'],a['minutos'] if a['estado']!='Marcado' else None,'si' if a['nocturno'] else 'no','si' if a['aprobado'] else 'no',a['nota']])
  for j in c.execute('SELECT * FROM justificaciones WHERE pago=? AND eliminado=0 ORDER BY fecha',(i,)):sheets['Justificaciones'].append([link,j['fecha'],j['tipo'],j['motivo'],j['estado']])
 for e in c.execute('SELECT * FROM eventos WHERE periodo=? AND eliminado=0 ORDER BY fecha',(pid,)):sheets['Calendario'].append([e['fecha'],e['titulo'],e['nota']])
 for s in w:
  s.freeze_panes='A2';s.sheet_view.showGridLines=False
  if s!=g:s.auto_filter.ref=s.dimensions
  for row in s:
   for cell in row:
    if cell.data_type=='f':cell.data_type='s'
    cell.font=Font(name='Arial',size=10,bold=cell.row==1,color='FFFFFF' if cell.row==1 else '17324A');cell.fill=PatternFill('solid',fgColor='17324A' if cell.row==1 else ('EDF3F7' if cell.row%2==0 else 'FFFFFF'));cell.border=Border(bottom=Side(style='thin',color='D5E0E8'));cell.alignment=Alignment(vertical='center',wrap_text=True)
  for n in range(1,s.max_column+1):s.column_dimensions[get_column_letter(n)].width=100 if s==g else min(40,max(16,len(str(s.cell(1,n).value))+4,max((len(str(s.cell(r,n).value or ''))+2 for r in range(2,s.max_row+1)),default=0)))
  for r in range(1,s.max_row+1):s.row_dimensions[r].height=28 if s==g or r==1 else 22
 w.save(path)
