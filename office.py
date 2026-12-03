"""Office records. Justifications are administrative evidence, not salary rules."""
from datetime import date
from storage import uid,audit
from services import active,writable,date_check,MONTHS

def birth(c,person,value,note=''):
 if value:
  d=date.fromisoformat(value)
  if d>date.today():raise ValueError('Fecha de nacimiento futura')
 c.execute('INSERT INTO fichas VALUES(?,?,?) ON CONFLICT(persona) DO UPDATE SET nacimiento=excluded.nacimiento,observaciones=excluded.observaciones',(person,value,note))
 audit(c,'Actualizar ficha',person)

def justification(c,pay,day,kind,reason,status):
 if not kind.strip() or not reason.strip() or status not in ('Pendiente','Aprobada','Rechazada'):raise ValueError('Completa tipo, motivo y estado válido')
 old=c.execute('SELECT id,motivo,estado,eliminado FROM justificaciones WHERE pago=? AND fecha=? AND tipo=?',(pay,day,kind)).fetchone()
 if old:
  if old['motivo']==reason and old['estado']==status and not old['eliminado']:return old['id']
  raise ValueError('Justificación existente; editar desde la ficha')
 date_check(c,pay,day)
 i=uid();c.execute('INSERT INTO justificaciones(id,pago,fecha,tipo,motivo,estado) VALUES(?,?,?,?,?,?)',(i,pay,day,kind,reason,status));audit(c,'Justificación',i);return i

def event(c,pid,day,title,note=''):
 p=active(c,pid);d=date.fromisoformat(day)
 if (d.year,d.month)!=(p['anio'],MONTHS.index(p['mes'])+1):raise ValueError('Evento fuera del mes')
 if not title.strip():raise ValueError('Título requerido')
 old=c.execute('SELECT * FROM eventos WHERE periodo=? AND fecha=? AND titulo=?',(pid,day,title)).fetchone()
 if old:
  if old['nota']==note and not old['eliminado']:return old['id']
  raise ValueError('Evento existente; editar desde calendario')
 i=uid();c.execute('INSERT INTO eventos(id,periodo,fecha,titulo,nota) VALUES(?,?,?,?,?)',(i,pid,day,title,note));audit(c,'Evento',i);return i

def birthdays(c,month):
 return list(c.execute('SELECT p.id,p.apellidos,p.nombres,f.nacimiento FROM personal p JOIN fichas f ON p.id=f.persona WHERE substr(f.nacimiento,6,2)=? ORDER BY substr(f.nacimiento,9,2),p.apellidos',(f'{month:02}',)))
