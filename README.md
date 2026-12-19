# RGB Dashboard

[![CI](https://github.com/SrCidm/rgb-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/SrCidm/rgb-dashboard/actions/workflows/ci.yml)

![RGB Dashboard](docs/screenshots/dashboard.png)

Controla las luces RGB de **cualquier PC** desde un panel web local, moderno y animado: ventiladores, tiras LED, RAM, GPU, placa madre… Funciona sobre **[OpenRGB](https://openrgb.org)**, así que soporta cientos de dispositivos de ASUS, MSI, Gigabyte, ASRock, Corsair, NZXT, Lian Li, Kingston y más.

> 🇬🇧 *English summary at the end.*

## ✨ Qué hace

- **Asistente de bienvenida** paso a paso: conecta (o instala) OpenRGB, te muestra lo que encontró, eliges qué controlar, le pones nombre y LEDs a cada cosa y eliges un efecto para empezar.
- **Detecta tu hardware** automáticamente (todo lo que OpenRGB reconozca) y te deja elegir qué controlar, con nombres tuyos ("Ventilador frontal", "Tira del escritorio"…).
- **Mide cuántos LEDs** tiene cada ventilador o tira ARGB con un asistente de preguntas sí/no (≈7 preguntas). *Ningún programa puede detectarlo solo: la señal ARGB va en una sola dirección.*
- **Identificar conectores**: enciende cada conector de un color distinto para saber qué hay en cada uno.
- **20+ efectos**: estático, secuencias, respiración, ola, arcoíris, cometa, latido, fuego, estrellas, Navidad, Venezuela, Vinotinto, por salida…
- **Efectos inteligentes**: temperatura (GPU/CPU), **música** (reacciona a lo que suena), **pantalla** (toma el color de tu monitor), **Pomodoro**.
- **Efecto propio por salida**, combinaciones guardadas (arrastrables), **horarios** (apagar a las 23:00…) y **alerta de calor** de la GPU.
- Vista previa en vivo de tus salidas (anillos, tiras, bloques; clic para editarlas), reordenables arrastrando, y un fondo que se tiñe con los colores de tus LEDs.

| Asistente de bienvenida | Dispositivos y salidas | Efecto Venezuela |
|---|---|---|
| ![Asistente](docs/screenshots/wizard.png) | ![Dispositivos](docs/screenshots/devices.png) | ![Venezuela](docs/screenshots/venezuela.png) |

## 🚀 Instalación (Windows)

Descarga la última versión desde **[Releases](https://github.com/SrCidm/rgb-dashboard/releases)**:

- **`RGB-Dashboard-x.y.z-setup.exe`** — instalador. No pide permisos de administrador, crea accesos directos y (opcional) aplica tus luces al iniciar Windows. Incluye su propio Node.js.
- **`RGB-Dashboard-x.y.z-win-x64-portable.zip`** — versión portable: descomprime y abre **Abrir RGB Dashboard.vbs**.

> ⚠️ El instalador aún no está firmado digitalmente, así que **Windows SmartScreen** puede mostrar "Windows protegió su PC". Toca **Más información → Ejecutar de todas formas**. Si prefieres, revisa el código o usa la versión desde el código fuente.

Necesitas **[OpenRGB](https://openrgb.org)** (gratis). Si no lo tienes, el asistente de bienvenida puede instalarlo por ti.

Tu configuración se guarda en `%APPDATA%\RGB Dashboard` y se conserva si desinstalas.

## 🧑‍💻 Desde el código fuente

Requisitos: **[Node.js 18+](https://nodejs.org)** y **OpenRGB** (`winget install OpenRGB.OpenRGB`). Linux funciona para lo básico; Música y Pantalla son solo Windows.

```powershell
git clone https://github.com/SrCidm/rgb-dashboard.git
cd rgb-dashboard
npm install
npm start
```

Abre **http://localhost:7777**. La primera vez se abre el **asistente de bienvenida**; si no tienes OpenRGB, en Windows puede instalarlo por ti con `winget` (Windows pedirá permiso de administrador). Puedes volver a ejecutarlo desde **Dispositivos → Asistente de configuración**.

**Accesos directos (Windows):**

```powershell
powershell -ExecutionPolicy Bypass -File tools\create-shortcuts.ps1 -Startup
```

Crea un ícono en el escritorio y en el menú Inicio; con `-Startup` las luces se aplican solas al iniciar Windows.

## ⚠️ Antes de conectar cosas

- Ventiladores/tiras **ARGB (5V, 3 pines)** van en conectores **ARGB / ADD_GEN2 / JRAINBOW**. **Nunca** en uno **RGB 12V de 4 pines**: se queman.
- Si tus ventiladores van a un **hub del gabinete con botón**, muchos hubs **olvidan la sincronización al apagar la PC**. Solución: conectarlos directo a los conectores ARGB de la placa (con la PC apagada y desenchufada).
- Si un ventilador **parpadea con colores que no le envías**, suele ser un conector flojo, un pin doblado o un alargador malo.

## 🧪 Desarrollo (sin hardware)

```powershell
npm run dev          # simulador de OpenRGB + dashboard en http://localhost:7788 (datos en ./data)
npm test             # pruebas del motor y de punta a punta contra el simulador
npm run screenshots  # regenera las capturas de docs/ con el simulador y Chrome sin ventana
npm run build        # paquete portable de Windows con Node incluido (dist/)
```

**Publicar una versión:** sube un tag (`git tag v0.2.0 && git push --tags`). GitHub Actions corre las pruebas, arma el ZIP portable y el instalador (Inno Setup, `installer/rgb-dashboard.iss`) y los adjunta a la Release.

El simulador (`sim/openrgb-sim.js`) imita el protocolo SDK de OpenRGB con una placa de 3 conectores ARGB, 2 RAM y una GPU.

Opciones del servidor: `--port 7777`, `--openrgb-host`, `--openrgb-port 6742`, `--data <carpeta>`, `--read-only` (detecta pero no envía nada).

Tu configuración se guarda en `%APPDATA%\RGB Dashboard` (Windows) o `~/.config/rgb-dashboard` (Linux).

## 🏗️ Estructura

```
src/server.js            servidor HTTP + bucle de render
src/engine.js            efectos (sin nada específico de hardware)
src/devices.js           descubrimiento de dispositivos y envío vía OpenRGB
src/openrgb.js           cliente del protocolo SDK de OpenRGB (sin dependencias)
src/openrgb-launcher.js  busca e inicia OpenRGB
src/config.js            configuración por usuario
src/helpers/*.ps1        audio y color de pantalla (Windows)
public/                  interfaz (HTML + vista previa + animaciones GSAP)
sim/                     simulador de OpenRGB para desarrollo y pruebas
tools/                   lanzadores y accesos directos de Windows
```

## 🙏 Créditos

Ver [THIRD_PARTY.md](THIRD_PARTY.md). RGB Dashboard **no incluye** OpenRGB: se comunica con él por red mediante su SDK.

## 📄 Licencia

[MIT](LICENSE)

---

## 🇬🇧 English

**RGB Dashboard** is a local web dashboard to control the RGB lighting of any PC (fans, strips, RAM, GPU, motherboard) on top of [OpenRGB](https://openrgb.org). It auto-detects devices, lets you name and map each zone, measures how many LEDs an ARGB fan/strip has with a quick yes/no wizard (ARGB is one-way, so no software can read it), and offers 20+ effects including temperature-, music- and screen-reactive modes, per-output effects, presets, schedules and a GPU heat alert.

Requirements: Node.js 18+, OpenRGB with its SDK server. Run `npm install && npm start` and open http://localhost:7777. Develop without hardware with `npm run dev` (OpenRGB simulator) and `npm test`. The UI is currently in Spanish.
