import json,calendar,datetime,sqlite3
from pathlib import Path
from storage import uid,audit
from motor import dec,money,calcular,jornada_min
MONTHS='Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre'.split()

def active(c,pid):
 r=c.execute('SELECT * FROM periodos WHERE id=?',(pid,)).fetchone()
 if not r or r['eliminado'] or r['cerrado']:raise ValueError('Periodo no disponible o cerrado')
 return r

def writable(c,pay):
 r=c.execute('SELECT * FROM pagos WHERE id=? AND eliminado=0',(pay,)).fetchone()
 if not r:raise ValueError('Vínculo no disponible')
 active(c,r['periodo'])
 if (r['estado'] or '').upper()=='PAGADO':raise ValueError('Pago confirmado: reabrir el pago antes de editar')
 return r

def date_check(c,pay,date):
 r=writable(c,pay);p=active(c,r['periodo']);d=datetime.date.fromisoformat(date)
 if p['mes'] not in MONTHS or (d.year,d.month)!=(p['anio'],MONTHS.index(p['mes'])+1):raise ValueError('La fecha no pertenece al periodo seleccionado')
 return d

def copy_period(c,source,target,only_active=True):
 active(c,target)
 if c.execute('SELECT 1 FROM pagos WHERE periodo=?',(target,)).fetchone():raise ValueError('Destino no vacío')
 rows=c.execute('SELECT * FROM pagos WHERE periodo=? AND eliminado=0',(source,)).fetchall()
 with c:
  n=0
  for r in rows:
   if only_active and (r['estado_laboral'] or '').casefold() in ('inactivo','cesado','baja'):continue
   data=json.loads(r['datos'] or '{}');data.pop('formulas',None);data.pop('fila',None)
   if 'original' in data:
    for k in (10,11,12,13):data['original'][k]=None
   c.execute('''INSERT INTO pagos(id,periodo,persona,empresa,regimen,cargo,proyecto,sueldo,descuento,extra,monto,estado,datos,regla,vinculo,condicion,estado_laboral) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',(uid(),target,r['persona'],r['empresa'],r['regimen'],r['cargo'],r['proyecto'],r['sueldo'],'0','0','', 'Pendiente',json.dumps(data,ensure_ascii=False),'',r['vinculo'],r['condicion'],r['estado_laboral']));n+=1
  audit(c,'Copiar periodo',f'{source} → {target}: {n}')
 return n

def save_att(c,pay,date,marks,break_min,expected,status,approved,overnight=False,manual=None,note='',document=None,replace=False):
 date_check(c,pay,date);marks=[m.strip() for m in marks if m.strip()]; expected=None if expected in ('',None) else int(expected)
 if expected is not None and not 0<=expected<=1440:raise ValueError('Minutos esperados inválidos')
 if status not in ('Marcado','Inasistencia','Descanso','Permiso','Campo','Viaje','Pendiente'):raise ValueError('Estado de asistencia inválido')
 if status=='Marcado':
  try:n=jornada_min(marks,break_min,overnight)
  except ValueError:
   if approved:raise
   n=None
 elif status=='Inasistencia':
  if marks:raise ValueError('Una inasistencia no debe tener marcaciones')
  n=0
 elif status in ('Campo','Viaje','Permiso','Descanso'):
  n=None if manual in ('',None) else int(manual)
 else:n=None
 if n is not None and not 0<=n<=1440:raise ValueError('Minutos efectivos inválidos')
 if approved and (expected is None or n is None):raise ValueError('La aprobación exige minutos efectivos y esperados explícitos')
 if document:
  doc=c.execute('SELECT pago,eliminado FROM documentos WHERE id=?',(document,)).fetchone()
  if not doc or doc['pago']!=pay or doc['eliminado']:raise ValueError('Evidencia no vinculada')
 old=c.execute('SELECT id FROM asistencia WHERE pago=? AND fecha=?',(pay,date)).fetchone()
 if old and not replace:raise ValueError('Ya existe un registro para esa fecha; editar explícitamente')
 i=old[0] if old else uid();vals=(i,pay,date,marks[0] if marks else '',marks[-1] if len(marks)>1 else '',int(break_min or 0),n,status,note,json.dumps(marks),expected,int(approved),int(overnight),document)
 c.execute('''INSERT INTO asistencia(id,pago,fecha,entrada,salida,refrigerio,minutos,estado,nota,marcas,esperados,aprobado,nocturno,documento) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(pago,fecha) DO UPDATE SET entrada=excluded.entrada,salida=excluded.salida,refrigerio=excluded.refrigerio,minutos=excluded.minutos,estado=excluded.estado,nota=excluded.nota,marcas=excluded.marcas,esperados=excluded.esperados,aprobado=excluded.aprobado,nocturno=excluded.nocturno,documento=excluded.documento,eliminado=0''',vals)
 c.execute('UPDATE pagos SET importe_validado=0 WHERE id=?',(pay,));audit(c,'Asistencia registrada',i);return i

def adjustment(c,pay,date,kind,concept,qty,rate='',factor='1',note=''):
 date_check(c,pay,date)
 if kind not in ('Descuento fijo','Ingreso fijo','Horas faltantes','Horas extra','Días faltantes'):raise ValueError('Tipo inválido')
 if not concept.strip() or dec(qty)<0 or dec(factor)<0 or (rate!='' and dec(rate)<0):raise ValueError('Concepto o valor inválido')
 i=uid();c.execute('INSERT INTO ajustes VALUES(?,?,?,?,?,?,?,?,?,0)',(i,pay,date,kind,concept,str(dec(qty)),rate,factor,note));c.execute('UPDATE pagos SET importe_validado=0 WHERE id=?',(pay,));audit(c,'Ajuste',i);return i

def preview(c,pay,rule):
 r=writable(c,pay)
 if r['sueldo'] in ('',None) and not rule.get('origen'):raise ValueError('Falta sueldo base')
 base=dec(r['sueldo']);relation=None
 if rule.get('origen'):
  src=c.execute('SELECT * FROM pagos WHERE id=? AND eliminado=0',(rule['origen'],)).fetchone()
  if not src or src['id']==pay or src['persona']!=r['persona'] or src['periodo']!=r['periodo'] or not src['importe_validado'] or src['monto'] in ('',None) or (src['estado'] or '').upper()!='PAGADO':raise ValueError('El origen debe ser otro vínculo pagado y validado de la misma persona y periodo')
  if c.execute('SELECT 1 FROM relaciones WHERE destino=?',(src['id'],)).fetchone():raise ValueError('No encadenar relaciones de pagos combinados')
  total=dec(rule.get('total_acordado'));base=total-dec(src['monto']);relation={'origen':src['id'],'total':str(total),'pago_origen':src['monto'],'base_resultante':str(base)}
  if base<0:raise ValueError('El pago de origen supera el total acordado')
 days=dec(rule['dias']);hours=dec(rule['jornada'])
 if days<=0 or hours<=0:raise ValueError('Divisores positivos requeridos')
 if rule.get('asistencia') not in ('si','no'):raise ValueError('Indicar si se usa asistencia aprobada')
 faltas=dec(0);extras=dec(0);pending=0;used=[]
 if rule['asistencia']=='si':
  for a in c.execute('SELECT * FROM asistencia WHERE pago=? AND eliminado=0',(pay,)):
   if not a['aprobado'] or a['esperados'] is None or a['minutos'] is None:pending+=1;continue
   delta=a['minutos']-a['esperados'];faltas+=dec(max(0,-delta))/60;extras+=dec(max(0,delta))/60;used.append(a['id'])
 other=dec(0);additional=dec(0);items=[];hr=base/days/hours;te=hr if rule.get('tarifa','')=='' else dec(rule['tarifa']);factor=dec(rule.get('factor','1'))
 for a in c.execute('SELECT * FROM ajustes WHERE pago=? AND eliminado=0',(pay,)):
  q=dec(a['cantidad']);k=a['tipo'];rate=dec(a['tarifa']) if a['tarifa'] not in ('',None) else (te*factor if k=='Horas extra' else base/days if k=='Días faltantes' else hr)
  v=money(q if k in ('Descuento fijo','Ingreso fijo') else q*rate*dec(a['factor']))
  if k in ('Ingreso fijo','Horas extra'):additional+=v
  else:other+=v
  items.append({'id':a['id'],'tipo':k,'concepto':a['concepto'],'importe':str(v)})
 result=calcular(base,days,hours,faltas,extras,rule.get('tarifa'),factor,other,rule.get('trabajados'),additional)
 return {'regla':rule,'relacion':relation,'resultado':result,'faltas_h':str(faltas),'extras_h':str(extras),'pendientes':pending,'asistencia':used,'ajustes':items,'aviso':'No se imputan días sin registro. Verificar solapamientos entre ajustes manuales y asistencia.'}

def apply(c,pay,rule):
 detail=preview(c,pay,rule)
 if detail['pendientes']:raise ValueError('Hay asistencia pendiente de revisión')
 v=detail['resultado'];extras=dec(v['extra'])+sum((dec(a['importe']) for a in detail['ajustes'] if a['tipo']=='Horas extra'),dec(0))
 with c:
  c.execute('DELETE FROM relaciones WHERE destino=?',(pay,))
  if detail['relacion']:c.execute('INSERT INTO relaciones VALUES(?,?,?)',(pay,detail['relacion']['origen'],detail['relacion']['total']))
  c.execute('UPDATE pagos SET descuento=?,extra=?,monto=?,regla=?,condicion=?,importe_validado=1 WHERE id=?',(str(dec(v['descuento'])+dec(v['otros'])),str(extras),v['pago'],json.dumps(detail,ensure_ascii=False),json.dumps({k:v for k,v in rule.items() if k not in ('trabajados','origen','total_acordado')},ensure_ascii=False),pay));c.execute('INSERT INTO calculos(id,pago,detalle) VALUES(?,?,?)',(uid(),pay,json.dumps(detail,ensure_ascii=False)));audit(c,'Liquidación aprobada',pay)
 return detail

def delete_item(c,table,i,restore=False):
 if table not in ('pagos','asistencia','ajustes','documentos','periodos'):raise ValueError('Tipo no válido')
 r=c.execute(f'SELECT * FROM {table} WHERE id=?',(i,)).fetchone()
 if not r:raise ValueError('Elemento no disponible')
 if table=='periodos':
  if r['cerrado'] and not restore:raise ValueError('Reabrir periodo primero')
 elif table=='pagos':active(c,r['periodo'])
 elif r['pago']:writable(c,r['pago'])
 elif table=='documentos' and r['periodo']:active(c,r['periodo'])
 with c:
  c.execute(f'UPDATE {table} SET eliminado=? WHERE id=?',(0 if restore else 1,i));audit(c,'Recuperar' if restore else 'Papelera',f'{table}:{i}')
  if table in ('asistencia','ajustes') and r['pago']:c.execute('UPDATE pagos SET importe_validado=0 WHERE id=?',(r['pago'],))

def backup(c,path):
 path=Path(path)
 dest=sqlite3.connect(path)
 try:
  c.backup(dest)
  if dest.execute('PRAGMA integrity_check').fetchone()[0]!='ok':raise ValueError('Respaldo corrupto')
 finally:dest.close()
 return path
