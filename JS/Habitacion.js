window.PocketBuddy.handleAction = ({ action, game }) => {
  if (action !== "sleep") return false;
  game.pet.energy = window.PocketBuddy.clamp(game.pet.energy + 30);
  return true;
};