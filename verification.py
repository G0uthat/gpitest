"""Reproducible isolated acceptance tests, including frozen Windows application.
No private record values, images or OCR text in the JSON report.
"""
import argparse, io, json, os, platform, sys, tempfile, traceback, time
from pathlib import Path
from decimal import Decimal

EXPECTED={1:'08:00 18:00',2:'08:00 17:00',3:'08:00 13:00 14:00 20:00',4:'08:00',6:'22:00 06:00'}

def fict_image():
 from PIL import Image,ImageDraw,ImageFont
 im=Image.new('RGB',(9*80+1,141),'white');d=ImageDraw.Draw(im)
 font=ImageFont.load_default(size=17)
 d.rectangle((0,0,im.width-1,19),fill='#00c7e8');d.text((6,1),'No : 99     Name : DEMO     Dept : TEST',font=font,fill='black')
 for i in range(10):d.line((i*80,20,i*80,140),fill='#008000',width=1)
 for y in (20,113,140):d.line((0,y,im.width-1,y),fill='#008000',width=1)
 for day in range(1,10):
  x=(day-1)*80;d.text((x+30,117),str(day),font=font,fill='#0000aa')
  for j,m in enumerate(EXPECTED.get(day,'').split()):d.text((x+15,24+j*20),m,font=font,fill='black')
 return im

def compare(rows,expected):
 actual={};duplicate=0
 for r in rows:
  day=r.get('day')
  if day in actual:duplicate+=1
  actual[day]=r.get('marks')
 return {'expected_days':len(expected),'detected_rows':len(rows),'exact_days':sum(actual.get(k)==v for k,v in expected.items()),'extra_days':len(set(actual)-set(expected)),'duplicate_days':duplicate,'expected_marks':sum(len(v.split()) for v in expected.values()),'exact':actual==expected and not duplicate}

def modules(app):
 names=['Inicio','Sueldos','Personal','Asistencia','Calendario de oficina','Lectura de documentos','Descuentos y horas extras','Historial','Reportes','Papelera','Configuración']
 errors=[]
 def callback_error(*exc):errors.append(exc[0].__name__)
 app.report_callback_exception=callback_error
 for n in names:app.show(n);app.update_idletasks();app.update()
 # The new design requires a native frame. Maximize is asynchronous on X11.
 app.update_idletasks();assert not app.overrideredirect()
 def wait_for_maximized(expected):
  deadline=time.monotonic()+3
  while time.monotonic()<deadline:
   app.update()
   if app.chrome.maximized==expected:return
   time.sleep(.02)
  raise AssertionError('El gestor de ventanas no confirmó el estado nativo')
 app.chrome.toggle_max();wait_for_maximized(True)
 app.chrome.toggle_max();wait_for_maximized(False)
 app.show('Sueldos');app.geometry('900x650')
 deadline=time.monotonic()+3
 while time.monotonic()<deadline:
  app.update()
  if app.winfo_width()==900 and app.winfo_height()==650:break
  time.sleep(.02)
 app.update_idletasks()
 # Validate actual geometry in Xvfb; Windows hosts may constrain window height.
 if platform.system()=='Linux':assert app.winfo_width()==900 and app.winfo_height()==650
 assert all(b.winfo_ismapped() and b.winfo_x()+b.winfo_width()<=app.bar.winfo_width() for b in app.bar._flow.buttons), 'Acciones fuera de la ventana'
 filters=app.payroll_filters
 assert all(b.winfo_ismapped() and b.winfo_x()+b.winfo_width()<=filters.winfo_width() for b in filters.buttons), 'Filtros fuera de la ventana'
 assert not errors,errors
 return len(names)

def fictitious(app):
 from storage import uid,documento
 from services import save_att,apply,preview
 from ocr import recognize
 c=app.c
 with c:
  p=c.execute("INSERT INTO periodos(anio,mes) VALUES(2026,'Noviembre')").lastrowid;person=uid();pay=uid()
  c.execute('INSERT INTO personal VALUES(?,?,?,?)',(person,'DEMO-01','Ejemplo','Ficticio'))
  c.execute('INSERT INTO pagos(id,periodo,persona,empresa,regimen,sueldo,estado,datos,regla,vinculo) VALUES(?,?,?,?,?,?,?,?,?,?)',(pay,p,person,'GPI','Planilla','2500','Pendiente','{}','',pay))
  im=fict_image();buf=io.BytesIO();im.save(buf,format='PNG');doc=documento(c,pay,'demo.png',buf.getvalue(),p)
  result=recognize(im);metric=compare(result['rows'],EXPECTED)
  assert metric['exact'],metric
  for r in result['rows']:
   date=f'2026-11-{r["day"]:02d}';save_att(c,pay,date,r['marks'].split(),0,None,'Marcado',False,document=doc)
 rule=dict(dias='30',jornada='9',tarifa='',factor='1',trabajados='',asistencia='si')
 assert preview(c,pay,rule)['pendientes']==5
 try:apply(c,pay,rule)
 except ValueError:blocked=True
 else:blocked=False
 assert blocked
 with c:
  for day,break_min,expected,night in [(1,60,540,False),(2,60,540,False),(3,0,540,False),(6,0,480,True)]:
   save_att(c,pay,f'2026-11-{day:02d}',EXPECTED[day].split(),break_min,expected,'Marcado',True,night,document=doc,replace=True)
  # Missing exit is resolved by an explicit paid permission, not invented clock time.
  save_att(c,pay,'2026-11-04',[],0,540,'Permiso',True,manual=540,note='Supuesto ficticio: permiso remunerado aprobado',document=doc,replace=True)
 r=apply(c,pay,rule);v=r['resultado'];assert (v['descuento'],v['extra'],v['pago'])==('9.26','18.52','2509.26'),v
 assert not c.execute("SELECT 1 FROM asistencia WHERE pago=? AND fecha='2026-11-05'",(pay,)).fetchone()
 app.pid=p;app.refresh_periods();app.refresh_companies();count=modules(app)
 from storage import connect
 other=connect();persist=other.execute('SELECT monto FROM pagos WHERE id=?',(pay,)).fetchone()[0];other.close();assert persist=='2509.26'
 return {'ocr':metric,'pending_blocked':blocked,'missing_day_not_absence':True,'discount':v['descuento'],'extra':v['extra'],'pay':v['pago'],'persistence':True,'modules':count,'native_max_restore':True}

def real(app,path):
 from importer import importar,inspect
 from storage import documento
 from ocr import recognize,pages
 from motor import money,dec
 from services import save_att,preview
 c=app.c;w,s,rows=inspect(path)
 with c:p=c.execute("INSERT INTO periodos(anio,mes) VALUES(2026,'Noviembre')").lastrowid
 n=importar(c,path,p);people=c.execute('SELECT COUNT(*) FROM personal').fetchone()[0];docs=c.execute('SELECT COUNT(*) FROM documentos').fetchone()[0];unassigned=c.execute('SELECT COUNT(*) FROM documentos WHERE pago IS NULL').fetchone()[0]
 amount=money(sum((dec(r[0]) for r in c.execute('SELECT monto FROM pagos')),Decimal(0)))
 assert n==22 and people==20 and docs==25 and amount==Decimal('42072.26'),(n,people,docs,str(amount))
 # Verify the first biometric capture of this specific workbook without publishing its marks.
 first=c.execute('SELECT id,pago,nombre,contenido FROM documentos WHERE pago IS NOT NULL ORDER BY rowid LIMIT 1').fetchone()
 result=recognize(next(pages(first['contenido'],first['nombre'])))
 assert result['kind']=='cuadricula' and len(result['rows'])==22
 assert all(isinstance(r['day'],int) for r in result['rows'])
 with c:
  for r in result['rows']:save_att(c,first['pago'],f'2026-11-{r["day"]:02d}',r['marks'].split(),0,None,'Marcado',False,document=first['id'])
 # Original payroll is preserved; none of the OCR drafts modifies historical amounts.
 after=money(sum((dec(r[0]) for r in c.execute('SELECT monto FROM pagos')),Decimal(0)));assert after==amount
 count=c.execute('SELECT COUNT(*) FROM asistencia WHERE aprobado=0').fetchone()[0];assert count==22
 app.pid=p;app.refresh_periods();app.refresh_companies();count_mod=modules(app)
 return {'links':n,'persons':people,'images':docs,'unassigned_images':unassigned,'historical_total':str(amount),'ocr_first_capture_rows':len(result['rows']),'pending_records':count,'historical_amount_preserved':True,'modules':count_mod,'native_max_restore':True}

def main(argv=None):
 parser=argparse.ArgumentParser();parser.add_argument('--self-test',action='store_true');parser.add_argument('--report',required=True);parser.add_argument('--workbook');a=parser.parse_args(argv)
 report=Path(a.report).resolve();out={'platform':platform.system(),'frozen':bool(getattr(sys,'frozen',False)),'scenarios':{}}
 # storage module may have been imported by app.py before CLI dispatch; redirect ROOT explicitly.
 import storage
 from office_ui import OfficeApp
 try:
  for name,fn in [('fictitious',fictitious)]+([('real',lambda app:real(app,a.workbook))] if a.workbook else []):
   with tempfile.TemporaryDirectory(prefix='gpi-test-') as tmp:
    storage.ROOT=Path(tmp);os.environ['GPI_DATA_DIR']=tmp
    gui=OfficeApp()
    try:out['scenarios'][name]=fn(gui)
    finally:gui.stop_poll();gui.c.close();gui.destroy()
  out['passed']=True
 except Exception as e:
  out['passed']=False;out['error_type']=type(e).__name__
  # Test failure details are safe for synthetic scenario; real data excluded.
  if not a.workbook:out['error']=str(e)
  traceback.print_exc() if not getattr(sys,'frozen',False) and not a.workbook else None
 report.parent.mkdir(parents=True,exist_ok=True);report.write_text(json.dumps(out,indent=2,ensure_ascii=False),encoding='utf-8');return 0 if out['passed'] else 1
if __name__=='__main__':sys.exit(main())
