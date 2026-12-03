from decimal import Decimal, ROUND_HALF_UP
from datetime import datetime

def dec(x):
    d=Decimal(str(x if x not in ('',None) else 0))
    if not d.is_finite(): raise ValueError('Número no finito')
    return d

def money(x): return dec(x).quantize(Decimal('.01'),rounding=ROUND_HALF_UP)

def calcular(base,dias,jornada,faltas=0,extras=0,tarifa=None,factor=1,otros=0,trabajados=None,adicionales=0):
    b,d,j,f,e,k,o,a=map(dec,(base,dias,jornada,faltas,extras,factor,otros,adicionales))
    if d<=0 or j<=0 or min(b,f,e,k,o,a)<0: raise ValueError('Valores o divisores inválidos')
    if trabajados not in (None,'') and not 0<=dec(trabajados)<=d: raise ValueError('Días trabajados inválidos')
    rate=b/d/j; te=rate if tarifa in (None,'') else dec(tarifa)
    if te<0: raise ValueError('Tarifa negativa')
    sueldo=money(b if trabajados in (None,'') else b/d*dec(trabajados)); descuento=money(rate*f); adicional=money(e*te*k)
    return dict(base=str(sueldo),tarifa=str(rate),tarifa_extra=str(te*k),descuento=str(descuento),extra=str(adicional),otros=str(money(o)),adicionales=str(money(a)),pago=str(money(sueldo-descuento+adicional-money(o)+money(a))))

def minutos(h):
    t=datetime.strptime(h.strip(),'%H:%M'); return t.hour*60+t.minute

def jornada_min(marcas,refrigerio=0,nocturno=False):
    if len(marcas) not in (2,4): raise ValueError('Se requieren 2 o 4 marcaciones verificadas')
    xs=[minutos(x) for x in marcas]; roll=0; prev=xs[0]; out=[prev]
    for x in xs[1:]:
        if x+roll<=prev:
            if not nocturno or roll or x+roll==prev: raise ValueError('Orden de horas inválido; verificar cambio de día')
            roll=1440
        prev=x+roll;out.append(prev)
    if out[-1]-out[0]>=1440: raise ValueError('Jornada de 24 horas o más; revisar')
    r=int(refrigerio)
    if r<0 or (len(xs)==4 and r): raise ValueError('No duplicar refrigerio en cuatro marcaciones')
    n=sum(out[i+1]-out[i] for i in range(0,len(out),2))-r
    if n<0: raise ValueError('Refrigerio superior a jornada')
    return n

def duracion(entrada,salida,refrigerio): return jornada_min([entrada,salida],refrigerio,True)
