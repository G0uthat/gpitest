import unittest,tempfile,sqlite3,json
from pathlib import Path
from storage import connect,uid,documento
from services import *
from motor import jornada_min
from security import password_hash,verify,encrypt_backup,decrypt_backup
class Services(unittest.TestCase):
 def setUp(self):
  self.c=connect(':memory:');self.p=self.c.execute("INSERT INTO periodos(anio,mes) VALUES(2026,'Noviembre')").lastrowid;self.person=uid();self.c.execute('INSERT INTO personal VALUES(?,?,?,?)',(self.person,'TEST','Ejemplo','Prueba'));self.pay=self.new('2500','Planilla');self.c.commit();self.rule=dict(dias='30',jornada='9',tarifa='',factor='1',trabajados='',asistencia='si')
 def new(self,salary,regime):
  i=uid();self.c.execute('INSERT INTO pagos(id,periodo,persona,empresa,regimen,sueldo,estado,datos,regla,vinculo) VALUES(?,?,?,?,?,?,?,?,?,?)',(i,self.p,self.person,'GPI',regime,salary,'Pendiente','{}','',i));return i
 def tearDown(self):self.c.close()
 def test_four_marks(self):self.assertEqual(jornada_min(['08:00','13:00','14:00','18:00']),540)
 def test_no_double_break(self):
  with self.assertRaises(ValueError):jornada_min(['08:00','13:00','14:00','18:00'],60)
 def test_overnight_explicit(self):
  with self.assertRaises(ValueError):jornada_min(['22:00','06:00'])
  self.assertEqual(jornada_min(['22:00','06:00'],30,True),450)
 def test_incomplete_pending(self):
  save_att(self.c,self.pay,'2026-11-01',['08:00'],0,None,'Marcado',False);self.assertEqual(preview(self.c,self.pay,self.rule)['pendientes'],1)
  with self.assertRaises(ValueError):apply(self.c,self.pay,self.rule)
 def test_approved_attendance(self):
  save_att(self.c,self.pay,'2026-11-01',['08:00','17:00'],60,540,'Marcado',True);save_att(self.c,self.pay,'2026-11-02',['08:00','19:00'],60,540,'Marcado',True)
  d=apply(self.c,self.pay,self.rule);self.assertEqual(d['resultado']['pago'],'2500.00');self.assertEqual(d['faltas_h'],'1');self.assertEqual(d['extras_h'],'1')
 def test_empty_not_absence(self):self.assertEqual(preview(self.c,self.pay,self.rule)['resultado']['pago'],'2500.00')
 def test_wrong_month(self):
  with self.assertRaises(ValueError):save_att(self.c,self.pay,'2026-12-01',[],0,540,'Inasistencia',True)
 def test_duplicate_day(self):
  save_att(self.c,self.pay,'2026-11-01',[],0,540,'Inasistencia',True)
  with self.assertRaises(ValueError):save_att(self.c,self.pay,'2026-11-01',[],0,540,'Inasistencia',True)
 def test_adjustment(self):
  adjustment(self.c,self.pay,'2026-11-02','Descuento fijo','Prueba','40');adjustment(self.c,self.pay,'2026-11-02','Horas extra','Prueba','3','9.26');self.assertEqual(apply(self.c,self.pay,self.rule)['resultado']['pago'],'2487.78')
 def test_proportional(self):
  rule={**self.rule,'trabajados':'15'};self.assertEqual(apply(self.c,self.pay,rule)['resultado']['pago'],'1250.00')
 def test_history(self):
  apply(self.c,self.pay,self.rule);new=self.c.execute("INSERT INTO periodos(anio,mes) VALUES(2026,'Diciembre')").lastrowid;copy_period(self.c,self.p,new);r=self.c.execute('SELECT * FROM pagos WHERE periodo=?',(new,)).fetchone();self.assertEqual(r['monto'],'');self.assertEqual(r['vinculo'],self.pay);self.assertEqual(self.c.execute('SELECT monto FROM pagos WHERE id=?',(self.pay,)).fetchone()[0],'2500.00')
 def test_closed(self):
  self.c.execute('UPDATE periodos SET cerrado=1 WHERE id=?',(self.p,))
  with self.assertRaises(ValueError):apply(self.c,self.pay,self.rule)
 def test_paid(self):
  self.c.execute("UPDATE pagos SET estado='PAGADO' WHERE id=?",(self.pay,))
  with self.assertRaises(ValueError):adjustment(self.c,self.pay,'2026-11-02','Descuento fijo','x','1')
 def test_combined(self):
  apply(self.c,self.pay,self.rule);self.c.execute("UPDATE pagos SET estado='PAGADO' WHERE id=?",(self.pay,));rh=self.new('0','RH');d=apply(self.c,rh,{**self.rule,'origen':self.pay,'total_acordado':'4000'});self.assertEqual(d['resultado']['pago'],'1500.00');self.c.execute("UPDATE pagos SET estado='Pendiente' WHERE id=?",(self.pay,));self.assertEqual(self.c.execute('SELECT importe_validado FROM pagos WHERE id=?',(rh,)).fetchone()[0],0)
 def test_trash_restore(self):
  i=adjustment(self.c,self.pay,'2026-11-02','Descuento fijo','x','1');delete_item(self.c,'ajustes',i);self.assertEqual(preview(self.c,self.pay,self.rule)['resultado']['pago'],'2500.00');delete_item(self.c,'ajustes',i,True);self.assertEqual(preview(self.c,self.pay,self.rule)['resultado']['pago'],'2499.00')
 def test_doc_dedup(self):self.assertEqual(documento(self.c,self.pay,'x',b'abc'),documento(self.c,self.pay,'y',b'abc'))
 def test_backup(self):
  self.c.commit()
  with tempfile.TemporaryDirectory() as t:
   p=backup(self.c,Path(t)/'b.sqlite');c=sqlite3.connect(p);self.assertEqual(c.execute('SELECT count(*) FROM pagos').fetchone()[0],1);c.close()
 def test_password(self):
  h=password_hash('long-pass-123');self.assertTrue(verify('long-pass-123',h));self.assertFalse(verify('wrong',h))
 def test_encrypted_backup(self):
  data=encrypt_backup(b'sample','long-pass-123');self.assertNotIn(b'sample',data);self.assertEqual(decrypt_backup(data,'long-pass-123'),b'sample')
  with self.assertRaises(ValueError):decrypt_backup(data,'wrong-pass-123')
if __name__=='__main__':unittest.main()
