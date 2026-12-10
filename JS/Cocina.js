window.PocketBuddy.handleAction = ({ action, game, food }) => {
  if (action === "buy") {
    if (!food) return true;
    if (game.coins < food.price) {
      window.PocketBuddy.showMessage(document.querySelector("#save-status"), "No tens prou monedes.", true);
      return true;
    }
    game.coins -= food.price;
    game.inventory[food.id] = (game.inventory[food.id] || 0) + 1;
    return true;
  }

  if (action === "feed") {
    if (!food || (game.inventory[food.id] || 0) < 1) return true;
    game.inventory[food.id] -= 1;
    game.pet.hunger = window.PocketBuddy.clamp(game.pet.hunger + food.hunger);
    game.pet.happiness = window.PocketBuddy.clamp(game.pet.happiness + 3);
    return true;
  }

  return false;
};