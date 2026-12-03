import unittest
from motor import calcular, money, dec, duracion
class Motor(unittest.TestCase):
 def test_ejemplos(self):
  for expr,expected in [(dec(2800)/17*2,'329.41'),(dec(1700)/21*6,'485.71'),(dec(1230)/30*7/5,'57.40'),(dec(1800)/30*7/5/9*5,'46.67'),(dec('9.33')*9,'83.97'),(dec('9.26')*3,'27.78'),(dec('7.41')*dec('19.5'),'144.50')]: self.assertEqual(str(money(expr)),expected)
 def test_pago(self): self.assertEqual(calcular(2500,30,9,4,3)['pago'],'2490.74')
 def test_noche(self): self.assertEqual(duracion('07:28','00:11',0),1003)
 def test_divisor(self):
  with self.assertRaises(ValueError):calcular(2500,0,9)
if __name__=='__main__':unittest.main()
