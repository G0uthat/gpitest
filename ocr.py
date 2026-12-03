"""OCR local; solo propone datos. Nunca modifica asistencia ni salarios."""
import io,os,re,sys,shutil
from pathlib import Path
from PIL import Image,ImageOps,ImageEnhance
import numpy as np
import pytesseract
from pytesseract import Output
CLOCK=re.compile(r'(?<!\d)([01]?\d|2[0-3])[:.]([0-5]\d)(?!\d)')

def setup():
 os.environ.setdefault("OMP_THREAD_LIMIT","1")
 base=Path(getattr(sys,'_MEIPASS',Path(__file__).parent))
 candidates=[os.getenv('GPI_TESSERACT'),str(base/'ocr_runtime'/'tesseract.exe'),str(Path(os.getenv('ProgramFiles','C:/Program Files'))/'Tesseract-OCR'/'tesseract.exe'),shutil.which('tesseract')]
 for p in candidates:
  if p and Path(p).is_file():
   pytesseract.pytesseract.tesseract_cmd=p
   if (Path(p).parent/'tessdata').is_dir():os.environ['TESSDATA_PREFIX']=str(Path(p).parent/'tessdata')
   return
 raise RuntimeError('OCR local no instalado. Utiliza el instalador de Tesseract o compila con ocr_runtime.')

def pages(data,name):
 if name.lower().endswith('.pdf') or data[:4]==b'%PDF':
  import fitz
  with fitz.open(stream=data,filetype='pdf') as doc:
   for p in doc:
    pix=p.get_pixmap(matrix=fitz.Matrix(2,2),alpha=False);yield Image.frombytes('RGB',(pix.width,pix.height),pix.samples)
 else:
  im=Image.open(io.BytesIO(data));yield ImageOps.exif_transpose(im).convert('RGB')

def clusters(indices):
 groups=[]
 for x in indices:
  if groups and x<=groups[-1][-1]+2:groups[-1].append(x)
  else:groups.append([x])
 return [int(round(sum(g)/len(g))) for g in groups]

def grid(im):
 a=np.asarray(im.convert('RGB')).astype('int16'); r,g,b=a[:,:,0],a[:,:,1],a[:,:,2]
 green=(g>r+20)&(g>b+12)&(r<180)&(g>50)
 h,w=green.shape
 xs=clusters(np.flatnonzero(green.sum(axis=0)>max(8,h*.29)))
 ys=clusters(np.flatnonzero(green.sum(axis=1)>w*.35))
 if len(xs)<5 or not ys:return None
 # find row separator nearest the footer, excluding bottom border
 y=ys[-2] if len(ys)>=3 else -1
 bottom=ys[-1] if len(ys)>=3 else h
 if y<h*.25 or bottom-y<8:y=-1
 if y<0:return None
 # widths must be plausible; retain a continuous run, no invented day numbers
 if xs[0]>8 and xs[0]<w*.10:xs=[0]+xs
 spans=[(x,z) for x,z in zip(xs,xs[1:]) if 12<=z-x<=w*.25]
 if len(spans)<4:return None
 return spans,y,bottom,green

def clean(im,mask=None):
 a=np.array(im.convert('RGB'))
 if mask is not None:a[mask]=255
 # preserve blue day labels; remove cyan header bands
 cyan=(a[:,:,1]>145)&(a[:,:,2]>145)&(a[:,:,0]<100);a[cyan]=255
 return ImageOps.autocontrast(Image.fromarray(a).convert('L'))

def data_words(im,scale=3,psm=11,whitelist=None):
 enlarged=im.resize((im.width*scale,im.height*scale),Image.Resampling.LANCZOS)
 d=pytesseract.image_to_data(enlarged,lang='eng',config=f'--psm {psm}'+(f' -c tessedit_char_whitelist={whitelist}' if whitelist else ''),output_type=Output.DICT,timeout=60)
 out=[]
 for i,t in enumerate(d['text']):
  if not t.strip():continue
  try:conf=float(d['conf'][i])
  except ValueError:conf=-1
  out.append(dict(text=t.strip(),x=(d['left'][i]+d['width'][i]/2)/scale,y=(d['top'][i]+d['height'][i]/2)/scale,conf=conf))
 return out

def recognize(im):
 setup();g=grid(im)
 if not g:
  text=pytesseract.image_to_string(clean(im),lang='eng',config='--psm 6',timeout=60)
  return {'kind':'texto','text':text,'rows':[],'warning':'No se detectó una cuadrícula biométrica inequívoca. Revisar texto; no se generan días.'}
 spans,footer,bottom,mask=g;gray=clean(im,mask); words=data_words(gray)
 # OCR footer separately for higher confidence; not use positions of surrounding AI text
 # Isolate blue numerals, stack one cell per row to preserve boundaries.
 rgb=np.asarray(im.convert('RGB')).astype('int16');r,g,b=rgb[:,:,0],rgb[:,:,1],rgb[:,:,2]
 blue=(b>r+25)&(b>g+25)
 stack=Image.new('L',(140,len(spans)*56),255)
 for idx,(x,z) in enumerate(spans):
  a=np.where(blue[footer+1:bottom,x+1:z],0,255).astype('uint8');tile=Image.fromarray(a);tile=tile.resize((tile.width*3,tile.height*3),Image.Resampling.NEAREST);tile.thumbnail((130,46));stack.paste(tile,((140-tile.width)//2,idx*56+(56-tile.height)//2))
 footer_words=data_words(stack,1,6,'0123456789')
 by_cell={}
 for w in footer_words:
  if re.fullmatch(r'\d{1,2}',w['text']) and 1<=int(w['text'])<=31:by_cell.setdefault(int(w['y']//56),[]).append(w)
 rows=[];unmapped=[]
 for idx,(x,z) in enumerate(spans):
  nums=by_cell.get(idx,[])
  marks=[];conf=[]
  for w in sorted((v for v in words if x<v['x']<z and v['y']<footer),key=lambda t:t['y']):
   for m in CLOCK.finditer(w['text']):marks.append(f'{int(m[1]):02}:{m[2]}');conf.append(w['conf'])
  if not marks:continue
  if len(nums)!=1 or nums[0]['conf']<40:
   tile=Image.fromarray(np.where(blue[footer+1:bottom,x+1:z],0,255).astype('uint8')); tile=ImageOps.expand(tile,border=4,fill=255)
   alt=[v for v in data_words(tile,5,7,'0123456789') if re.fullmatch(r'\d{1,2}',v['text']) and 1<=int(v['text'])<=31]
   if len(alt)==1 and (len(nums)!=1 or alt[0]['conf']>nums[0]['conf']):nums=alt
  if len(nums)!=1:
   unmapped.append({'x':x,'marks':marks});rows.append({'day':'','marks':' '.join(marks),'confidence':0,'warning':'Día no reconocido; completar'});continue
  day=int(nums[0]['text']); rows.append({'day':day,'marks':' '.join(marks),'confidence':round(min(conf+[nums[0]['conf']]),1),'warning':'Revisar' if len(marks) in (2,4) else 'Marcaciones incompletas'})
 # duplicate/out-of-order day recognition is uncertain; no automatic date mapping
 days=[r['day'] for r in rows if isinstance(r['day'],int)]
 if len(days)!=len(set(days)) or days!=sorted(days):
  for r in rows:r['warning']='Secuencia de días dudosa'
 return {'kind':'cuadricula','rows':rows,'text':'\n'.join(w['text'] for w in words),'unmapped':unmapped,'warning':f'{len(rows)} columnas con horas detectadas; {len(unmapped)} sin día reconocido. Verificar todos los días, horas y refrigerios.'}
