const startLink = document.querySelector("[data-start-link]");

// Pregunta al servidor si ja hi ha jugadors desats a DATA/usuaris.csv.
if (startLink) {
  fetch("/api/usuaris/total")
    .then(response => (response.ok ? response.json() : null))
    .then(data => {
      if (data && data.total > 0) startLink.textContent = "Inicia sessió";
    })
    .catch(() => {
      startLink.textContent = "Comença a jugar";
    });
}
