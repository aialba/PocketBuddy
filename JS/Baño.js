window.PocketBuddy.handleAction = ({ action, game }) => {
  if (action !== "bath") return false;
  game.pet.hygiene = window.PocketBuddy.clamp(game.pet.hygiene + 30);
  game.pet.energy = window.PocketBuddy.clamp(game.pet.energy - 5);
  return true;
};