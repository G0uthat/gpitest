import unittest,tempfile
from pathlib import Path
from openpyxl import load_workbook,Workbook
from storage import connect
import office,template_io as t
class OfficeTests(unittest.TestCase):
 def setUp(self):
  self.c=connect(':memory:');self.pid=self.c.execute("INSERT INTO periodos(anio,mes) VALUES(2026,'Noviembre')").lastrowid;self.c.commit();self.tmp=tempfile.TemporaryDirectory();self.path=Path(self.tmp.name)/'t.xlsx'
 def tearDown(self):self.c.close();self.tmp.cleanup()
 def fixture(self,bad=False):
  w=Workbook();w.remove(w.active)
  for k,h in t.SCHEMA.items():w.create_sheet(k).append(h)
  w['Periodo'].append([2026,'Noviembre']);w['Personal'].append(['P1','Prueba','Persona','00123456','2000-11-05','']);w['Vinculos'].append(['V1','P1','GPI','Planilla','Cargo','P','2500','Activo','2026-11-01']);w['Vinculos'].append(['V2','P1','GPI','RH','Cargo','P','500','Activo']);w['Asistencia'].append(['V1','2026-12-01' if bad else '2026-11-02','08:00 18:00',60,540,'Marcado','','no','si','']);w['Justificaciones'].append(['V1','2026-11-02','Permiso','Prueba','Aprobada']);w['Calendario'].append(['2026-11-05','Reunión','']);w.save(self.path)
 def test_year_folder(self):self.c.execute('INSERT INTO anios VALUES(2035)');self.assertEqual(self.c.execute('SELECT count(*) FROM periodos WHERE anio=2035').fetchone()[0],0)
 def test_import_roundtrip(self):
  self.fixture();t.import_template(self.c,self.path,self.pid);t.export_template(self.c,self.pid,self.path);t.import_template(self.c,self.path,self.pid)
  for table,count in [('personal',1),('pagos',2),('asistencia',1),('justificaciones',1),('eventos',1)]:self.assertEqual(self.c.execute('SELECT count(*) FROM '+table).fetchone()[0],count)
  self.assertEqual(len(office.birthdays(self.c,11)),1)
 def test_rollback(self):
  self.fixture(True)
  with self.assertRaises(ValueError):t.import_template(self.c,self.path,self.pid)
  self.assertEqual(self.c.execute('SELECT count(*) FROM personal').fetchone()[0],0)
 def test_wrong_period(self):
  self.fixture();self.c.execute("UPDATE periodos SET mes='Diciembre' WHERE id=?",(self.pid,));self.c.commit()
  with self.assertRaises(ValueError):t.import_template(self.c,self.path,self.pid)
 def test_justification_no_salary_change(self):
  self.fixture();t.import_template(self.c,self.path,self.pid);p=self.c.execute("SELECT * FROM pagos WHERE vinculo='V1'").fetchone();self.assertEqual(p['monto'],'');self.assertEqual(p['descuento'],'0')
if __name__=='__main__':unittest.main()
