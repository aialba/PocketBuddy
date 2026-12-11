// Codi compartit de PocketBuddy.
// La partida només es desa quan el jugador prem «Guardar partida»: s'envia en JSON al servidor (server.js),
// que la converteix a CSV i la desa a DATA/Informacion.csv.
// Mentre no es guarda, la partida en curs es manté a sessionStorage perquè no es perdi en canviar d'habitació.

const SESSION_KEY = "pocketbuddy.active-account";
const DRAFT_KEY = "pocketbuddy.partida-sense-guardar";
const SERVER_HINT = "No es pot connectar amb el servidor del joc. Arrenca'l amb «node server.js» i obre http://localhost:3000.";

function showMessage(element, message, isError = false) {
	if (!element) return;
	element.textContent = message;
	element.classList.toggle("missatge--error", isError);
	element.hidden = false;
}

// Fa una petició al servidor i retorna la resposta en JSON.
async function apiJson(url, options = {}) {
	let response;
	try {
		response = await fetch(url, options);
	} catch (error) {
		throw new Error(SERVER_HINT, { cause: error });
	}
	const contentType = response.headers.get("content-type") || "";
	if (!contentType.includes("application/json")) throw new Error(SERVER_HINT);
	let data;
	try {
		data = await response.json();
	} catch (error) {
		throw new Error("El servidor ha enviat una resposta que no es pot llegir.", { cause: error });
	}
	if (!response.ok) {
		const error = new Error(data?.error || `Error del servidor (${response.status}).`);
		error.status = response.status;
		throw error;
	}
	return data;
}

// Converteix un objecte de la web a JSON per enviar-lo al servidor.
function jsonRequest(method, body) {
	return {
		method,
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body)
	};
}

function getSessionId() {
	try {
		return sessionStorage.getItem(SESSION_KEY);
	} catch {
		return null;
	}
}

function setSession(account) {
	clearDraft();
	try {
		sessionStorage.setItem(SESSION_KEY, account.id);
	} catch (error) {
		throw new Error("No s'ha pogut iniciar la sessió en aquest navegador.", { cause: error });
	}
}

function clearSession() {
	clearDraft();
	try {
		sessionStorage.removeItem(SESSION_KEY);
	} catch {
		// Si el navegador no deixa accedir a la sessió, no hi ha res a esborrar.
	}
}

// Còpia temporal de la partida en curs (no és el fitxer de dades: el fitxer és DATA/Informacion.csv).
function readDraft(accountId) {
	try {
		const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
		if (draft && draft.account && draft.account.id === accountId && draft.game) return draft;
	} catch {
		// Si la còpia està malmesa, es carrega la partida guardada al servidor.
	}
	return null;
}

function writeDraft(state) {
	try {
		sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ account: state.account, game: state.game, dirty: state.dirty }));
	} catch {
		// Si no es pot fer la còpia, el joc continua; només es perdrien els canvis en canviar d'habitació.
	}
}

function clearDraft() {
	try {
		sessionStorage.removeItem(DRAFT_KEY);
	} catch {
		// No hi ha res a esborrar.
	}
}

function clamp(value) {
	return Math.max(0, Math.min(100, Math.round(value)));
}

function applyTimeAway(game) {
	const minutesAway = Math.max(0, Math.floor((Date.now() - game.updatedAt) / 60000));
	if (minutesAway === 0) return game;
	game.pet.hunger = clamp(game.pet.hunger - minutesAway);
	game.pet.hygiene = clamp(game.pet.hygiene - Math.floor(minutesAway / 2));
	game.pet.energy = clamp(game.pet.energy - Math.floor(minutesAway / 3));
	game.pet.happiness = clamp(game.pet.happiness - minutesAway * (game.pet.hunger === 0 ? 2 : 1));
	game.updatedAt = Date.now();
	return game;
}

async function handleRegister(form) {
	const message = document.querySelector("#form-message");
	const data = new FormData(form);
	const playerName = String(data.get("nom_jugador") || "").trim();
	const petName = String(data.get("nom_mascota") || "").trim();
	const password = String(data.get("contrasenya") || "");
	if (playerName.length < 2 || petName.length < 2 || password.length < 6) {
		showMessage(message, "Escriu noms de 2 caràcters com a mínim i una contrasenya de 6 caràcters.", true);
		return;
	}
	const submit = form.querySelector('[type="submit"]');
	if (submit) submit.disabled = true;
	try {
		const { account } = await apiJson("/api/registre", jsonRequest("POST", { nom: playerName, mascota: petName, contrasenya: password }));
		setSession(account);
		window.location.href = "./Cocina.html";
	} catch (error) {
		showMessage(message, error.message || "No s'ha pogut crear la partida.", true);
		if (submit) submit.disabled = false;
	}
}

async function handleLogin(form) {
	const message = document.querySelector("#form-message");
	const data = new FormData(form);
	const playerName = String(data.get("nom_jugador") || "").trim();
	const password = String(data.get("contrasenya") || "");
	const submit = form.querySelector('[type="submit"]');
	if (submit) submit.disabled = true;
	try {
		const { account } = await apiJson("/api/login", jsonRequest("POST", { nom: playerName, contrasenya: password }));
		setSession(account);
		window.location.href = "./Cocina.html";
	} catch (error) {
		showMessage(message, error.message || "No s'ha pogut iniciar la sessió.", true);
		if (submit) submit.disabled = false;
	}
}

async function readActiveGame() {
	const accountId = getSessionId();
	if (!accountId) {
		window.location.replace("./Login.html");
		return null;
	}
	let account;
	let game;
	let dirty = false;
	const draft = readDraft(accountId);
	if (draft) {
		({ account, game } = draft);
		dirty = Boolean(draft.dirty);
	} else {
		try {
			({ account, game } = await apiJson(`/api/partida/${encodeURIComponent(accountId)}`));
		} catch (error) {
			if (error.status === 404) {
				clearSession();
				window.location.replace("./Login.html");
				return null;
			}
			throw error;
		}
	}
	const statKeys = ["hunger", "hygiene", "happiness", "energy"];
	if (!account || !game || !game.pet || !Number.isFinite(game.coins) || game.coins < 0 || !Number.isFinite(game.updatedAt) || !game.inventory || typeof game.inventory !== "object" || Array.isArray(game.inventory)) {
		throw new Error("La partida no existeix o està malmesa. Tanca la sessió i crea una partida nova.");
	}
	if (statKeys.some(key => !Number.isFinite(game.pet[key])) || Object.values(game.inventory).some(quantity => !Number.isInteger(quantity) || quantity < 0)) {
		throw new Error("Les estadístiques o l’inventari de la partida tenen dades incorrectes.");
	}
	const updatedAt = game.updatedAt;
	applyTimeAway(game);
	if (game.updatedAt !== updatedAt) dirty = true;
	return { account, game, dirty };
}

async function loadCatalog() {
	const { catalog } = await apiJson("/api/cataleg");
	if (!Array.isArray(catalog) || catalog.length === 0) throw new Error("El catàleg d’aliments està buit o malmès.");
	return catalog;
}

// Envia la partida en JSON al servidor, que la converteix a CSV i la desa a DATA/Informacion.csv.
async function saveGame(game) {
	game.updatedAt = Date.now();
	await apiJson(`/api/partida/${encodeURIComponent(getSessionId())}`, jsonRequest("PUT", game));
}

// Botó «Guardar partida», al lloc on abans sortia el missatge de partida desada.
function setupSaveButton(state) {
	const status = document.querySelector("#save-status");
	if (!status) return;
	const button = document.createElement("button");
	button.type = "button";
	button.className = "boto boto--verd boto--ample";
	button.textContent = "Guardar partida";
	status.before(button);
	if (state.dirty) showMessage(status, "Tens canvis sense guardar.");

	button.addEventListener("click", async () => {
		button.disabled = true;
		try {
			await saveGame(state.game);
			state.dirty = false;
			writeDraft(state);
			showMessage(status, "Partida guardada a DATA/Informacion.csv.");
		} catch (error) {
			showMessage(status, error.message || "No s'ha pogut guardar la partida.", true);
		} finally {
			button.disabled = false;
		}
	});
}

function markChanged(state) {
	state.dirty = true;
	writeDraft(state);
	showMessage(document.querySelector("#save-status"), "Tens canvis sense guardar.");
}

function renderGame(account, game, catalog) {
	const bindText = (selector, value) => document.querySelectorAll(selector).forEach(element => { element.textContent = value; });
	bindText("[data-player-name]", account.name);
	bindText("[data-pet-name]", game.pet.name);
	bindText("[data-coins]", String(game.coins));
	for (const [key, value] of Object.entries(game.pet)) {
		const stat = document.querySelector(`[data-stat="${key}"]`);
		if (stat) {
			stat.value = value;
			stat.textContent = `${value}%`;
		}
		document.querySelectorAll(`[data-stat-bar="${key}"]`).forEach(bar => { bar.style.width = `${value}%`; });
	}
	const inventory = document.querySelector("#food-list");
	if (inventory) {
		inventory.replaceChildren();
		catalog.forEach(food => {
			const quantity = game.inventory[food.id] || 0;
			const item = document.createElement("li");
			item.className = "food-item";
			const description = document.createElement("span");
			description.append(document.createTextNode(`${food.name} `));
			const detail = document.createElement("small");
			detail.textContent = `+${food.hunger} gana · ${food.price} monedes`;
			description.append(detail);
			const amount = document.createElement("span");
			amount.className = "food-item__quantity";
			amount.textContent = String(quantity);
			const buyButton = document.createElement("button");
			buyButton.className = "boto boto--petit";
			buyButton.type = "button";
			buyButton.dataset.action = "buy";
			buyButton.dataset.foodId = food.id;
			buyButton.textContent = "Compra";
			const feedButton = document.createElement("button");
			feedButton.className = "boto boto--petit boto--verd";
			feedButton.type = "button";
			feedButton.dataset.action = "feed";
			feedButton.dataset.foodId = food.id;
			feedButton.disabled = quantity < 1;
			feedButton.textContent = "Dóna";
			item.append(description, amount, buyButton, feedButton);
			inventory.append(item);
		});
	}
	const room = document.body.dataset.room;
	document.querySelectorAll("[data-room-link]").forEach(link => link.classList.toggle("is-active", link.dataset.roomLink === room));
}

async function startGame() {
	const root = document.querySelector("[data-game-root]");
	if (!root) return;
	try {
		const session = await readActiveGame();
		if (!session) return;
		const state = { account: session.account, game: session.game, dirty: session.dirty, catalog: await loadCatalog() };
		writeDraft(state);
		renderGame(state.account, state.game, state.catalog);
		setupSaveButton(state);

		root.addEventListener("click", event => {
			const button = event.target.closest("[data-action]");
			if (!button || button.disabled) return;
			const food = state.catalog.find(item => item.id === button.dataset.foodId);
			const before = JSON.stringify(state.game);
			const handledByPage = window.PocketBuddy?.handleAction?.({
				action: button.dataset.action,
				foodId: button.dataset.foodId,
				food,
				game: state.game,
				account: state.account,
				catalog: state.catalog
			});
			if (handledByPage) {
				if (JSON.stringify(state.game) !== before) markChanged(state);
				renderGame(state.account, state.game, state.catalog);
			}
		});
		window.setInterval(() => {
			if (Math.floor((Date.now() - state.game.updatedAt) / 60000) < 1) return;
			applyTimeAway(state.game);
			markChanged(state);
			renderGame(state.account, state.game, state.catalog);
		}, 15000);
	} catch (error) {
		showMessage(document.querySelector("#game-error"), error.message || "No s'ha pogut carregar la partida.", true);
	}
}

window.PocketBuddy = {
	handleAction: null,
	register: handleRegister,
	login: handleLogin,
	showMessage,
	clamp
};

document.querySelectorAll('[data-action="logout"]').forEach(button => {
	button.addEventListener("click", () => {
		const draft = readDraft(getSessionId());
		if (draft?.dirty && !window.confirm("Tens canvis sense guardar. Si surts ara, es perdran. Vols sortir igualment?")) return;
		clearSession();
		window.location.href = "./Login.html";
	});
});

startGame();
