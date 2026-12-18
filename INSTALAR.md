# Instalar el CRM de WhatsApp (sin Meta)

Esta guía deja el CRM funcionando en tu Mac, con tu WhatsApp conectado por QR gracias a WAHA. Son cuatro bloques: lo que necesitas, descargarlo, Docker Desktop y la puesta en marcha dentro del CRM. No hace falta editar ningún archivo: la clave de Claude se pega en el propio CRM.

Si te atascas, abre Claude Code en la carpeta del CRM y pídele ayuda: `CLAUDE.md` le explica el proyecto.

## 1. Lo que necesitas

1. **Un Mac.** Está probado en Mac.
2. **Node.js 22.13 o superior.** Si no lo tienes, bájalo de [nodejs.org/es/download](https://nodejs.org/es/download) (el instalador para Mac: siguiente, siguiente).
3. **pnpm.** Opcional: si no lo tienes, el instalador usa una copia temporal y no tienes que hacer nada.
4. **Docker Desktop**, para WAHA. Lo instalas en el bloque 3.
5. **Una clave de Claude (API de Anthropic) con saldo.** La sacas en [platform.claude.com](https://platform.claude.com/settings/keys) → **API Keys** y añades saldo en **Billing**. Se paga por uso.
6. **Un móvil con WhatsApp y un número dedicado o de pruebas.** Nunca tu número personal: WhatsApp puede bloquear el número que conectes (lo explicamos en el [README](README.md#riesgos-sin-rodeos)).
7. **La app de Claude con Claude Code**, para instalarlo con «empezamos». Sin ella también se puede (bloque 2).

## 2. Descárgalo e instálalo

1. Abre la app de Claude y entra en **Code**.
2. Pide: «Clona https://github.com/cuentas-Ailink/crm-whatsapp-sin-meta en Documentos».
3. Abre esa carpeta en Claude Code.
4. Escribe **«empezamos»** (o «instálalo»).
5. Claude comprueba Node.js y Docker Desktop, ejecuta `bash instalar.sh` y te abre el CRM en el navegador.

Sin Claude Code:

1. En GitHub, **Code → Download ZIP** y descomprímelo en Documentos.
2. Abre la app **Terminal**.
3. Entra en la carpeta: `cd ~/Documents/crm-whatsapp-sin-meta` (o el nombre que tenga).
4. Ejecuta `bash instalar.sh`.

Lo que conviene saber:

- **Lo que verás:** «✓ Node.js listo», «✓ Aplicación preparada» y «Abriendo tu CRM en el navegador… Deja esta ventana abierta; para pararlo, Ctrl+C».
- **Si falta Node.js,** el instalador se para y te da el enlace. Instálalo y vuelve a ejecutarlo.
- **Los días siguientes:** abre Docker Desktop y haz doble clic en **«Abrir CRM»**, dentro de la carpeta. Si ya estaba abierto, solo abre el navegador.
- **Para pararlo:** `Ctrl+C` en su ventana.
- **Para actualizar:** escribe «actualiza el CRM» en Claude Code. Nunca toca tus claves (`.env`, `.env.local`), tus datos (`datos/`), tu asistente (`agente.md`), tus archivos de `negocios/` ni los registros (`logs/`).

## 3. Docker Desktop

WAHA, el programa que conecta tu WhatsApp, vive dentro de Docker. Solo tienes que instalarlo y dejarlo abierto: el CRM hace el resto.

1. Entra en [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/).
2. Descarga el de Mac: «Apple Silicon» si tu Mac tiene chip M1 o posterior, «Intel» si no (lo ves en  → Acerca de este Mac).
3. Ábrelo y arrástralo a Aplicaciones.
4. Abre **Docker Desktop** desde Aplicaciones y acepta sus condiciones. No hace falta crear una cuenta.
5. Espera a que diga que está en marcha («Engine running»).
6. Opcional: en Settings → General, marca «Start Docker Desktop when you sign in to your computer» para que se abra solo.

Docker Desktop es gratis para uso personal y para empresas pequeñas; sus condiciones están en [docker.com/pricing](https://www.docker.com/pricing/).

## 4. La puesta en marcha, paso a paso

Al abrirse, el CRM te guía. Cada paso dice si ya está hecho, y cada error dice en el propio CRM qué hacer.

1. **Elige cómo conectar WhatsApp:** «Conectar WhatsApp con un QR (WAHA)».
2. **Lee el aviso** (no es la vía oficial y WhatsApp puede bloquear el número), marca «Entiendo que no es la vía oficial y usaré un número dedicado, nunca el personal» y pulsa «Activar y seguir».
3. **¿Qué negocio es?** Elige el tipo (Reformas, Inmobiliaria, Clínica u Otro), escribe el nombre de tu negocio tal como lo verán tus clientes y, si quieres, sube tu logo (PNG, JPG o WebP).
4. **Conecta tu asistente.** Pega tu «Clave de Claude». El CRM la comprueba al momento. Se guarda en cuanto la pegas y no se vuelve a enseñar entera.
5. **Conecta tu WhatsApp con un QR.** Son cinco pasos dentro del CRM, y cada uno se marca solo:
   1. Docker Desktop: abierto en este ordenador (bloque 3). Si está cerrado, ábrelo; el CRM lo detecta solo.
   2. Pulsa «Arrancar WAHA». La primera vez descarga unos 760 MB (ocupa unos 3 GB en el disco) y tarda unos minutos; el CRM te dice qué está haciendo.
   3. Escribe los números permitidos mientras pruebas: al menos uno y como mucho cincuenta. Tu asistente solo contesta a esos números.
   4. En el móvil que vas a conectar: WhatsApp → Ajustes (o el menú ⋮ en Android) → Dispositivos vinculados → Vincular un dispositivo. Escanea el QR del CRM.
   5. Conectado: el CRM enseña el número vinculado. Pulsa «Seguir».
6. **Tu primer WhatsApp.** Desde otro móvil que esté en la lista, escribe «Hola» al número que acabas de conectar y mira cómo contesta tu asistente.

¿Te atascas? «Lo dejo para luego» y sigues otro día. Después, todo está en **Ajustes → Conexiones**.

## La vía oficial de Meta (opcional)

Cuando el negocio crezca, o si no quieres ningún riesgo de bloqueo por usar un programa no oficial, pasa a la API oficial de Meta: en la bienvenida de la puesta en marcha, «Vía oficial de Meta (opcional)», o más tarde en Ajustes → Conexiones → «Pasar a la vía oficial». Se desvincula el móvil conectado con WAHA y el CRM te pide tres valores:

- «Token permanente de Meta»: el del usuario del sistema (paso 2 de abajo).
- «Clave secreta de la app»: la de tu app de Meta (paso 3 de abajo).
- «Token de ngrok»: crea una cuenta gratis en ngrok.com y copia tu authtoken en [dashboard.ngrok.com](https://dashboard.ngrok.com/get-started/your-authtoken) → **Your Authtoken**. Si ya usabas ngrok en este ordenador, puedes dejarlo vacío. No hace falta en el modo servidor ni si tienes tu propio túnel.

Cada uno se guarda en cuanto lo pegas (sale «Guardada · termina en …» y no se vuelve a enseñar). Meta enseña el token permanente una sola vez. Pulsa «Conectar»: el CRM elige tu cuenta de WhatsApp y tu número, suscribe tu app, apunta Meta a tu CRM y comprueba la firma. Si Meta no devuelve la cuenta, te pide el «Identificador de la cuenta de WhatsApp» y te dice dónde está.

Lo que tienes que hacer en Meta:

1. **La app.** En [developers.facebook.com](https://developers.facebook.com/apps/) → Mis apps → Crear app, elige el caso de uso «Connect with customers through WhatsApp» y tu portfolio empresarial de Meta (créalo si no tienes).
2. **El usuario del sistema y su token permanente.** En business.facebook.com → Configuración → Usuarios del sistema, crea uno, asígnale tu app y tu cuenta de WhatsApp y genera un token que no caduque con los permisos `whatsapp_business_messaging` y `whatsapp_business_management`. No uses el token de la pantalla de inicio de la app: caduca en 24 h.
3. **La clave secreta.** En tu app: Configuración de la app → Básica → Clave secreta de la app. Con ella el CRM comprueba que cada mensaje viene de Meta.
4. **La lista de prueba.** En tu app: WhatsApp → Configuración de la API, añade tu móvil a los destinatarios del número de prueba (hasta 5). El número de prueba solo escribe a los móviles de esa lista.
5. **Publica la app:** en Meta for Developers, «Configuración de la app» → «Básica», pega la URL de tu política de privacidad, «Guardar cambios» y «Publicar». Meta no entrega los mensajes a una app en modo desarrollo, aunque todas las comprobaciones del CRM estén en verde.
6. **Para clientes de verdad:** añade el número de tu negocio y un método de pago. Sin método de pago, Meta no entrega los mensajes que se cobran.

No tienes que crear ningún mensaje aprobado (plantilla) para empezar: tu cliente escribe primero con el botón de WhatsApp de tu web y tu asistente le contesta. Los mensajes aprobados son un extra para escribir tú primero. Si los quieres, los envía el CRM a Meta: Ajustes → Conexiones → «Enviar a Meta para aprobar». Meta tarda hasta 24 h en revisarlos.

De momento son pasos de texto: las capturas de las pantallas de Meta llegarán más adelante.

## Si algo no va

Ningún paso pide editar `.env`. Lo primero es **Ajustes → Conexiones**: cada línea dice qué falla y, si se puede arreglar solo, tiene un botón «Arreglar».

| Lo que pasa | Qué hacer |
|---|---|
| El CRM dice que no encuentra Docker | Instala Docker Desktop (bloque 3) y ábrelo: el CRM lo detecta solo |
| El CRM dice que Docker está parado | Abre Docker Desktop, espera a «Engine running» y vuelve a intentarlo |
| La descarga de WAHA tarda mucho | La primera vez son unos 760 MB. Deja el CRM abierto y espera |
| El QR no sale o la conexión falla | Comprueba que el ordenador tiene internet y pulsa otra vez «Arrancar WAHA». Si sigue, «Desvincular» en Ajustes → Conexiones y vuelve a escanear |
| Escribes «Hola» y tu asistente no contesta | ¿Escribes desde un número de la lista? Quien no está en la lista no recibe respuesta. ¿Está tu clave de Claude en verde? |
| WhatsApp ha bloqueado el número | No se puede arreglar desde el CRM. Conecta otro número dedicado o pasa a la vía oficial de Meta |
| «Ya hay un CRM abierto con estos datos en este ordenador.» | Ya tienes otra ventana con el CRM abierto. Ciérrala (`Ctrl+C`) antes de abrir otro |
| «El puerto 8000 ya está en uso…» | Otro programa usa ese puerto. Ciérralo o cambia `PUERTO` en `.env` |
| «Tu CRM está abierto» al actualizar | Cierra el CRM (`Ctrl+C` en su ventana) y vuelve a actualizar |
| Vía oficial: todo en verde en Conexiones, pero tu «Hola» no llega al CRM | ¿Has publicado la app en Meta? Una app en modo desarrollo no recibe los mensajes |
| Vía oficial: acabas de conectar y Conexiones aún dice que tu app de Meta no escucha esta cuenta | Pulsa «Volver a comprobar», arriba en Conexiones: esa comprobación se guarda unos minutos |
| El asistente no contesta o algo falla sin explicación | Mira `logs/servidor.log` (y `logs/instalacion.log` si falló la instalación) y pégaselo a Claude Code |
| Quieres la lista completa desde la terminal | Con el CRM abierto, `bash comprobar.sh` (opcional): una línea OK, AVISO o ERROR por cada cosa, sin enseñar ninguna clave |
