const startLink = document.querySelector("[data-start-link]");

if (startLink) {
  try {
    const accounts = JSON.parse(localStorage.getItem("pocketbuddy.accounts.v1") || "[]");
    if (Array.isArray(accounts) && accounts.length > 0) {
      startLink.textContent = "Inicia sessió";
    }
  } catch {
    startLink.textContent = "Comença a jugar";
  }
}