# CRM-WS en Dokploy

La rama `dokploy` parte de `cuentas-Ailink/crm-whatsapp-sin-meta` en `f689f37`. Conserva el historial original. El remoto `upstream` apunta al proyecto de origen y `origin` se reserva para la copia privada. No subas archivos de entorno, datos ni sesiones.

## Despliegue desde GitHub

1. Selecciona el repositorio privado, rama `dokploy`, tipo Docker Compose y ruta `./compose.yaml`. La imagen de WAHA incluida corresponde a Linux AMD64.
2. Define `CRM_DOMINIO` con el nombre del host sin protocolo, `WAHA_API_KEY` con 32 bytes aleatorios en hexadecimal minúsculo y `CRM_ALTA_INICIAL` con ocho caracteres hexadecimales en mayúsculas. Usa valores distintos. La clave de la API de Dokploy nunca debe llegar a los contenedores.
3. Asigna el dominio HTTPS al servicio `crm` en el puerto 3000. WAHA solo usa la red privada de Compose. Ejecuta una sola réplica del CRM por volumen de PGlite.
4. Abre `/entrar` y crea la contraseña con el código inicial. El código se usa al inicializar el volumen de ajustes y deja de ser válido al crear la contraseña. Retira la variable inicial después del alta.
5. Configura el negocio y la clave del asistente. Para usar QR, acepta el aviso de WAHA, añade los números de prueba y vincula un teléfono dedicado. La integración es extraoficial y WhatsApp puede bloquear el número.

## Turnos pendientes

El CRM guarda los turnos en PGlite, en el volumen persistente `datos`. Al arrancar recupera los mensajes ya aceptados por su webhook y atiende un chat a la vez. Para WAHA, los turnos recuperados esperan la conexión de la cuenta original. Si se corta el proceso justo al iniciar un envío, la respuesta no se reenvía automáticamente porque WhatsApp pudo haberla recibido. El mensaje original queda en el historial.

## Diagnóstico de recepción

La comprobación de salud del contenedor del CRM registra si el puente WAHA está conectado y si el flujo WebSocket está abierto. Sus contadores indican cuántos eventos se recibieron, cuántos quedaron sin número o fuera de la lista y cuántos aceptó el CRM. El diagnóstico del contenedor solo muestra estados y totales. Los contadores vuelven a cero al reiniciar el puente.

## Chats y tienda

En Chats se atienden las conversaciones de WhatsApp y se abren las fotos o se reproducen los audios recibidos. Los adjuntos y las fotos de artículos se guardan en el volumen de datos del CRM. WAHA descarga las fotos del catálogo mediante enlaces firmados que caducan en cinco minutos. Los archivos recibidos de clientes solo se sirven en el panel autenticado.

En Ajustes → Multimedia de WhatsApp se configuran y activan por separado el análisis de imágenes y la transcripción de audio con OpenRouter. Se puede usar la clave general o guardar una propia para cada función.

En Artículos se registran las compras como entradas de stock y las ventas al precio cobrado. Los totales se expresan en pesos dominicanos. La ganancia bruta es el ingreso menos el costo asignado a lo vendido. Cuando hay artículos visibles, el asistente los consulta y recomienda los disponibles. La conversación no registra pagos ni modifica el stock.

## Actualizaciones y recuperación

Antes de publicar cambios, ejecuta `pnpm install --frozen-lockfile`, `pnpm exec vitest run lib/acceso.test.ts lib/modo-prueba lib/sesion.test.ts` y `pnpm build`. Revisa el diff, sube el commit y comprueba que Dokploy despliega la misma revisión. Para revertir código usa `git revert` y despliega la nueva revisión.

Conserva los volúmenes `datos` (PGlite), `ajustes` (claves, instrucciones y configuración del puente), `sesiones` (WAHA) y `copias` (copias internas de la base). Antes de migrar, detén ambos servicios y respalda los cuatro volúmenes y las variables de entorno en un lugar protegido. Las copias internas no cubren todos los volúmenes.
