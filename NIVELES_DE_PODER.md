# Niveles de Poder — Documento Interno de Balance

> **Uso interno de desarrollo.** Este archivo no se muestra a los jugadores; sirve como referencia rápida para mantener el balance cada vez que agreguemos un nuevo personaje, enemigo o mecánica en `index.html`.

---

## 1. Resumen General de Personajes Jugables

| Personaje | Arquetipo / Rol | Especialidad | HP | Velocidad Caminar / Correr | Daño Promedio (5 slots) | Punto Fuerte | Debilidad / Contrapeso |
| :--- | :--- | :--- | :---: | :---: | :---: | :--- | :--- |
| **Samy** | Bruiser / Cuerpo a cuerpo pesado | Ukulele & Guitarra | `100` | `1.95` / `3.55` | **21.6** | Alto daño directo con guitarra en todas las direcciones; destruye autos rápido | Sin bloqueo dedicado; tiene que exponerse más de cerca |
| **Henry** | Zoner / Control y Defensa | Trompeta & Cocina | `100` | `1.95` / `3.55` | **12.2** *(15.2 sin contar defensa)* | Ráfaga de aire con gran alcance y empuje (`kbX 5.4`), bloqueo militar `0 dmg`, proyectil aéreo diagonal | Menor daño bruto por golpe; su ráfaga no desarma autos; suelta la trompeta al ser lanzado |
| **Gatito** | Rushdown / Movilidad extrema (pequeño) | Agilidad Felina | **`85`** | **`2.24` / `4.08`** *(+15%)* | **11.6** *(14.5 sin contar huida)* | Mitad de estatura (los puñetazos altos `upper` pasan por encima en el suelo), velocidad +15%, huida veloz con invulnerabilidad, salto altísimo (`vz 5.6`) | Menos HP (`85`), daño bajo por golpe, sus ataques en el suelo solo pegan al hitbox inferior (`lower`) |

---

## 2. Tabla Detallada de Ataques (Botón `A` / Tecla `I`)

### Samy (`assets/samy/`)
| Slot | Entrada | Nombre | Daño | Alcance (`reachX`) | Empuje (`kbX` / `kbZ`) | Duración / Cooldown (frames) | Zona | Efecto Especial |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **0** | `A` | Golpe simple | `14` | `24` | `2.2` / `0.0` | `14` / `16` | Superior | Rápido, seguro para iniciar combo |
| **1** | `A + →` | Golpe largo (Guitarrazo) | **`24`** | `36` | `3.6` / `0.6` | `18` / `20` | Ambas | Golpe fuerte cuerpo a cuerpo; daña autos |
| **2** | `A + ←` | Tacleada de espalda | `20` | `28` | `3.8` / `0.8` | `17` / `19` | Ambas | Retrocede golpeando hacia atrás (`vx -3.4`) |
| **3** | `A + ↓` | Golpe bajo (Onda de choque) | `24` | `44` | `2.4` / `2.6` | `18` / `20` | Inferior | Onda alrededor de Samy; levanta enemigos |
| **4** | `A + ↑` | Golpe vertical aéreo | **`26`** | `32` | `2.8` / `2.2` | `22` / `24` | Ambas | Salta (`vz 3.7`) y pega vertical con guitarra |

### Henry (`assets/Henry/`)
| Slot | Entrada | Nombre | Daño | Alcance (`reachX`) | Empuje (`kbX` / `kbZ`) | Duración / Cooldown (frames) | Zona | Efecto Especial |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **0** | `A` | Puño simple | `14` | `24` | `2.3` / `0.0` | `14` / `16` | Superior | Rápido, equivalente al jab de Samy |
| **1** | `A + →` | Ráfaga de trompeta | **`9`** | **`48`** *(offset 52)* | **`5.4`** / `0.9` | `20` / `22` | Ambas | Mayor alcance y empuje fuerte para alejar; solo sacude autos (no los rompe) |
| **2** | `A + ←` | ¡Firmes ya! (Defensa militar) | `0` | — | — | `24` / `22` | Defensa | **Bloquea golpes enemigos** (`0 HP` de daño + `¡BLOQUEO!`) |
| **3** | `A + ↓` | Patada baja | `18` | `28` | `2.8` / `1.5` | `16` / `18` | Inferior | Más rápida que el golpe bajo de Samy, pero menos área y daño |
| **4** | `A + ↑` | Lanzamiento aéreo de trompeta | `20` | Proyectil diagonal | `3.4` / `1.8` | `22` / `24` | Proyectil | Salta (`vz 4.0`) y arroja la trompeta en diagonal hacia abajo; golpea enemigos y autos |

### Gatito (`assets/gatito/`)
| Slot | Entrada | Nombre | Daño | Alcance (`reachX`) | Empuje (`kbX` / `kbZ`) | Duración / Cooldown (frames) | Zona | Efecto Especial |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **0** | `A` | Zarpazo natural | **`10`** | `22` | `1.8` / `0.0` | `12` / `14` | **Inferior** | Muy rápido; al medir la mitad, solo alcanza el tren inferior |
| **1** | `A + →` | Zarpazo en embestida | `14` | `30` | `3.0` / `0.5` | `16` / `18` | **Inferior** | Se lanza hacia adelante (`vx 5.2`) con estelas |
| **2** | `A + ←` | Huida veloz | `0` | — | — | `18` / `20` | Esquive | Retroceso larguísimo (`vx -6.8`, mayor que `<<`) + `18` frames invulnerable |
| **3** | `A + ↓` | Salto + Picada diagonal | `18` | `28` | `3.4` / `1.4` | `24` / `24` | Ambas | Salta (`vz 4.1`) y en el frame 2 cae en picada diagonal hacia adelante (`vx 5.4, vz -3.8`) |
| **4** | `A + ↑` | Tacleada aérea alta | `16` | `24` | `2.0` / `3.2` | `22` / `24` | Ambas | Salto altísimo (`vz 5.6`) hacia arriba; alcanza hitboxes altos y techos de autos |

---

## 3. Referencia de Enemigos y Peligros del Nivel

| Entidad | HP | Ataques / Peligros | Daño al Jugador | Zona | Notas de Balance |
| :--- | :---: | :--- | :---: | :---: | :--- |
| **Chakal** (NPC) | `100` | Puñetazo / Patada | `10` (puño) / `14` (patada) | Superior / Inferior | Cooldown `48–72` frames; se esquiva agachándose (`↓↓`) o saltando (`↑↑`) |
| **Auto en movimiento** | 4 etapas (`0→3`) | Atropello (`launchPlayerByCar`) | `22` | Cuerpo completo | Lanza volando y derriba; Henry suelta su trompeta al caer |

---

## 4. Reglas de Oro para Futuros Personajes (Checklist de Balance)

Cuando agreguemos un nuevo personaje, revisar estas reglas antes de cerrar sus números:
1. **Regla de Alcance vs. Daño:** Si un ataque tiene `reachX >= 42` o es proyectil/ráfaga, su daño debe quedarse entre **`8` y `20`** (nunca igual o mayor a los golpes pesados cuerpo a cuerpo de `24–26`).
2. **Regla de Utilidad vs. Daño:** Si el personaje gana una herramienta defensiva, curativa o de movilidad extra (como el bloqueo de Henry), su daño promedio en los demás golpes debe ser menor que el de un personaje puramente ofensivo (Samy).
3. **Techo de Golpe Único:** Ningún ataque normal (sin barra especial) debería pasar de **`26` de daño** (~4 golpes para tumbar a un Chakal de `100 HP`).
4. **Plantilla para copiar al agregar un personaje nuevo:**

```markdown
### [Nombre] (`assets/[Carpeta]/`)
| Slot | Entrada | Nombre | Daño | Alcance (`reachX`) | Empuje (`kbX` / `kbZ`) | Duración / Cooldown | Zona | Efecto Especial |
| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :--- |
| **0** | `A` | | | | | | | |
| **1** | `A + →` | | | | | | | |
| **2** | `A + ←` | | | | | | | |
| **3** | `A + ↓` | | | | | | | |
| **4** | `A + ↑` | | | | | | | |
```
