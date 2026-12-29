# Plan de mejora — Gestión Encantos

Análisis completo de la app (frontend React + API Express + Google Sheets) y plan de trabajo
ejecutado con subagentes, alternando modelos según el tipo de tarea.

## 1. Diagnóstico

### Seguridad
| # | Problema | Impacto |
|---|----------|---------|
| S1 | El registro está abierto: cualquiera con la URL puede crear una cuenta y ver **todas** las reservas y teléfonos de los huéspedes. | Alto |
| S2 | `JWT_SECRET` tiene un valor por defecto en el código. Si no está configurado en Vercel, cualquiera puede fabricar un token válido. | Alto |
| S3 | Cuando el token vence (7 días) la app no vuelve al login: todas las pantallas muestran errores. | Medio |

### Datos y bugs
| # | Problema |
|---|----------|
| D1 | Al editar una reserva vieja se recalcula el USD con el dólar **de hoy** → se distorsionan los ingresos históricos en USD. |
| D2 | Si falla dolarapi.com se usa un dólar fijo de 850 sin avisar. |
| D3 | No hay validación: se puede guardar una salida anterior a la entrada o una seña mayor al total. |
| D4 | No se detectan reservas superpuestas en la misma cabaña (riesgo de doble reserva entre Booking, Airbnb y directas). |
| D5 | La columna de acciones no entra en pantalla ("Enviar Recordatorio" queda cortado, se ve en la captura). |
| D6 | "Editar" abre el formulario arriba, fuera de la vista; "Nueva reserva" con una edición abierta queda en un estado inconsistente. |
| D7 | Gastos: la API permite editar, pero la pantalla no. |
| D8 | El panel vuelve a pedir todo al servidor cada vez que se cambia USD/ARS. |
| D9 | Cada operación crea un cliente de Google nuevo (se vuelve a autenticar en cada request → lento). |
| D10 | No se pueden agregar columnas nuevas a la planilla: las cabeceras sólo se escriben si la fila 1 está vacía, y las filas se escriben en un orden fijo. |
| D11 | `https-proxy-agent` se usa pero no está declarado en `package.json`. |
| D12 | El calendario importa el idioma español pero no lo usa (los días y meses salen en inglés). |

### Calidad de código
| # | Problema |
|---|----------|
| Q1 | Código muerto de Supabase (`supabase.ts`, `ical.ts`, `src/api/ical`, `GuestRegistration.tsx`) → 13 errores de TypeScript y 12 de lint. |
| Q2 | Lógica duplicada: tipo de cambio ×3, formato de montos ×2, cálculo de "en curso" sólo en el panel. |

### Funcionalidad que falta
| # | Mejora |
|---|--------|
| F1 | **Color por estado en el listado de reservas**: gris = finalizada, verde = en curso, blanco = próxima (pedido). |
| F2 | Nombre del huésped y canal de la reserva (Booking / Airbnb / Directo). |
| F3 | Filtros en el listado (Todas / Próximas / En curso / Pasadas). |
| F4 | Vista en tarjetas para el celular. |
| F5 | Ocupación del mes por cabaña en el panel. |

## 2. Equipo y asignación de modelos

| # | Tarea | Agente | Modelo | Por qué ese modelo |
|---|-------|--------|--------|--------------------|
| 0 | Contratos compartidos: tipos de la API, helper de estado de reserva, hook de tipo de cambio, sesión vencida | Orquestador | Opus | Define las interfaces que usan todos los demás |
| 1 | Backend: S1, S2, S3, D3, D4, D9, D10, D11 + tests del servidor | `backend` | **Opus** | Seguridad e integridad de datos sobre la planilla real: un error acá puede romper datos |
| 2 | Reservas: F1, F2, F3, F4, D1, D2, D5, D6, D12 | `frontend-reservas` | **Sonnet** | Trabajo de interfaz bien especificado |
| 3 | Gastos, Panel y limpieza: D7, D8, F5, Q1, Q2 | `frontend-gastos-panel` | **Sonnet** | Cambios de rutina con reglas claras |
| 4 | QA visual con datos de prueba y capturas | `qa` | **Sonnet** | Tarea mecánica |
| 5 | Revisión final del cambio completo | `reviewer` | **Opus** | Encontrar bugs sutiles (fechas, zonas horarias, migración de la planilla) |

Las tareas 1, 2 y 3 corren en paralelo, cada agente sobre sus propios archivos. La 4 y la 5 corren al final.

## 3. Contrato de la API (acordado antes de paralelizar)

**Reserva (`Huespedes`)** — campos nuevos:
- `guest_name: string` — nombre del huésped (opcional).
- `source: '' | 'Directo' | 'Booking' | 'Airbnb'` — canal.
- `exchange_rate: number` — ARS por USD usado al calcular los montos en USD (0 = desconocido, reservas viejas).

**Gasto (`Gastos`)** — campo nuevo: `exchange_rate: number`.

**POST/PUT `/api/guests`**
- `400 { message }` si los datos son inválidos (fechas, salida ≤ entrada, cabaña, montos negativos, seña > total).
- `409 { message, code: 'OVERLAP', conflict }` si se superpone con otra reserva de la misma cabaña.
  Reenviar con `allow_overlap: true` para guardar de todos modos. Que una salida coincida con la entrada siguiente **no** cuenta como superposición.
- Las noches (`num_nights`) las calcula el servidor a partir de las fechas.
- Devuelve la reserva completa con los saldos calculados.

**Auth**
- Registro permitido sólo si todavía no hay usuarios (primer usuario) o si el email está en `ALLOWED_EMAILS`.
- Token inválido o vencido → `401` (el frontend vuelve al login).

**Estado de una reserva** (`src/lib/reservations.ts`), con la fecha local de hoy:
- `past` (finalizada): salida < hoy
- `ongoing` (en curso): entrada ≤ hoy ≤ salida (el día de salida todavía cuenta como en curso)
- `upcoming` (próxima): entrada > hoy

## 4. Fase siguiente (propuesta, no incluida en este cambio)

1. **Sincronización iCal con Booking y Airbnb**: exportar un calendario por cabaña para que los canales bloqueen las fechas, e importar sus reservas. Es lo que más reduce el riesgo de doble reserva.
2. **Cobro del saldo**: botón "Marcar saldo cobrado" con fecha de cobro (hoy el saldo sólo baja editando la seña).
3. **Comisiones por canal** (Booking / Airbnb) e ingreso neto real.
4. ~~**Métricas**: tarifa promedio por noche, ocupación anual y comparación interanual.~~ Hecho: están en el resumen financiero del panel.
5. **Plantillas de WhatsApp editables**: bienvenida, recordatorio de saldo, pedido de reseña.
6. **Exportar a Excel/CSV**.
7. Dividir el bundle (832 kB) en partes más chicas, endurecer CORS (hoy acepta cualquier `*.vercel.app`) y limitar los intentos de login.

## 5. Recibos de reserva (fase 2)

Nueva sección "Recibos" para completar un recibo, obtener su número correlativo
(**N° 0053** es el próximo) y generar un PDF para compartir por WhatsApp.

### Equipo

| # | Tarea | Agente | Modelo | Por qué ese modelo |
|---|-------|--------|--------|--------------------|
| 0 | Contrato: tipos de la API, formato del recibo, función de compartir, logo | Orquestador | Opus | Lo usan los otros tres |
| 1 | API `/api/receipts`, hoja `Recibos`, numeración correlativa, tests | `backend-recibos` | **Sonnet** | CRUD sobre la infraestructura de planilla que ya existe |
| 2 | Generador del PDF fiel al diseño (jsPDF, dibujado vectorial) | `pdf-recibo` | **Opus** | Reproducir un diseño con coordenadas exige precisión y verificación visual |
| 3 | Pantalla de recibos, vista previa, compartir, acceso desde la reserva | `ui-recibos` | **Sonnet** | Interfaz bien especificada |
| 4 | Revisión final | `reviewer` | **Opus** | Numeración, fechas y compartir en celulares |

### Diseño (tomado del recibo en papel)
- Encabezado verde `#7e9474` con "RECIBO DE RESERVA" en blanco y negrita, y el logo a la derecha.
- El número de recibo ("N° 0053") va en el encabezado.
- Campos con borde punteado: Fecha (`10/2/2026`), Monto (`$100.000`), Huésped, Concepto y Detalle de reserva.
- "Datos del hospedaje": Titular, Teléfono y Dirección.
- Pie verde con "Documento no válido como factura".
- Helpers de formato en `src/lib/receipts.ts`.

### Contrato de la API
Hoja `Recibos` con las columnas: `id, number, receipt_date, guest_name, amount_ars, concept, detail, holder_name, holder_phone, holder_address, guest_id, created_at, updated_at`.

- `GET /api/receipts` → todos los recibos, del número más alto al más bajo.
- `GET /api/receipts/next` → `{ number, holder }`.
  - `number`: el número más alto + 1, o 53 si todavía no hay recibos (configurable con `RECEIPT_START_NUMBER`).
  - `holder`: los datos del hospedaje del último recibo, para no volver a escribirlos.
- `POST /api/receipts` → el recibo creado.
  - Si no viene `number`, se asigna el próximo.
  - Si viene un número ya usado → `409 { code: 'DUPLICATE_NUMBER' }`.
  - Datos inválidos → `400`.
- `PUT /api/receipts/:id` y `DELETE /api/receipts/:id`.

Los datos del titular no quedan en el código: se guardan en la planilla junto con cada recibo.

## 6. Etapas de mejora (diciembre de 2026)

La base de datos sigue siendo Google Sheets.

- **Etapa 1, correcciones** (hecha): campo de monto con puntos de miles que no cambia con la rueda del mouse, teléfonos
  locales y mensaje según la fecha en WhatsApp, borradores que se conservan, "Deshacer" al eliminar, comentarios visibles,
  una dirección por sección, límite de intentos de login y números guardados como números en la planilla.
- **Etapa 2, uso diario** (hecha): panel "Hoy" con llegadas, salidas y saldos, buscador, próximas llegadas primero,
  calendario que se puede tocar, datos compartidos entre pantallas e ícono para instalarla en el celular.
- **Etapa 3, control del dinero** (hecha): cobros de cada reserva (hoja `Pagos`), saldos por confirmar, comisión de Booking
  (15 % si la hoja `Comisiones` no dice otra cosa; en Airbnb y Directo el monto cargado es el final), reservas canceladas
  (`cancelled_at` y `retained_ars` en `Huespedes`), gastos por cabaña y mensuales (`cabin_number` y `recurring` en `Gastos`).
- **Etapa 4, canales** (hecha): calendarios iCal de Booking y Airbnb en los dos sentidos (hoja `Calendarios`). La app lee el
  de cada canal y avisa en el Panel las reservas sin cargar, las fechas que no coinciden, las posibles reservas dobles y las
  que el canal ya no tiene; no carga ni modifica nada sola. A cada canal le ofrece un calendario con las fechas ocupadas
  por los demás (`/api/ical/<canal>-<cabaña>-<clave>.ics`), sin datos del huésped. La clave sale de `JWT_SECRET`: si se
  cambia, hay que volver a pegar esos enlaces en Booking y Airbnb.
- **Pendiente de permiso del dueño**: convertir a número los montos que ya están guardados como texto en la planilla.
