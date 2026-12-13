# Stock Bar — Control de stock de bebidas por sector

App para el celular (se instala desde el navegador, no pasa por las tiendas). Sirve para contar el stock
en cada punto de almacenamiento del bar. Varias personas pueden contar al mismo tiempo y la app suma el **stock total**.

## Qué hace

- **Sectores**: Barra principal, Barra VIP, Depósito, Cámara / heladeras. Se pueden agregar, renombrar, ordenar y borrar.
- **Productos** con categoría y presentación. Cada producto indica en qué sectores se guarda.
- **Conteos**: el encargado abre un conteo. Cada persona entra a un sector y carga las cantidades.
  - Acepta decimales: `1,5` es una botella y media y `0,8` es el 80 % de una botella.
  - Botones **−** y **+** para sumar de a una botella. Si dos personas tocan **+** a la vez, se suman las dos.
  - Lo que carga una persona aparece al instante en los demás celulares.
  - **Funciona sin señal** (por ejemplo en el depósito). Lo cargado se sincroniza al volver la conexión. El punto verde arriba
    se pone naranja cuando no hay conexión.
- **Stock total**: tabla con el total por producto y el detalle por sector. Se puede filtrar por categoría
  y exportar a CSV para abrirlo en Excel.
- **Registro de cambios** (trazabilidad): cada carga queda registrada con usuario, fecha y hora, valor anterior y valor nuevo.
  **No se puede modificar ni borrar**, tampoco el encargado. Se puede exportar a CSV.
- **Cerrar conteo**: al cerrarlo nadie puede modificar las cantidades. El encargado puede reabrirlo y la reapertura queda registrada.
- **Movimientos**: registro de traspasos entre sectores, por ejemplo del Depósito a la Barra VIP a mitad de la noche.
  Cualquier usuario habilitado elige desde dónde, hacia dónde y las cantidades de uno o varios productos. Queda registrado
  con su nombre y la hora, y funciona sin señal. Es solo un registro: no modifica los conteos. Los movimientos no se borran,
  pero el encargado puede **anular** uno cargado por error, indicando el motivo. Se puede exportar a CSV.
- **Usuarios con contraseña** y 3 roles:
  | Rol | Puede |
  |---|---|
  | Pendiente | Nada. Espera que lo aprueben |
  | Personal | Cargar cantidades y ver totales y registro |
  | Encargado | Todo lo anterior, más sectores, productos, usuarios, y abrir y cerrar conteos |

  Los permisos los controla el **servidor**, con las reglas de `firestore.rules`, no solo la pantalla.

---

## Puesta en marcha (una sola vez, ~20 minutos)

### 1. Crear el proyecto de Firebase (gratis)
1. Entrá a <https://console.firebase.google.com> con tu cuenta de Google y tocá **Crear un proyecto**.
   Ponele un nombre (por ejemplo `stock-bar`). Google Analytics no hace falta.
2. El plan gratuito **Spark** alcanza de sobra para un bar.

### 2. Activar el login con email y contraseña
**Compilación → Authentication → Comenzar → Correo electrónico/contraseña → Habilitar → Guardar.**

### 3. Crear la base de datos
1. **Compilación → Firestore Database → Crear base de datos**.
2. Ubicación: `southamerica-east1 (São Paulo)`, la más cercana a Argentina. **No se puede cambiar después.**
3. Elegí **modo de producción**.
4. Andá a la pestaña **Reglas**, borrá todo, pegá el contenido de [`firestore.rules`](firestore.rules) y tocá **Publicar**.

### 4. Conectar la app con tu proyecto
1. En **⚙ Configuración del proyecto → General → Tus apps**, tocá el ícono **`</>`** (Web).
   Registrala con cualquier nombre y **no** marques Hosting.
2. Copiá los valores que aparecen en `firebaseConfig` (apiKey, authDomain, etc.) y pegalos en
   [`firebase-config.js`](firebase-config.js). Ahí también podés cambiar `NOMBRE_BAR`.
   > Estos datos no son secretos: la seguridad la dan las reglas del paso 3.

### 5. Publicar la app (GitHub Pages)
1. En GitHub: repo `djpipo` → **Settings → Pages** → Source: *Deploy from a branch* → Branch `main`, carpeta `/ (root)`.
2. La app queda en: **`https://pipponich.github.io/djpipo/stock/`**
3. De vuelta en Firebase: **Authentication → Configuración → Dominios autorizados → Agregar dominio** → `pipponich.github.io`.

### 6. Crear el primer encargado
1. Abrí la app y tocá **Crear usuario nuevo**. Vas a quedar como *pendiente*.
2. En Firebase: **Firestore Database → Datos → `users` →** tu usuario → campo `role` → cambiá `pendiente` por `encargado` → Actualizar.
3. La app se actualiza sola. Desde ahora aprobás a los demás desde **Admin → Usuarios**.

### 7. Cargar sectores y productos
- **Admin → Sectores →** botón *Crear: Barra principal, Barra VIP, Depósito, Cámara / heladeras*.
- **Admin → Productos →** pegá la lista, uno por renglón: `Nombre ; Categoría ; Presentación`. Marcá en qué sectores se guarda.
  Si tenés la lista en Excel con 3 columnas, copiar y pegar también funciona.

### 8. Instalar en cada celular
- **Android (Chrome)**: abrir el link → menú ⋮ → **Instalar app** o **Agregar a pantalla principal**.
- **iPhone (Safari)**: abrir el link → botón Compartir → **Agregar a inicio**.

---

## Cómo se usa un conteo
1. El encargado toca **＋ Nuevo conteo**.
2. Se reparten los sectores: cada persona abre el conteo y entra a **su** sector.
3. Se carga la cantidad de cada producto. **Enter** pasa al siguiente, o se usan los botones − y +.
4. En la pantalla del conteo se ve el avance de cada sector y quién está cargando.
5. **Σ Stock total** muestra la suma en vivo.
6. Al terminar, el encargado revisa y toca **Cerrar conteo**. Exportá el CSV si querés guardarlo aparte.

## Envío automático a la planilla de Google
Al cerrar un conteo, la app agrega en la **Hoja 1** de la planilla del dueño una columna nueva, con el nombre del conteo
como título y el total de cada bebida en su fila. Se configura una sola vez desde **Admin → Planilla**, siguiendo los
3 pasos que muestra la app: copiar el script, publicarlo como aplicación web y pegar la URL.
- Si un conteo se reabre y se vuelve a cerrar, se reescribe su misma columna y no se duplica.
- Las bebidas nuevas que no estén en la planilla se agregan al final como "Nuevo (app)".
- La relación entre los nombres de la app y los de la planilla está en `planilla.gs` (lista `ALIAS`).
- ⚠️ Esta función necesita las reglas actualizadas: volvé a pegar `firestore.rules` en Firebase → Firestore → Reglas → Publicar.

## Archivos
| Archivo | Qué es |
|---|---|
| `index.html`, `styles.css`, `app.js` | La app |
| `firebase-config.js` | **Lo único que tenés que editar** |
| `firestore.rules` | Reglas de seguridad (se pegan en la consola de Firebase) |
| `planilla.gs` | Script para la planilla de Google (la app lo copia con la clave ya puesta) |
| `manifest.webmanifest`, `sw.js`, `icon*` | Para instalarla como app y abrirla sin señal |

## Costos
El plan gratuito de Firestore permite 50.000 lecturas y 20.000 escrituras **por día**.
Un conteo completo de un bar usa unos pocos cientos de escrituras, así que es gratis.
