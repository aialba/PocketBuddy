window.PocketBuddy.handleAction = ({ action, game }) => {
  if (action === "play") {
    if (game.pet.energy < 10) {
      window.PocketBuddy.showMessage(document.querySelector("#save-status"), "La mascota està massa cansada per jugar.", true);
      return true;
    }
    game.pet.happiness = window.PocketBuddy.clamp(game.pet.happiness + 15);
    game.pet.energy = window.PocketBuddy.clamp(game.pet.energy - 20);
    game.coins += 10;
    return true;
  }

  if (action === "earn") {
    game.coins += 10;
    return true;
  }

  return false;
};