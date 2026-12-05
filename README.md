# El Ukulele Dorado — Prototipo Nivel 1 + Plantilla de Sprite Sheets

## Cómo abrir el juego
Para desarrollo local, instala las dependencias con `npm --prefix client ci` y arranca el cliente con `npm --prefix client run dev`. Abre la dirección que imprime Vite.

Para probar las salas públicas, instala también las dependencias con `npm --prefix server ci` y ejecuta `npm --prefix server start` en otra terminal. Entra desde dos pestañas a **Multiplayer → Online** con el mismo servidor de señalización. Crea una sala de Smash u Horda desde una pestaña y entra desde el listado de la otra. El anfitrión inicia la partida cuando los dos están en la sala. La beta admite dos jugadores por partida.

## Controles
- **Mover (2.5D):** Flechas `← → ↑ ↓` o `WASD`
- **Esquive rápido / Correr:** Doble toque `→→` o `←←` (soltar = esquive / mantener = correr) o `Shift`
- **Saltar:** Doble toque `↑↑` o `Espacio`
- **Salto hacia atrás:** Doble toque hacia la dirección opuesta a tu mirada (y soltar)
- **Agacharse:** Doble toque `↓↓` (manteniendo el segundo toque)

## Plantilla estándar de Sprite Sheets (Personajes elegibles)
El primer personaje elegible es **Samy** (`assets/samy/samy_sheet.png`). Todos los personajes del juego utilizan la misma plantilla estándar PNG con fondo transparente:

- **Resolución total:** `1536 × 1152 px`
- **Cuadrícula:** **8 columnas × 6 filas** (48 cuadros totales)
- **Tamaño de cada celda:** `192 × 192 px` (línea de pies en `y = 180`, centrados horizontalmente para permitir *smear frames* sin recortes ni saltos)
- **Orden de filas:**
  - **Fila 0:** Parado natural / Idle (8 frames)
  - **Fila 1:** Caminar hacia adelante (8 frames + *smear frames*)
  - **Fila 2:** Correr / Esquive (8 frames + *smear frames*)
  - **Fila 3:** Saltar (8 frames + *smear frames*)
  - **Fila 4:** Salto hacia atrás / adelante (8 frames + *smear frames*)
  - **Fila 5:** Agacharse (8 frames)

### Sprite Sheet de Golpes (Botón `A` / Tecla `I`)
Cada personaje tiene un segundo sprite sheet de combate en su carpeta (`assets/samy/samy_attacks_sheet.png`):
- **Resolución total:** `1024 × 1280 px` (PNG transparente)
- **Cuadrícula:** **4 columnas × 5 filas** (`256 × 256 px` por celda, línea de pies en `y = 236`, *Startup → Smear Frame → Impacto → Recuperación*)
- **Orden de filas:**
  - **Fila 0 (`I` / `A`):** Golpe simple rápido
  - **Fila 1 (`I` / `A` + Adelante):** Golpe largo con guitarra
  - **Fila 2 (`I` / `A` + Atrás):** Tacleada con la espalda / guitarra
  - **Fila 3 (`I` / `A` + Abajo):** Golpe bajo con onda de choque en el suelo
  - **Fila 4 (`I` / `A` + Arriba):** Salto + golpe vertical de arriba hacia abajo con guitarra

### Sprite Sheet de Colisiones y Daño (`assets/samy/samy_hurt_sheet.png`)
- **Resolución total:** `1024 × 1024 px` (4×4, `256 × 256 px` por celda, pies en `y = 236`)
- **Orden de filas:**
  - **Fila 0:** Daño en zona superior (cabeza/torso)
  - **Fila 1:** Daño en zona inferior (piernas/golpe bajo)
  - **Fila 2:** Atropellada / lanzada volando con *smear* hasta caer acostada boca arriba
  - **Fila 3:** Levantándose del suelo

### Segundo personaje elegible: Henry (`assets/Henry/`)
Henry (especialidad: **Trompeta & Cocina**) usa exactamente la misma plantilla estándar (`henry_sheet.png`, `henry_attacks_sheet.png`, `henry_hurt_sheet.png`) y se puede elegir desde el menú principal con clic o con `← / →`:
- **Fila 0 (`I` / `A`):** Puño simple rápido
- **Fila 1 (`I` / `A` + Adelante):** Toca la trompeta y genera una pequeña **ráfaga de aire** de mayor alcance y empuje
- **Fila 2 (`I` / `A` + Atrás):** **¡Firmes ya! (Defensa militar)** — no golpea; bloquea ataques enemigos sin recibir daño
- **Fila 3 (`I` / `A` + Abajo):** Patada baja rápida
- **Fila 4 (`I` / `A` + Arriba):** Salta y **arroja la trompeta en diagonal hacia abajo** como proyectil
- **Al ser atropellado o lanzado:** Suelta su trompeta al caer (animación + objeto físico rebotando en el suelo)

### Tercer personaje elegible: Cherry (`assets/gatito/`)
Cherry (especialidad: **Agilidad Felina**) mide aproximadamente la mitad de estatura (`82 px` dentro de la misma plantilla estándar `gatito_sheet.png`, `gatito_attacks_sheet.png`, `gatito_hurt_sheet.png`):
- **Fila 0 (`I` / `A`):** Zarpazo natural rápido al tren inferior
- **Fila 1 (`I` / `A` + Adelante):** Se lanza hacia adelante dando un zarpazo
- **Fila 2 (`I` / `A` + Atrás):** Huida veloz (esquive con mayor distancia que `<<`)
- **Fila 3 (`I` / `A` + Abajo):** Salta y baja en picada diagonal hacia adelante
- **Fila 4 (`I` / `A` + Arriba):** Tacleada aérea muy alta hacia arriba

## Plantilla estándar de Enemigos NPC (Chakal)
Los enemigos siguen la misma escala y alineación que Samy en su carpeta (`assets/chakal/`):
- **Movimiento (`assets/chakal/chakal_sheet.png`):** `1536 × 1152 px` (8×6, `192 × 192 px` por celda, pies en `y = 180`).
- **Combate y daño (`assets/chakal/chakal_attacks_sheet.png`):** `1024 × 1024 px` (4×4, `256 × 256 px` por celda, pies en `y = 236`):
  - **Fila 0:** Puñetazo callejero con *smear*
  - **Fila 1:** Patada fuerte con *smear*
  - **Fila 2:** Recibiendo golpe (*hitstun*)
  - **Fila 3:** Derribado / KO en el suelo

## Plantilla estándar de Sprite Sheets (Vehículos)
Los vehículos reutilizables (como el auto estacionado destructible y el tráfico en carretera) utilizan una plantilla PNG transparente en `assets/vehicles/`:

- **Archivo base:** `assets/vehicles/auto_sheet.png`
- **Resolución total:** `1536 × 448 px`
- **Cuadrícula:** **4 columnas × 2 filas** (8 cuadros totales)
- **Tamaño de cada celda:** `384 × 224 px` (línea de llantas en `y = 212`, centrados por chasis para evitar saltos por humo o luces)
- **Orden de filas:**
  - **Fila 0 (Estados de daño progresivo):** Col 0 Intacto → Col 1 Daño leve → Col 2 Daño fuerte (cofre doblado + humo) → Col 3 Súper roto (motor expuesto humeando + chispas, listo para explotar)
  - **Fila 1 (Avance hacia adelante / Carretera):** 4 frames en bucle con giro de llantas, rebote de suspensión, faros encendidos y humo del escape
