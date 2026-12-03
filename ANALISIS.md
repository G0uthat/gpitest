# Informe de reglas y validación

Fuente: archivo original de noviembre. 22 filas con nombres, 25 imágenes de hojas individuales. Se excluye CUMPLEAÑOS; Hoja14 se analiza como evidencia auxiliar. La hoja principal dice Noviembre y A4 dice Octubre 2026; el usuario debe confirmar periodo. Importación probada en SQLite en memoria: 22 vínculos y 25 imágenes, 11 sin asociación inequívoca por nombre. No se incluyen los datos personales en el paquete.

| Ubicación | Operación | Interpretación y revisión |
|---|---|---|
| Noviembre M7/M8 y M14 | J-K | Pago menos descuento; no asumir que K es exclusivamente horas. |
| Noviembre M9/K9, M13/K13 | Pago fijo o resta de importe; K=J-M | Diferencia monetaria, naturaleza del descuento pendiente. |
| Noviembre M10/K10 | (J/31)*24-111 | Proporcional y ajuste; K contiene prácticamente el pago, no un descuento convencional. |
| Noviembre J17 | 2500-M16 | Pago combinado; revisar relación y no duplicar ingresos. |
| Noviembre J21 | 60*20 | Tarifa diaria y días aparentemente; confirmar. |
| Noviembre L22:L25 | 9.33*9; 9.26*3; 9.26*3; 7.41*19.5 | Tarifas explícitas, no inferir jornada ni base legal. |
| Noviembre M30:M34 | SUM(M7:M29), M31=M30, M34=M31+M26 | M34 añade nuevamente M26; no replicar. |
| Hoja14 I6:I8 | I4/I5; I6*2; I7-I4 | Cálculo proporcional; confirmar signo y divisor. |
| Hoja14 E12:E15; H19:I22 | base/30*7/5 y /9*5 | Factores semanales y jornada; confirmar significado. |
| Janny H19:I22 | /30, *22, *7/5 | Proporción y descuento especial; no aplicar globalmente. |
| Hoja individual B H15:H17 | 1800/30/9*9 | No coincide con tarifa 9.33 de la hoja principal. |
| Hoja individual C N18:N20 | N16/N17*15 y *6 | Proporción por días; validar base 21. |

Los siete ejemplos aritméticos del texto pasan las pruebas con redondeo HALF_UP. Para 7.41*19.5 se obtiene 144.495, que redondea a 144.50. El cálculo ordinario usa base/días/jornada y tarifa adicional configurable; no presume divisores. El importe histórico importado conserva precisión original. No se ha comprobado el cumplimiento normativo ni las jornadas efectivas. El OCR ejecutado en una imagen real devuelve texto, sin validación de exactitud tabular. No declarar reglas aprobadas hasta que administración las confirme.

## Actualización V2

La importación conserva 22 vínculos, 25 imágenes y 11 pendientes de asociación. Se evita la doble suma M26 porque se totalizan las filas, sin importar fórmulas de resumen como registros. El OCR se limita a proponer marcaciones; no se considera que reproduzca los resúmenes IA exactamente. Los divisores especiales, descuentos históricos agregados, significado de fechas y reglas de recargo siguen pendientes de aprobación. El módulo de ajustes permite ingresar importes y tarifas explícitos, y la regla general se aplica solo cuando el administrador confirma sus parámetros. El pago combinado requiere validación previa del vínculo origen para evitar doble contabilización.
