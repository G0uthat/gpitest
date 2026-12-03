"""Opt-in real workbook verification; only emits aggregate counts, never names/hours."""
import sys,io
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
from openpyxl import load_workbook
from ocr import recognize

def run(path):
 w=load_workbook(path);inputs=[]
 for s in w:
  if s.title in ('Noviembre','Hoja14','CUMPLEAÑOS'):continue
  for i in s._images:
   inputs.append(i._data())
 def check(data):
  try:
   result=recognize(Image.open(io.BytesIO(data)));return (result['kind'],len(result['rows']),len(result.get('unmapped',[])),sum(1 for x in result['rows'] if x.get('warning')=='Secuencia de días dudosa'))
  except Exception:return ('error',0,0,0)
 with ThreadPoolExecutor(max_workers=3) as pool:out=list(pool.map(check,inputs))
 for j,r in enumerate(out,1):print(j,*r)
 print('total',len(out),'cuadriculas',sum(x[0]=='cuadricula' for x in out),'filas candidatas',sum(x[1] for x in out),'sin dia',sum(x[2] for x in out))
if __name__=='__main__':run(sys.argv[1])
