# CRM-WS en Dokploy

La rama `dokploy` parte de `cuentas-Ailink/crm-whatsapp-sin-meta` en `f689f37`. Conserva el historial original. El remoto `upstream` apunta al proyecto de origen y `origin` se reserva para la copia privada. No subas archivos de entorno, datos ni sesiones.

## Despliegue desde GitHub

1. Selecciona el repositorio privado, rama `dokploy`, tipo Docker Compose y ruta `./compose.yaml`. La imagen de WAHA incluida corresponde a Linux AMD64.
2. Define `CRM_DOMINIO` con el nombre del host sin protocolo, `WAHA_API_KEY` con 32 bytes aleatorios en hexadecimal minúsculo y `CRM_ALTA_INICIAL` con ocho caracteres hexadecimales en mayúsculas. Usa valores distintos. La clave de la API de Dokploy nunca debe llegar a los contenedores.
3. Asigna el dominio HTTPS al servicio `crm` en el puerto 3000. WAHA solo usa la red privada de Compose. Ejecuta una sola réplica del CRM por volumen de PGlite.
4. Abre `/entrar` y crea la contraseña con el código inicial. El código se usa al inicializar el volumen de ajustes y deja de ser válido al crear la contraseña. Retira la variable inicial después del alta.
5. Configura el negocio y la clave del asistente. Para usar QR, acepta el aviso de WAHA, añade los números de prueba y vincula un teléfono dedicado. La integración es extraoficial y WhatsApp puede bloquear el número.

## Actualizaciones y recuperación

Antes de publicar cambios, ejecuta `pnpm install --frozen-lockfile`, `pnpm exec vitest run lib/acceso.test.ts lib/modo-prueba lib/sesion.test.ts` y `pnpm build`. Revisa el diff, sube el commit y comprueba que Dokploy despliega la misma revisión. Para revertir código usa `git revert` y despliega la nueva revisión.

Conserva los volúmenes `datos` (PGlite), `ajustes` (claves, instrucciones y configuración del puente), `sesiones` (WAHA) y `copias` (copias internas de la base). Antes de migrar, detén ambos servicios y respalda los cuatro volúmenes y las variables de entorno en un lugar protegido. Las copias internas no cubren todos los volúmenes.
