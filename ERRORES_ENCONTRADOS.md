# ERRORES_ENCONTRADOS.md

# 🔎 Bitácora de auditoría — Proyecto Amarillo

## 1. Investigación

| # | Actividad | Hallazgo / Resultado |
|---|---|---|
| 1 | Configuración del repositorio | Fork conectado mediante `origin` y repositorio original mediante `upstream`. |
| 2 | Sincronización inicial | Rama `master` sincronizada con `origin/master`; árbol de trabajo limpio. |
| 3 | Revisión del README | Identificados 10 errores intencionales relacionados principalmente con seguridad y arquitectura. |
| 4 | Revisión de dependencias | Identificado stack NestJS, Prisma, PostgreSQL, JWT y herramientas de testing. |
| 5 | Revisión de estructura | Identificados módulos Auth, Users, Productos, Pedidos y Prisma; ubicados controllers, services, DTOs, guards y decorators. |
| 6 | Revisión de Prisma y base de datos | Identificados modelos User, Producto y Pedido, relaciones, enums y restricciones. Esquema validado correctamente. |
| 7 | Revisión de módulos y endpoints | Se localizaron endpoints públicos y protegidos para orientar la auditoría de seguridad y autorización. |
| 8 | Revisión de autenticación y autorización | Se auditan mecanismos de autenticación JWT, registro de usuarios, control de roles y propiedad de recursos. Se identificaron y corrigieron vulnerabilidades relacionadas con validación de tokens, escalamiento de privilegios, acceso no autorizado y exposición de información sensible.|
| 9 | Revisión de pruebas | Se implementaron pruebas unitarias, HTTP y de integración para validar autenticación, autorización, protección de datos, validación de entradas y operaciones de inventario. Se ejecutaron 29 pruebas unitarias y 9 pruebas E2E; las validaciones de compilación y lint también finalizaron correctamente. |

---

## 2. Errores identificados

### ERR-001 — Email no definido como campo único

- **Estado:** Corregido y validado a nivel de esquema y compilación; migración de base de datos pendiente.
- **Prioridad:** Alta
- **Ubicación:** `prisma/schema.prisma` / `src/users/users.service.ts`

**Descripción:**  
El servicio de usuarios utilizaba `findUnique()` para buscar usuarios mediante email, pero el campo `email` no estaba definido como único en el modelo Prisma, provocando un error de compilación TypeScript.

**Evidencia:**  
La consulta utilizaba:

```typescript
return this.prisma.user.findUnique({ where: { email } });
```

La compilación generó el error `TS2322`, indicando que `email` no era válido dentro de `UserWhereUniqueInput`.

**Solución:**  
Se agregó la restricción `@unique` al campo `email` del modelo `User` en `prisma/schema.prisma`.

**Validación:**
- `npx prisma validate` → Correcto.
- `npx prisma generate` → Correcto.
- `npm run build` → Correcto.

**Pendiente:**  
Aplicar y verificar la migración correspondiente en la base de datos para que la restricción de unicidad exista también físicamente.

---

### ERR-002 — Validación incorrecta de tokens JWT

- **Estado:** Corregido y validado mediante pruebas unitarias.
- **Prioridad:** Crítica
- **Ubicación:** `src/auth/auth.service.ts` / `src/auth/guards/jwt-auth.guard.ts`

**Descripción:**  
El guard de autenticación utilizaba `jwt.decode()` para interpretar el contenido del token, sin verificar su firma criptográfica. Esto permitía confiar en claims que podían ser manipulados por un atacante.

**Evidencia:**  
Se identificó el uso de:

```typescript
request.user = jwt.decode(token);
```

La función `decode()` interpreta el contenido del token, pero no valida que haya sido firmado con la clave legítima del servidor.

**Solución:**
- Se reemplazó `jwt.decode()` por `jwt.verify()`.
- El secreto JWT se obtiene mediante `ConfigService`, utilizando `JWT_SECRET`.
- Se implementó manejo de tokens inválidos, expirados y configuración de secreto ausente.
- Se agregó control para solicitudes sin token.

**Validación:**
Pruebas unitarias mediante Vitest:

- Token válido → Aceptado.
- Token manipulado → Rechazado.
- Token expirado → Rechazado.
- Token firmado con otra clave → Rechazado.
- Solicitud sin token → Rechazada.
- `JWT_SECRET` ausente → Rechazado.

**Resultado:** 6/6 pruebas aprobadas.

---

### ERR-003 — Escalamiento de privilegios durante el registro

- **Estado:** Corregido y validado mediante pruebas unitarias.
- **Prioridad:** Crítica
- **Ubicación:** `src/users/dto/create-user.dto.ts` / `src/users/users.service.ts`

**Descripción:**  
El endpoint de registro permitía recibir el rol del usuario mediante el DTO. Esto posibilitaba que un cliente intentara registrarse con privilegios superiores, como `ADMIN`, en lugar de recibir exclusivamente el rol predeterminado.

**Evidencia:**  
El DTO original permitía recibir el campo `role` y el servicio utilizaba:

```typescript
role: createUserDto.role ?? 'USER',
```

Por lo tanto, el rol proporcionado por el cliente podía utilizarse durante la creación de la cuenta.

**Solución:**
- Se eliminó el campo `role` del `CreateUserDto`.
- Se estableció la asignación fija del rol en el servicio:

```typescript
role: 'USER',
```

De esta manera, el backend controla los privilegios asignados durante el registro.

**Validación:**
Pruebas unitarias mediante Vitest:

- Intento de registro solicitando el rol `ADMIN` → Se crea el usuario con `USER`.
- Registro de email existente → Rechazado.
- La respuesta de creación no incluye la contraseña.

**Resultado:** 2/2 pruebas aprobadas.

---

### ERR-004 — Acceso a pedidos ajenos

- **Estado:** Corregido; autorización validada mediante pruebas unitarias. Validación HTTP pendiente.
- **Prioridad:** Alta
- **Ubicación:** `src/pedidos/pedidos.controller.ts` / `src/pedidos/pedidos.service.ts`

El servicio verifica que el usuario sea propietario del pedido o administrador antes de modificarlo. Las pruebas cubren acceso del propietario, rechazo a terceros y acceso administrativo.

---

### ERR-005 — Doble descuento de inventario

- **Estado:** Corregido y validado con PostgreSQL aislado.
- **Prioridad:** Alta
- **Ubicación:** `src/pedidos/pedidos.service.ts`

**Causa:** La lectura del estado y la actualización posterior no protegían el pedido frente a confirmaciones simultáneas. Una transacción, por sí sola, no evita que ambas solicitudes lean el mismo estado.

**Solución:** Dentro de una transacción se cambia el estado con una condición sobre el estado anterior; solo quien consigue el cambio mueve inventario. La confirmación descuenta stock únicamente si hay suficiente; la cancelación de un pedido confirmado lo devuelve. Si falla el movimiento, se revierte también el cambio de estado. Confirmar o cancelar de nuevo es idempotente; un pedido cancelado no se reactiva y se rechaza volver de confirmado a pendiente.

**Validación:** Las pruebas unitarias cubren transiciones, autorización, conflictos y falta de stock. Las pruebas de integración usan PostgreSQL real y coordinan dos transacciones para que ambas lean el estado antes de competir por actualizarlo: verifican confirmaciones y cancelaciones simultáneas, además de dos pedidos que compiten por stock insuficiente y el rollback del pedido fallido.

**Archivos:** `src/pedidos/pedidos.service.ts`, `src/pedidos/pedidos.service.spec.ts`, `test/inventario.integration.e2e-spec.ts`.

---

### ERR-006 — Falso éxito al eliminar productos

- **Estado:** Corregido y validado con PostgreSQL aislado.
- **Prioridad:** Alta
- **Ubicación:** `src/productos/productos.service.ts`

**Causa:** Un `catch` general devolvía éxito incluso cuando el producto no existía o la base de datos rechazaba la eliminación.

**Solución:** Se devuelve el producto eliminado; se propaga el error de producto inexistente y se traduce la violación de clave foránea Prisma `P2003` a conflicto HTTP 409. Si el producto desaparece entre la búsqueda y la eliminación, `P2025` se traduce a HTTP 404. Otros errores se propagan.

**Validación:** Las pruebas unitarias cubren eliminación exitosa, inexistencia, `P2003`, `P2025` y errores inesperados. Una prueba de integración verifica el rechazo real al eliminar un producto con pedidos.

**Archivos:** `src/productos/productos.service.ts`, `src/productos/productos.service.spec.ts`, `test/inventario.integration.e2e-spec.ts`.

---

### ERR-007 — Exposición del hash de contraseña en el perfil

- **Estado:** Corregido y validado mediante HTTP con Prisma simulado.
- **Prioridad:** Alta
- **Ubicación:** `src/users/users.service.ts` / `src/users/users.controller.ts`

**Causa:** `GET /users/me` devolvía el resultado completo de `findById()`, incluido el hash de la contraseña.

**Solución:** La consulta selecciona únicamente `id`, `name`, `email`, `role` y `createdAt`. La búsqueda por email usada para autenticación conserva el acceso al hash.

**Validación:** Una prueba HTTP verifica los campos del perfil y la ausencia de `password`; otra comprueba que el inicio de sesión válido sigue funcionando.

**Archivos:** `src/users/users.service.ts`, `test/auditoria-seguridad.e2e-spec.ts`.

---

### ERR-008 — Asignación masiva en productos

- **Estado:** Corregido y validado mediante pruebas unitarias y HTTP con Prisma simulado.
- **Prioridad:** Alta
- **Ubicación:** `src/productos/productos.controller.ts` / `src/productos/productos.service.ts`

**Causa:** Se pasaba el DTO completo a Prisma sin rechazar propiedades ajenas a él, lo que permitía intentar operaciones anidadas sobre pedidos mediante los endpoints administrativos de productos.

**Solución:** Los endpoints de productos rechazan campos no declarados con HTTP 400. Además, el servicio construye explícitamente los datos de creación y actualización a partir de los campos permitidos, como protección para llamadas directas al servicio.

**Validación:** Las pruebas HTTP rechazan propiedades `pedidos` en creación y actualización y aceptan datos válidos. Las pruebas unitarias verifican que el servicio no envía campos adicionales a Prisma.

**Archivos:** `src/productos/productos.controller.ts`, `src/productos/productos.service.ts`, `src/productos/productos.service.spec.ts`, `test/auditoria-seguridad.e2e-spec.ts`.

---

### ERR-009 — Enumeración de usuarios mediante login

- **Estado:** Corregido en login y validado mediante pruebas unitarias y HTTP con Prisma simulado.
- **Prioridad:** Media
- **Ubicación:** `src/auth/auth.service.ts`

**Causa:** Los mensajes de error distinguían entre un correo inexistente y una contraseña incorrecta.

**Solución:** Ambos casos devuelven el mismo error HTTP 401. Cuando no existe el usuario, se compara un hash bcrypt ficticio de coste 10 para evitar omitir completamente el trabajo de comparación; esto no garantiza tiempos idénticos.

**Validación:** Las pruebas comprueban respuestas HTTP iguales, comparación del hash ficticio, rechazo incluso si ese hash coincide y funcionamiento del inicio de sesión válido.

**Pendiente:** El registro todavía indica si el correo ya existe; resolver esa vía requiere definir el comportamiento de registro y no se cambió en esta corrección.

**Archivos:** `src/auth/auth.service.ts`, `src/auth/auth.service.spec.ts`, `test/auditoria-seguridad.e2e-spec.ts`.

---

### Otros hallazgos de la auditoría

- **ERR-010 — Producto inexistente al crear un pedido:** pendiente; falta traducir el error de clave foránea.
- **ERR-011 — Valores `null` en actualización de productos:** pendiente; algunos campos no nulos pasan la validación y Prisma los rechaza.
- **ERR-012 — Productos duplicados al repetir el seed:** pendiente; requiere definir una identidad estable para los datos de ejemplo.

Estos hallazgos fueron identificados mediante análisis estático. El README menciona diez errores intencionales, pero no permite determinar cuáles de los doce hallazgos identificados corresponden exactamente a esos diez.

---

## 3. Estado general

| Total identificados | Corregidos | Validados | Pendientes |
|---|---|---|---|
| 12 | 9 | 9 con validaciones parciales | 3 sin corregir |

> ERR-001 aún requiere verificar la migración física; ERR-002 la configuración segura del secreto; ERR-003 y ERR-004 validación HTTP. Las pruebas de integración de ERR-005 y ERR-006 se realizaron en una base PostgreSQL temporal, no en la base de la aplicación. La enumeración de correos mediante registro sigue pendiente.

**Validación general:** `npm test` (29 pruebas), `npm run build`, `npm run lint` y `npm run test:e2e` (9 pruebas, incluidas las de inventario en PostgreSQL aislado) completados correctamente. Las pruebas HTTP específicas de ERR-007 a ERR-009 usan Prisma simulado.

La comprobación adicional `npx tsc --noEmit --incremental false`, que incluye las pruebas, falla por una importación preexistente de `supertest/types` en `test/app.e2e-spec.ts` (TS2307). La compilación de la aplicación con `npm run build` sí pasó.

La consulta `npx prisma migrate status` a la base configurada falló por autenticación (`P1000`), por lo que su estado de migraciones no pudo verificarse. En una ejecución e2e se registró además un reinicio de `ObserveAgentWorker`, aunque las pruebas terminaron correctamente.

Para repetir las pruebas de integración, preparar una base PostgreSQL **exclusiva para pruebas** con el esquema aplicado y ejecutar `npm run test:e2e` con `TEST_DATABASE_URL` apuntando a ella. Sin esa variable, esas pruebas se omiten. El test e2e existente usa `DATABASE_URL`; para aislar toda la ejecución, configurarla también hacia la base de pruebas.

---

## 4. Historial de correcciones

| Error | Modificación | Resultado |
|---|---|---|
| ERR-001 | Se agregó `@unique` al campo `email` del modelo `User`. | Esquema validado y compilación exitosa; migración pendiente. |
| ERR-002 | Se sustituyó `jwt.decode()` por `jwt.verify()` y se implementó validación mediante `JWT_SECRET`. | 6 pruebas unitarias aprobadas. |
| ERR-003 | Se eliminó el rol del DTO de registro y se asignó `USER` directamente desde el servicio. | 2 pruebas unitarias aprobadas. |
| ERR-004 | Se verifica propiedad del pedido o rol administrativo. | Pruebas unitarias aprobadas; validación HTTP pendiente. |
| ERR-005 | Transiciones condicionales y movimientos de inventario atómicos. | Pruebas unitarias y de concurrencia en PostgreSQL aprobadas. |
| ERR-006 | Se eliminó el falso éxito y se tradujeron errores Prisma específicos. | Pruebas unitarias y de clave foránea en PostgreSQL aprobadas. |
| ERR-007 | El perfil selecciona únicamente campos públicos. | Prueba HTTP aprobada; no expone el hash. |
| ERR-008 | Se rechazan campos adicionales y se limita la escritura a los campos permitidos. | Pruebas unitarias y HTTP aprobadas. |
| ERR-009 | Se unificaron los errores de login y se compara un hash ficticio para usuarios inexistentes. | Pruebas unitarias y HTTP aprobadas; enumeración mediante registro pendiente. |
