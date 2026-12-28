# Cómo instalar Lunchtally en una empresa

Lo hace una sola vez alguien de Recursos Humanos, desde una computadora. Usa la cuenta de Google de
la empresa: ahí se quedan los datos, y de ahí salen los correos.

## 1. Crea la hoja

1. Abre [sheets.new](https://sheets.new) y ponle nombre a la hoja.
2. En **Archivo > Configuración**, elige la zona horaria de la empresa. De ella dependen los
   consumos "de hoy" y las quincenas.
3. Abre **Extensiones > Apps Script**.
4. Borra lo que aparece en `Code.gs` y pega el contenido de [`sheet/Code.gs`](../sheet/Code.gs).
5. Con **+ > HTML**, crea dos archivos, `Cards` y `QR`. Pega en ellos el contenido de
   [`Cards.html`](../sheet/Cards.html) y [`QR.html`](../sheet/QR.html).
6. Guarda y recarga la hoja. Aparece el menú **Lunchtally**.
7. Elige **Lunchtally > 1. Preparar esta hoja**. Google te pedirá permiso y avisará que no ha verificado
   la aplicación. Es normal, porque el código es tuyo: entra a **Configuración avanzada** y
   continúa. Después, vuelve a elegir la opción del menú.

## 2. Conecta la página

1. En Apps Script, elige **Implementar > Nueva implementación > Aplicación web**.
2. En **Ejecutar como**, elige **Yo**. En **Quién tiene acceso**, elige **Cualquier persona**. Los
   proveedores no necesitan cuenta de Google; solo entra quien tiene una tarjeta válida.
3. Copia la URL, que termina en `/exec`, y pégala en la pestaña **Ajustes**.
4. En **Ajustes**, llena también el nombre de la empresa y el importe máximo por consumo. La página de
   Lunchtally ya viene puesta.

## 3. Agrega a las personas

1. En **Empleados**, escribe número, nombre y correo. Marca **Autorizó descuento** cuando tengas su
   autorización firmada.
2. En **Proveedores**, escribe el nombre de cada uno.
3. Elige **Lunchtally > 2. Crear los códigos que faltan**. Si los gafetes de la empresa ya tienen un
   código QR, pega en **Código** lo que dice ese QR y no necesitas gafetes nuevos.
4. Imprime los gafetes y las tarjetas de proveedores desde el menú.
5. Elige **Lunchtally > Activar el resumen diario por correo**.

Cada proveedor escanea su tarjeta con la cámara del teléfono, y listo.

## En cada quincena

Elige **Lunchtally > Nómina: quincena actual** o **quincena anterior**. Se crea una pestaña con lo que hay
que descontar a cada empleado y lo que hay que pagar a cada proveedor.

## Si algo cambia

- **Alguien se va, o un proveedor deja de venir:** marca **Baja**.
- **Se pierde un gafete o una tarjeta:** borra su código, crea los que faltan e imprime de nuevo.
- **Hay que corregir un consumo de otro día:** cambia su **Estado** a `Cancelado` en la pestaña
  **Consumos**.
- **Cambias el código en Apps Script:** en **Implementar > Administrar implementaciones**, edita la
  implementación y elige **Nueva versión**. Así se conserva la misma URL.
