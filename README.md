# PocketBuddy

PocketBuddy és un joc web de mascota virtual. Cada jugador es registra amb un nom i una contrasenya, té cura de la seva mascota (menjar, higiene, energia i felicitat) i guarda la partida per continuar-la més endavant. Està fet amb HTML, CSS i JavaScript, amb un petit servidor Node.js que desa les partides en un fitxer CSV.

## Requisits

- **Node.js 18 o superior**
  - Linux (Ubuntu/Debian): `sudo apt install nodejs`
  - Windows i macOS: descarregar la versió LTS de [nodejs.org](https://nodejs.org) i instal·lar-la.
  - Per comprovar-ho: `node -v`
- **Un navegador web actual** (Chrome, Edge, Firefox…).

No cal executar `npm install`: el servidor només fa servir mòduls que ja venen amb Node.js.

## Execució

Des de la carpeta principal del projecte (PocketBuddy)

```sh
node server.js
```

Després obre **http://localhost:3000** al navegador. Per aturar el servidor, prem **Ctrl + C**.

- El joc s’ha d’obrir sempre amb `node server.js`
- Amb Live Server o `python3 -m http.server` no es pot registrar, iniciar sessió ni guardar la partida por el POST

## Pantalles

- Cuina:Comprar aliments amb monedes i donar-los a la mascota per reduir-li la gana. |
- Bany: Banyar la mascota, puja l’higiene i baixa una mica l’energia. |
- Jocs: Jugar amb la mascota (puja la felicitat, baixa l’energia i dona monedes) o guanyar monedes. |
- Dormitori: Posar la mascota a dormir per recuperar energia. |

Totes les pantalles tenen el botó **«Guardar partida»**. La partida només es desa quan es prem aquest botó.

## Com funciona el CSV

Les dades de tots els jugadors es desen a **`DATA/Informacion.csv`**, amb una fila per jugador:

```csv
id,nom,nom_normalitzat,hash_contrasenya,mascota,gana,higiene,felicitat,energia,monedes,inventari,actualitzat
a1b2c3…,Mateo,mateo,9f3e…:4c8a…,Toby,70,80,80,60,15,poma:2|pera:0|pa:3,1796990508143
```

- **Guardar:** en prémer «Guardar partida», el navegador envia la partida en **JSON** al servidor, que la **converteix a CSV** i l’escriu a `Informacion.csv`.
- **Carregar:** en iniciar sessió, el servidor llegeix la fila del jugador, la converteix a JSON i el joc mostra la partida tal com estava.
- La contrasenya es desa xifrada, mai en text pla.

El catàleg d’aliments és a **`DATA/catalogo.csv`** (columnes `id, nom, preu, gana`). Cada vegada que s’arrenca el servidor es **converteix a `DATA/catalogo.json`**, que és el que fa servir el joc. Per canviar els aliments, cal editar el CSV i reiniciar el servidor.