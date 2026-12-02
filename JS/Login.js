const loginForm = document.querySelector("#form-login");

loginForm?.addEventListener("submit", event => {
  event.preventDefault();
  window.PocketBuddy.login(loginForm);
});