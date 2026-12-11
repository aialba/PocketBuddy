// Servidor de PocketBuddy.
// Serveix la web i desa les dades de cada jugador a DATA/Informacion.csv (una fila per jugador).
// Flux de dades: quan el jugador prem «Guardar partida», el navegador envia la partida en JSON
// -> el servidor la converteix a CSV i l'escriu al disc.
// També converteix el catàleg d'aliments de DATA/catalogo.csv a DATA/catalogo.json, que és el que fa servir el joc.
// Execució: node server.js  ->  http://localhost:3000

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT) || 3000;
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "DATA");
const USERS_FILE = path.join(DATA_DIR, "Informacion.csv");
const OLD_USERS_FILE = path.join(DATA_DIR, "usuaris.csv");
const CATALOG_CSV = path.join(DATA_DIR, "catalogo.csv");
const CATALOG_JSON = path.join(DATA_DIR, "catalogo.json");
const MAX_BODY_BYTES = 100 * 1024;

const USER_COLUMNS = ["id", "nom", "nom_normalitzat", "hash_contrasenya", "mascota", "gana", "higiene", "felicitat", "energia", "monedes", "inventari", "actualitzat"];
const CATALOG_COLUMNS = ["id", "nom", "preu", "gana"];
const STAT_COLUMNS = { hunger: "gana", hygiene: "higiene", happiness: "felicitat", energy: "energia" };
const DEFAULT_CATALOG_CSV = "id,nom,preu,gana\npoma,Poma,5,20\npera,Pera,7,25\npa,Pa,10,35\n";
const ID_PATTERN = /^[a-z0-9_-]{1,30}$/;

const MIME_TYPES = {
	".html": "text/html; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".png": "image/png"
};

class HttpError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

// ---------- CSV ----------

function detectDelimiter(text) {
	const firstLine = text.split(/\r?\n/, 1)[0] || "";
	return firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
}

function parseCsv(text) {
	const source = String(text).replace(/^\uFEFF/, "");
	const delimiter = detectDelimiter(source);
	const rows = [];
	let row = [];
	let field = "";
	let inQuotes = false;
	for (let i = 0; i < source.length; i++) {
		const char = source[i];
		if (inQuotes) {
			if (char === '"' && source[i + 1] === '"') {
				field += '"';
				i++;
			} else if (char === '"') {
				inQuotes = false;
			} else {
				field += char;
			}
		} else if (char === '"') {
			inQuotes = true;
		} else if (char === delimiter) {
			row.push(field);
			field = "";
		} else if (char === "\n") {
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else if (char !== "\r") {
			field += char;
		}
	}
	if (inQuotes) throw new HttpError(400, "El CSV té unes cometes sense tancar.");
	if (field !== "" || row.length > 0) {
		row.push(field);
		rows.push(row);
	}
	return rows.filter(cells => !(cells.length === 1 && cells[0].trim() === ""));
}

function csvToObjects(text, requiredColumns, fileLabel) {
	const rows = parseCsv(text);
	if (rows.length === 0) throw new HttpError(400, `El fitxer ${fileLabel} està buit.`);
	const header = rows[0].map(name => name.trim().toLowerCase());
	const missing = requiredColumns.filter(column => !header.includes(column));
	if (missing.length > 0) {
		throw new HttpError(400, `Al fitxer ${fileLabel} li falten les columnes: ${missing.join(", ")}.`);
	}
	return rows.slice(1).map((cells, index) => {
		if (cells.length !== header.length) {
			throw new HttpError(400, `La línia ${index + 2} del fitxer ${fileLabel} té ${cells.length} camps i n'hauria de tenir ${header.length}.`);
		}
		return Object.fromEntries(header.map((column, position) => [column, cells[position]]));
	});
}

function escapeCsv(value) {
	const text = String(value ?? "");
	return /[",;\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function objectsToCsv(columns, objects) {
	const lines = [columns.join(",")];
	for (const object of objects) lines.push(columns.map(column => escapeCsv(object[column])).join(","));
	return `${lines.join("\n")}\n`;
}

function toNumber(value) {
	const text = String(value ?? "").trim();
	return text === "" ? NaN : Number(text);
}

// ---------- Fitxers ----------

function writeFileSafe(filePath, content) {
	const tempPath = `${filePath}.tmp`;
	try {
		fs.writeFileSync(tempPath, content, "utf8");
		fs.renameSync(tempPath, filePath);
	} catch (error) {
		try { fs.rmSync(tempPath, { force: true }); } catch { /* no hi ha res a esborrar */ }
		console.error(error);
		throw new HttpError(500, `No s'ha pogut escriure ${path.basename(filePath)}. Comprova que no estigui obert en un altre programa (per exemple, Excel).`);
	}
}

function readTextFile(filePath) {
	try {
		return fs.readFileSync(filePath, "utf8");
	} catch (error) {
		console.error(error);
		throw new HttpError(500, `No s'ha pogut llegir ${path.basename(filePath)}.`);
	}
}

// ---------- Jugadors (Informacion.csv) ----------

function readUsers() {
	if (!fs.existsSync(USERS_FILE)) return [];
	return csvToObjects(readTextFile(USERS_FILE), USER_COLUMNS, "Informacion.csv");
}

function writeUsers(users) {
	writeFileSafe(USERS_FILE, objectsToCsv(USER_COLUMNS, users));
}

function findUserIndex(users, id) {
	const index = users.findIndex(user => user.id === id);
	if (index === -1) throw new HttpError(404, "No s'ha trobat el jugador.");
	return index;
}

function publicAccount(user) {
	return { id: user.id, name: user.nom, petName: user.mascota };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
	const hash = crypto.scryptSync(password, salt, 32).toString("hex");
	return `${salt}:${hash}`;
}

function checkPassword(password, stored) {
	const [salt, hash] = String(stored || "").split(":");
	if (!salt || !hash) return false;
	const expected = Buffer.from(hash, "hex");
	const candidate = crypto.scryptSync(password, salt, 32);
	return expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate);
}

function inventoryToText(inventory) {
	return Object.entries(inventory).map(([id, quantity]) => `${id}:${quantity}`).join("|");
}

function textToInventory(text) {
	const inventory = {};
	const source = String(text ?? "").trim();
	if (!source) return inventory;
	for (const part of source.split("|")) {
		const [id, quantity] = part.split(":");
		inventory[String(id).trim()] = toNumber(quantity);
	}
	return inventory;
}

// Comprova la partida (JSON) abans de convertir-la a CSV.
function validateGame(game) {
	if (!game || typeof game !== "object" || !game.pet || typeof game.pet !== "object") {
		throw new HttpError(400, "La partida no té el format correcte.");
	}
	const petName = typeof game.pet.name === "string" ? game.pet.name.trim() : "";
	if (petName.length < 1 || petName.length > 20 || /[\r\n]/.test(petName)) {
		throw new HttpError(400, "El nom de la mascota ha de tenir entre 1 i 20 caràcters.");
	}
	const pet = { name: petName };
	for (const key of Object.keys(STAT_COLUMNS)) {
		const value = Number(game.pet[key]);
		if (!Number.isFinite(value)) throw new HttpError(400, `L'estadística «${STAT_COLUMNS[key]}» no és un número.`);
		pet[key] = Math.max(0, Math.min(100, Math.round(value)));
	}
	const coins = Number(game.coins);
	if (!Number.isInteger(coins) || coins < 0) throw new HttpError(400, "Les monedes han de ser un número enter positiu.");
	if (!game.inventory || typeof game.inventory !== "object" || Array.isArray(game.inventory)) {
		throw new HttpError(400, "L'inventari no té el format correcte.");
	}
	const inventory = {};
	for (const [id, quantity] of Object.entries(game.inventory)) {
		if (!ID_PATTERN.test(id)) throw new HttpError(400, `L'aliment «${id}» de l'inventari no és vàlid.`);
		if (!Number.isInteger(quantity) || quantity < 0) throw new HttpError(400, `La quantitat de «${id}» no és vàlida.`);
		inventory[id] = quantity;
	}
	const updatedAt = Number(game.updatedAt);
	if (!Number.isFinite(updatedAt) || updatedAt <= 0) throw new HttpError(400, "La data de la partida no és vàlida.");
	return { pet, coins, inventory, updatedAt };
}

// Conversió JSON -> fila CSV
function gameToRow(game) {
	return {
		mascota: game.pet.name,
		gana: game.pet.hunger,
		higiene: game.pet.hygiene,
		felicitat: game.pet.happiness,
		energia: game.pet.energy,
		monedes: game.coins,
		inventari: inventoryToText(game.inventory),
		actualitzat: game.updatedAt
	};
}

// Conversió fila CSV -> JSON
function rowToGame(row) {
	return validateGame({
		pet: {
			name: row.mascota,
			hunger: toNumber(row.gana),
			hygiene: toNumber(row.higiene),
			happiness: toNumber(row.felicitat),
			energy: toNumber(row.energia)
		},
		coins: toNumber(row.monedes),
		inventory: textToInventory(row.inventari),
		updatedAt: toNumber(row.actualitzat)
	});
}

function gameForClient(user) {
	return { playerName: user.nom, ...rowToGame(user) };
}

// ---------- Catàleg (CSV -> JSON) ----------

function catalogFromCsv(text) {
	const rows = csvToObjects(text, CATALOG_COLUMNS, "del catàleg");
	if (rows.length === 0) throw new HttpError(400, "El catàleg no té cap aliment.");
	const seen = new Set();
	return rows.map((row, index) => {
		const line = index + 2;
		const id = String(row.id).trim().toLowerCase();
		const name = String(row.nom).trim();
		const price = toNumber(row.preu);
		const hunger = toNumber(row.gana);
		if (!ID_PATTERN.test(id)) throw new HttpError(400, `Línia ${line}: l'id «${row.id}» no és vàlid (només minúscules, números, - i _).`);
		if (seen.has(id)) throw new HttpError(400, `Línia ${line}: l'id «${id}» està repetit.`);
		if (!name || name.length > 30) throw new HttpError(400, `Línia ${line}: el nom ha de tenir entre 1 i 30 caràcters.`);
		if (!Number.isInteger(price) || price < 0) throw new HttpError(400, `Línia ${line}: el preu ha de ser un número enter positiu.`);
		if (!Number.isInteger(hunger) || hunger < 1 || hunger > 100) throw new HttpError(400, `Línia ${line}: la gana ha de ser un enter entre 1 i 100.`);
		seen.add(id);
		return { id, name, price, hunger };
	});
}

function saveCatalog(csvText) {
	const catalog = catalogFromCsv(csvText);
	const rows = catalog.map(food => ({ id: food.id, nom: food.name, preu: food.price, gana: food.hunger }));
	writeFileSafe(CATALOG_CSV, objectsToCsv(CATALOG_COLUMNS, rows));
	writeFileSafe(CATALOG_JSON, `${JSON.stringify(catalog, null, 2)}\n`);
	return catalog;
}

function readCatalog() {
	try {
		const catalog = JSON.parse(fs.readFileSync(CATALOG_JSON, "utf8"));
		if (Array.isArray(catalog) && catalog.length > 0) return catalog;
	} catch {
		// Si el JSON no existeix o està malmès, es torna a generar a partir del CSV.
	}
	return saveCatalog(fs.existsSync(CATALOG_CSV) ? readTextFile(CATALOG_CSV) : DEFAULT_CATALOG_CSV);
}

// ---------- Preparació de la carpeta DATA ----------

function prepareData() {
	fs.mkdirSync(DATA_DIR, { recursive: true });
	if (!fs.existsSync(CATALOG_CSV)) {
		writeFileSafe(CATALOG_CSV, DEFAULT_CATALOG_CSV);
		console.log("S'ha creat DATA/catalogo.csv amb el catàleg per defecte.");
	}
	try {
		const catalog = saveCatalog(readTextFile(CATALOG_CSV));
		console.log(`Catàleg convertit de CSV a JSON (${catalog.length} aliments): DATA/catalogo.json`);
	} catch (error) {
		console.error(`DATA/catalogo.csv té errors: ${error.message}`);
		console.error("Es fa servir el catàleg per defecte.");
		saveCatalog(DEFAULT_CATALOG_CSV);
	}
	if (!fs.existsSync(USERS_FILE) && fs.existsSync(OLD_USERS_FILE)) {
		fs.renameSync(OLD_USERS_FILE, USERS_FILE);
		console.log("S'ha canviat el nom de DATA/usuaris.csv a DATA/Informacion.csv.");
	}
	if (!fs.existsSync(USERS_FILE)) {
		writeUsers([]);
		console.log("S'ha creat DATA/Informacion.csv.");
	}
	const users = readUsers();
	console.log(`Jugadors desats a DATA/Informacion.csv: ${users.length}`);
}

// ---------- Peticions ----------

function sendJson(res, status, data) {
	if (res.headersSent) return;
	res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
	res.end(JSON.stringify(data));
}

function readBody(req) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		let tooBig = false;
		req.on("data", chunk => {
			size += chunk.length;
			if (size > MAX_BODY_BYTES) tooBig = true;
			else chunks.push(chunk);
		});
		req.on("end", () => {
			if (tooBig) reject(new HttpError(413, "Les dades enviades són massa grans."));
			else resolve(Buffer.concat(chunks).toString("utf8"));
		});
		req.on("error", reject);
	});
}

async function readJsonBody(req) {
	const text = await readBody(req);
	try {
		return JSON.parse(text);
	} catch {
		throw new HttpError(400, "Les dades enviades no són un JSON vàlid.");
	}
}

function cleanName(value, label) {
	const text = String(value ?? "").trim();
	if (text.length < 2 || text.length > 20 || /[\r\n]/.test(text)) {
		throw new HttpError(400, `${label} ha de tenir entre 2 i 20 caràcters.`);
	}
	return text;
}

async function handleApi(req, res, pathname) {
	if (req.method === "GET" && pathname === "/api/usuaris/total") {
		return sendJson(res, 200, { total: readUsers().length });
	}

	if (req.method === "POST" && pathname === "/api/registre") {
		const body = await readJsonBody(req);
		const name = cleanName(body.nom, "El nom del jugador");
		const petName = cleanName(body.mascota, "El nom de la mascota");
		const password = String(body.contrasenya ?? "");
		if (password.length < 6 || password.length > 100) throw new HttpError(400, "La contrasenya ha de tenir com a mínim 6 caràcters.");
		const users = readUsers();
		const normalizedName = name.toLocaleLowerCase("ca");
		if (users.some(user => user.nom_normalitzat === normalizedName)) {
			throw new HttpError(409, "Aquest nom ja està registrat. Inicia sessió o tria'n un altre.");
		}
		const game = {
			pet: { name: petName, hunger: 70, hygiene: 80, happiness: 80, energy: 60 },
			coins: 20,
			inventory: { poma: 3, pera: 0, pa: 0 },
			updatedAt: Date.now()
		};
		const user = {
			id: crypto.randomUUID(),
			nom: name,
			nom_normalitzat: normalizedName,
			hash_contrasenya: hashPassword(password),
			...gameToRow(validateGame(game))
		};
		users.push(user);
		writeUsers(users);
		return sendJson(res, 201, { account: publicAccount(user), game: gameForClient(user) });
	}

	if (req.method === "POST" && pathname === "/api/login") {
		const body = await readJsonBody(req);
		const normalizedName = String(body.nom ?? "").trim().toLocaleLowerCase("ca");
		const password = String(body.contrasenya ?? "");
		const user = readUsers().find(item => item.nom_normalitzat === normalizedName);
		if (!user || !checkPassword(password, user.hash_contrasenya)) {
			throw new HttpError(401, "El nom o la contrasenya no són correctes.");
		}
		return sendJson(res, 200, { account: publicAccount(user), game: gameForClient(user) });
	}

	if (req.method === "GET" && pathname === "/api/cataleg") {
		return sendJson(res, 200, { catalog: readCatalog() });
	}

	const gameMatch = pathname.match(/^\/api\/partida\/([0-9a-f-]{36})$/);
	if (gameMatch) {
		const id = gameMatch[1];

		if (req.method === "GET") {
			const users = readUsers();
			const user = users[findUserIndex(users, id)];
			return sendJson(res, 200, { account: publicAccount(user), game: gameForClient(user) });
		}

		if (req.method === "PUT") {
			const game = validateGame(await readJsonBody(req));
			const users = readUsers();
			const index = findUserIndex(users, id);
			users[index] = { ...users[index], ...gameToRow(game) };
			writeUsers(users);
			return sendJson(res, 200, { game: gameForClient(users[index]) });
		}
	}

	throw new HttpError(404, "Aquesta ruta de l'API no existeix.");
}

function serveStatic(req, res, pathname) {
	let relativeUrl;
	try {
		relativeUrl = decodeURIComponent(pathname);
	} catch {
		res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
		return res.end("Ruta no vàlida.");
	}
	if (relativeUrl === "/") relativeUrl = "/index.html";
	const filePath = path.normalize(path.join(ROOT, relativeUrl));
	const relativePath = path.relative(ROOT, filePath);
	const parts = relativePath.split(path.sep);
	const forbidden = relativePath.startsWith("..") || path.isAbsolute(relativePath) || parts[0] === "DATA" || parts.some(part => part.startsWith(".")) || relativePath === "server.js";
	const notFound = () => {
		res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
		res.end("No s'ha trobat el fitxer.");
	};
	if (forbidden) return notFound();
	fs.stat(filePath, (error, stats) => {
		if (error || !stats.isFile()) return notFound();
		res.writeHead(200, {
			"Content-Type": MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream",
			"Content-Length": stats.size
		});
		if (req.method === "HEAD") return res.end();
		fs.createReadStream(filePath).on("error", () => res.destroy()).pipe(res);
	});
}

const server = http.createServer(async (req, res) => {
	try {
		const { pathname } = new URL(req.url, "http://localhost");
		if (pathname.startsWith("/api/")) {
			await handleApi(req, res, pathname);
			return;
		}
		if (req.method !== "GET" && req.method !== "HEAD") {
			res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
			res.end("Mètode no permès.");
			return;
		}
		serveStatic(req, res, pathname);
	} catch (error) {
		if (error instanceof HttpError) {
			sendJson(res, error.status, { error: error.message });
		} else {
			console.error(error);
			sendJson(res, 500, { error: "Error intern del servidor." });
		}
	}
});

server.on("error", error => {
	if (error.code === "EADDRINUSE") {
		console.error(`El port ${PORT} ja està en ús. Tanca l'altre programa o arrenca amb un altre port.`);
	} else {
		console.error(error);
	}
	process.exit(1);
});

try {
	prepareData();
} catch (error) {
	console.error(`No s'ha pogut preparar la carpeta DATA: ${error.message}`);
	process.exit(1);
}

server.listen(PORT, () => {
	console.log(`PocketBuddy funciona a http://localhost:${PORT}`);
});
