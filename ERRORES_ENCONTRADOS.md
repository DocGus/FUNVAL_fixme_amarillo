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

- **Estado:** Corregido y validado a nivel de esquema y compilación; migración de base de datos pendiente DB no creada aun.
- **Prioridad:** Alta
- **Ubicación:** `prisma/schema.prisma` / `src/users/users.service.ts`

**Descripción:**  
El servicio de usuarios utilizaba `findUnique()` para buscar usuarios mediante email, pero el campo `email` no estaba definido como único en el modelo Prisma, provocando un error de compilación TypeScript.

**Evidencia:**  
La consulta utilizaba:

```
typescript
🔴 return this.prisma.user.findUnique({ where: { email } });
```

La compilación generó el error `TS2322`, indicando que `email` no era válido dentro de `UserWhereUniqueInput`.

**Solución:**  
Se agregó la restricción `@unique` al campo `email` del modelo `User` en `prisma/schema.prisma`.

```
model User { email String @unique }
```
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

```
typescript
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

```
typescript
role: createUserDto.role ?? 'USER',
```

Por lo tanto, el rol proporcionado por el cliente podía utilizarse durante la creación de la cuenta.

**Solución:**
- Se eliminó el campo `role` del `CreateUserDto`.
- Se estableció la asignación fija del rol en el servicio:

```
typescript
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

**Descripción:**
El sistema permitía que un usuario autenticado intentara modificar pedidos sin comprobar adecuadamente que fuera el propietario del recurso o que tuviera privilegios administrativos. Esto representaba una vulnerabilidad de control de acceso a nivel de objeto, conocida como IDOR/BOLA.

**Evidencia:**

```
async update(id: number, updatePedidoDto: UpdatePedidoDto) {
  🔴 return this.prisma.pedido.update({
    where: { id },
    data: updatePedidoDto,
  });
}
```

Durante la auditoría se identificó que la operación de actualización de pedidos requería verificar la identidad y los permisos del usuario que realizaba la solicitud.

No se conservó el fragmento exacto de la implementación vulnerable original.

**Solución:**

```
if (role !== 'ADMIN' && pedido.userId !== userId) {
  throw new ForbiddenException();
}
```

- Se modificó el método de actualización del servicio para recibir el identificador del usuario y su rol.
- Se incorporó una comprobación de propiedad del pedido antes de permitir su modificación.
- Se permite la operación cuando el usuario es propietario del pedido o tiene el rol `ADMIN`.
- Si el usuario no cumple ninguna de estas condiciones, se genera una excepción `ForbiddenException` (HTTP 403).

**Validación:**

Pruebas unitarias mediante Vitest:

- Usuario propietario → Puede modificar su pedido.
- Usuario ajeno → Operación rechazada con HTTP 403.
- Usuario con rol `ADMIN` → Puede modificar el pedido.

**Resultado:** Pruebas unitarias aprobadas.

**Pendiente:** Realizar validación HTTP para comprobar el comportamiento completo desde el endpoint `PATCH /pedidos/:id`.

---

### ERR-005 — Doble descuento de inventario

- **Estado:** Corregido y validado con PostgreSQL aislado.
- **Prioridad:** Alta
- **Ubicación:** `src/pedidos/pedidos.service.ts`

**Evidencia:** La lectura del estado y la actualización posterior no protegían el pedido frente a confirmaciones simultáneas. Una transacción, por sí sola, no evita que ambas solicitudes lean el mismo estado.

``` 
async update(id: number, updatePedidoDto: UpdatePedidoDto) {
  const pedido = await this.findOne(id);

  🔴 if (updatePedidoDto.estado === 'CONFIRMADO')
    await this.prisma.producto.update({
      where: { id: pedido.productoId },
      data: { stock: { decrement: pedido.cantidad } },
    });
  }

  return this.prisma.pedido.update({
    where: { id },
    data: { estado: updatePedidoDto.estado },
  });
}
```
**Solución:** Dentro de una transacción se cambia el estado con una condición sobre el estado anterior; solo quien consigue el cambio mueve inventario. La confirmación descuenta stock únicamente si hay suficiente; la cancelación de un pedido confirmado lo devuelve. Si falla el movimiento, se revierte también el cambio de estado. Confirmar o cancelar de nuevo es idempotente; un pedido cancelado no se reactiva y se rechaza volver de confirmado a pendiente.

```
const resultado = await tx.pedido.updateMany({
  where: {
    id,
    estado: estadoAnterior,
  },
  data: {
    estado: nuevoEstado,
  },
});

if (resultado.count === 0) {
  throw new ConflictException('El pedido ya fue modificado');
}
```


**Validación:** Las pruebas unitarias cubren transiciones, autorización, conflictos y falta de stock. Las pruebas de integración usan PostgreSQL real y coordinan dos transacciones para que ambas lean el estado antes de competir por actualizarlo: verifican confirmaciones y cancelaciones simultáneas, además de dos pedidos que compiten por stock insuficiente y el rollback del pedido fallido.

**Archivos:** `src/pedidos/pedidos.service.ts`, `src/pedidos/pedidos.service.spec.ts`, `test/inventario.integration.e2e-spec.ts`.

---

### ERR-006 — Falso éxito al eliminar productos

- **Estado:** Corregido y validado con PostgreSQL aislado.
- **Prioridad:** Alta
- **Ubicación:** `src/productos/productos.service.ts`

**Descripcion:** Un `catch` general devolvía éxito incluso cuando el producto no existía o la base de datos rechazaba la eliminación.

**Evidencia:** 
```
async remove(id: number) {
  try {
    await this.findOne(id);
    return await this.prisma.producto.delete({ where: { id } });
  } catch {
    🔴 return { success: true };
  }
}
```
**Solución:** Se devuelve el producto eliminado; se propaga el error de producto inexistente y se traduce la violación de clave foránea Prisma `P2003` a conflicto HTTP 409. Si el producto desaparece entre la búsqueda y la eliminación, `P2025` se traduce a HTTP 404. Otros errores se propagan.

```
async remove(id: number) {
  await this.findOne(id);
  try {
    return await this.prisma.producto.delete({ where: { id } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2003') {
        throw new ConflictException(
          'El producto está relacionado con pedidos',
        );
      }
      if (error.code === 'P2025') {
        throw new NotFoundException('Producto no encontrado');
      }
    }
    throw error;
  }
}
```
**Validación:** Las pruebas unitarias cubren eliminación exitosa, inexistencia, `P2003`, `P2025` y errores inesperados. Una prueba de integración verifica el rechazo real al eliminar un producto con pedidos.

**Archivos:** `src/productos/productos.service.ts`, `src/productos/productos.service.spec.ts`, `test/inventario.integration.e2e-spec.ts`.

---

### ERR-007 — Exposición del hash de contraseña en el perfil

- **Estado:** Corregido y validado mediante HTTP con Prisma simulado.
- **Prioridad:** Alta
- **Ubicación:** `src/users/users.service.ts` / `src/users/users.controller.ts`

**Causa:** `GET /users/me` devolvía el resultado completo de `findById()`, incluido el hash de la contraseña.

```
findByEmail(email: string) {
  return this.prisma.user.findUnique({ where: { email } });
}

async findById(id: number) {
  🔴 return this.prisma.user.findUnique({ where: { id } });
}
```

**Solución:** La consulta selecciona únicamente `id`, `name`, `email`, `role` y `createdAt`. La búsqueda por email usada para autenticación conserva el acceso al hash.

```
async findById(id: number) {
  return this.prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      createdAt: true,
    },
  });
}
```
**Validación:** Una prueba HTTP verifica los campos del perfil y la ausencia de `password`; otra comprueba que el inicio de sesión válido sigue funcionando.

**Archivos:** `src/users/users.service.ts`, `test/auditoria-seguridad.e2e-spec.ts`.

---

### ERR-008 — Asignación masiva en productos

- **Estado:** Corregido y validado mediante pruebas unitarias y HTTP con Prisma simulado.
- **Prioridad:** Alta
- **Ubicación:** `src/productos/productos.controller.ts` / `src/productos/productos.service.ts`

**Descripcion:** Se pasaba el DTO completo a Prisma sin rechazar propiedades ajenas a él, lo que permitía intentar operaciones anidadas sobre pedidos mediante los endpoints administrativos de productos.

```
create(createProductoDto: CreateProductoDto) {
  🔴 return this.prisma.producto.create({ data: createProductoDto });
}
```

**Solución:** Los endpoints de productos rechazan campos no declarados con HTTP 400. Además, el servicio construye explícitamente los datos de creación y actualización a partir de los campos permitidos, como protección para llamadas directas al servicio.

```
Servicio:
create(createProductoDto: CreateProductoDto) {
  const { nombre, descripcion, precio, stock } = createProductoDto;

  return this.prisma.producto.create({
    data: { nombre, descripcion, precio, stock },
  });
}

Actualizacion:
async update(id: number, updateProductoDto: UpdateProductoDto) {
  await this.findOne(id);

  const { nombre, descripcion, precio, stock } = updateProductoDto;

  return this.prisma.producto.update({
    where: { id },
    data: { nombre, descripcion, precio, stock },
  });
}
```

**Validación:** Las pruebas HTTP rechazan propiedades `pedidos` en creación y actualización y aceptan datos válidos. Las pruebas unitarias verifican que el servicio no envía campos adicionales a Prisma.

**Archivos:** `src/productos/productos.controller.ts`, `src/productos/productos.service.ts`, `src/productos/productos.service.spec.ts`, `test/auditoria-seguridad.e2e-spec.ts`.

---

### ERR-009 — Enumeración de usuarios mediante login

- **Estado:** Corregido en login y validado mediante pruebas unitarias y HTTP con Prisma simulado.
- **Prioridad:** Media
- **Ubicación:** `src/auth/auth.service.ts`

**Descripcion:** Los mensajes de error distinguían entre un correo inexistente y una contraseña incorrecta.

```
async login(loginDto: LoginDto) {
  const user = await this.userService.findByEmail(loginDto.email);

  if (!user) {
    🔴 throw new UnauthorizedException('Usuario no encontrado');
  }

  const isMatch = await bcrypt.compare(loginDto.password, user.password);

  if (!isMatch) {
    throw new UnauthorizedException('Credenciales Invalidas');
  }

  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name },
    'secreto123',
    { expiresIn: '8h' },
  );

  return { token };
}
```

**Solución:** Ambos casos devuelven el mismo error HTTP 401. Cuando no existe el usuario, se compara un hash bcrypt ficticio de coste 10 para evitar omitir completamente el trabajo de comparación; esto no garantiza tiempos idénticos.

```
async login(loginDto: LoginDto) {
  const user = await this.userService.findByEmail(loginDto.email);

  const isMatch = await bcrypt.compare(
    loginDto.password,
    user?.password ?? DUMMY_PASSWORD_HASH,
  );

  if (!user || !isMatch) {
     throw new UnauthorizedException('Credenciales Invalidas');
  }

  const secret = this.configService.get<string>('JWT_SECRET');

  if (!secret) {
    throw new InternalServerErrorException(
      'La configuración de autenticación no está disponible',
    );
  }

  const token = jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      name: user.name,
    },
    secret,
    { expiresIn: '8h' },
  );

  return { token };
}
```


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

