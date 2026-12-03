# GPI & ERCON | Gestión administrativa (Web)

Aplicación web administrativa construida con **React + TypeScript + Vite + Tailwind CSS**, migrada desde la aplicación original de escritorio en Python/Tkinter (`G0uthat/gpitest`).

## Módulos implementados

- **Inicio**: indicadores por empresa y periodo, flujo guiado de 4 etapas y acceso directo a pendientes.
- **Sueldos, Historial y Reportes**: búsqueda, filtros, columnas configurables, edición de vínculo, cálculo con asistente paso a paso (`HALF_UP`), pago combinado, validación, registro de pagos y exportación real en **XLSX**, **CSV**, **PDF** y **Plantilla V3**.
- **Personal**: gestión de empleados, ficha de identificación y datos bancarios con confirmación.
- **Asistencia**: tabla diaria y calendario mensual, jornadas de 2 o 4 marcas, cruce de medianoche, refrigerio, permisos/viajes/inasistencias y aprobación por lotes.
- **Documentos (Revisión biométrica)**: carga de evidencias (imágenes), asociación a vínculo/periodo, recorte y zoom interactivo, parser local de marcaciones con edición de filas y creación de asistencia pendiente.
- **Descuentos y horas extras**: registro de ajustes por importe fijo, horas o días, con retiro y recuperación lógica.
- **Calendario**: agenda administrativa de feriados, pagos, vencimientos y recordatorios por periodo.
- **Papelera**: recuperación o eliminación permanente de registros borrados lógicamente.
- **Configuración**: tema Claro/Oscuro, contraseña local, cierre/reapertura de periodos, exportación e importación de respaldos JSON y auditoría.

## Diferencias respecto a la versión de escritorio

- **Almacenamiento**: la base SQLite local y los respaldos cifrados AES-GCM/DPAPI se adaptaron a persistencia en navegador (`localStorage`) con exportación e importación de respaldos en JSON.
- **OCR de escritorio**: en lugar del binario nativo de Tesseract/PyMuPDF, el módulo de Documentos ofrece visor con zoom/recorte, reconocimiento de texto/cuadrículas ingresado o de demo y editor manual de marcaciones.
- **Marco nativo**: se omitieron la barra de título nativa de Windows y las integraciones específicas del sistema operativo (carpetas locales y compilación EXE).

## Mejoras de interfaz y facilidad de uso

- **Diseño limpio sin degradados**: superficies planas en modo Claro y Oscuro con jerarquía tipográfica (`Plus Jakarta Sans` + `JetBrains Mono` tabular).
- **Guía interactiva (`F1` o botón *Guía interactiva*)**: resaltado visual paso a paso sobre cada control real de la pantalla actual o recorrido completo de 10 pasos.
- **Buscador rápido (`Ctrl + K`)**: busca trabajadores, salta entre módulos o crea un mes al instante.
- **Flujos simplificados**:
  - **Inicio**: tarjeta inteligente *"Siguiente paso recomendado"* según los pendientes reales del mes.
  - **Sueldos**: filtros rápidos por estado (*Por revisar*, *Listos para pagar*, *Pagados*, *Sin importe*), selección por lotes y panel lateral con acciones de un clic.
  - **Asistencia**: plantillas rápidas de jornada (`8h normal`, `8h corrido`, `8h + 1h ref.`, `Medio día`, `Inasistencia`), cálculo en vivo y aprobación por lotes.

## Ejecución web local

```bash
npm install
npm run dev
```

La aplicación se sirve en `http://localhost:3000`.

## Build PC sin bordes y GitHub Actions YAML

La aplicación incluye una envoltura de escritorio **Electron sin bordes (`frame: false`)** con botones propios de Minimizar, Maximizar y Cerrar integrados en la barra superior:

- **En GitHub Actions (`.github/workflows/build-pc.yml`)**: abre la pestaña **Actions** → **Build PC Sin Bordes (Windows EXE)** → **Run workflow**, elige `both`, `portable` o `nsis` y descarga el `.exe` desde los *Artifacts*.
- **En Windows local (`build_pc.bat`)**: ejecuta `build_pc.bat` (o `build_pc.bat portable`) para generar los instaladores/portables en `release\`.

